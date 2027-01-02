import type { ThrottlerStorage } from '@nestjs/throttler';
import { z } from 'zod';
import { withTimeout } from '../common/withTimeout.js';
import { sharedKeyPrefix } from './sharedLimitKey.js';

type LimitRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>;

/** The one ioredis method we call. ioredis' `Redis` fits; tests can pass a smaller fake. */
export interface RedisScripts {
  eval(
    script: string,
    numberOfKeys: number,
    ...keysAndArguments: (string | number)[]
  ): Promise<unknown>;
}

export interface SharedRateLimitStorageDeps {
  redis: RedisScripts;
  /** This process's own counter. */
  local: ThrottlerStorage;
  timeoutMs: number;
  now: () => number;
  log: { warn(message: string): void };
}

/**
 * Counts one call and answers [calls so far, milliseconds until the count is forgotten].
 * The first call starts the window. The first call over the limit restarts the clock with the
 * block time. It is one script so that no crash can leave a counter that never expires.
 */
const countScript = `
local hits = redis.call('INCR', KEYS[1])
local window, limit, block = tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
if hits == 1 then
  redis.call('PEXPIRE', KEYS[1], window)
elseif hits == limit + 1 and block > 0 then
  redis.call('PEXPIRE', KEYS[1], block)
end
return {hits, redis.call('PTTL', KEYS[1])}
`;

const countSchema = z.tuple([z.number(), z.number()]);
const warnEveryMs = 60_000;

/**
 * Rate-limit counters. The host can run several copies of the API, so limits whose key starts
 * with `sharedKeyPrefix` are counted in Redis for all copies together.
 *
 * Every call is counted in memory first. A caller this copy already blocks never reaches Redis,
 * so a flood cannot use up the Redis plan's commands. If Redis is down, slow or out of commands,
 * the count in memory decides: limits get looser, but they never disappear or break a request.
 */
export class SharedRateLimitStorage implements ThrottlerStorage {
  private lastWarnedAt: number | undefined;

  constructor(private readonly deps: SharedRateLimitStorageDeps) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<LimitRecord> {
    const local = await this.deps.local.increment(
      key,
      ttl,
      limit,
      blockDuration,
      throttlerName,
    );
    if (local.isBlocked || !key.startsWith(sharedKeyPrefix)) {
      return local;
    }
    try {
      const reply = await withTimeout(
        this.deps.redis.eval(countScript, 1, key, ttl, limit, blockDuration),
        this.deps.timeoutMs,
      );
      const [totalHits, remainingMs] = countSchema.parse(reply);
      const isBlocked = totalHits > limit;
      const seconds = Math.ceil(remainingMs / 1000);
      return {
        totalHits,
        timeToExpire: seconds,
        isBlocked,
        timeToBlockExpire: isBlocked ? seconds : 0,
      };
    } catch {
      this.warn();
      return local;
    }
  }

  /** At most once a minute: during an outage every request ends up here. */
  private warn(): void {
    const now = this.deps.now();
    if (
      this.lastWarnedAt !== undefined &&
      now - this.lastWarnedAt < warnEveryMs
    ) {
      return;
    }
    this.lastWarnedAt = now;
    this.deps.log.warn(
      'Redis did not count a rate limit. Each copy of the API is counting on its own.',
    );
  }
}
