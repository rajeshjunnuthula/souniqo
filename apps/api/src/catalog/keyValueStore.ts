import { withTimeout } from '../common/withTimeout.js';

/** The small part of Redis the catalog uses. */
export interface KeyValueStore {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  /** Adds one to a counter (starting at 1) and makes sure it expires. Returns the new value. */
  increment(key: string, ttlSeconds: number): Promise<number>;
}

/** The ioredis methods we call. ioredis' `Redis` fits; tests can pass a smaller fake. */
export interface RedisCommands {
  get(key: string): Promise<string | null>;
  set(
    key: string,
    value: string,
    mode: 'EX',
    seconds: number,
  ): Promise<unknown>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<unknown>;
}

export class RedisKeyValueStore implements KeyValueStore {
  constructor(
    private readonly redis: RedisCommands,
    private readonly timeoutMs: number,
  ) {}

  async get(key: string): Promise<string | undefined> {
    const value = await withTimeout(this.redis.get(key), this.timeoutMs);
    return value ?? undefined;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    await withTimeout(
      this.redis.set(key, value, 'EX', ttlSeconds),
      this.timeoutMs,
    );
  }

  async increment(key: string, ttlSeconds: number): Promise<number> {
    const value = await withTimeout(this.redis.incr(key), this.timeoutMs);
    if (value === 1) {
      await withTimeout(this.redis.expire(key, ttlSeconds), this.timeoutMs);
    }
    return value;
  }
}
