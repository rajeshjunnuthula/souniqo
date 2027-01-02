import { ThrottlerStorageService } from '@nestjs/throttler';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedKeyPrefix } from './sharedLimitKey.js';
import { SharedRateLimitStorage } from './sharedRateLimitStorage.js';

const ttl = 60_000;
const limit = 3;
const timeoutMs = 250;
const sharedKey = `${sharedKeyPrefix}someone`;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function setup(reply: () => Promise<unknown>) {
  const redisEval = vi.fn(reply);
  const warn = vi.fn();
  const storage = new SharedRateLimitStorage({
    redis: { eval: redisEval },
    local: new ThrottlerStorageService(),
    timeoutMs,
    now: () => Date.now(),
    log: { warn },
  });
  const hit = (key = sharedKey) =>
    storage.increment(key, ttl, limit, ttl, 'default');
  return { redisEval, warn, hit };
}

describe('SharedRateLimitStorage', () => {
  it('blocks on the shared count even when this copy has seen only one call', async () => {
    const { hit } = setup(() => Promise.resolve([limit + 1, 41_500]));
    expect(await hit()).toEqual({
      totalHits: limit + 1,
      timeToExpire: 42,
      isBlocked: true,
      timeToBlockExpire: 42,
    });
  });

  it('allows the call that exactly reaches the limit', async () => {
    const { hit } = setup(() => Promise.resolve([limit, 30_000]));
    expect(await hit()).toMatchObject({
      isBlocked: false,
      timeToBlockExpire: 0,
    });
  });

  it('spends no Redis command on a limit that is not shared', async () => {
    const { hit, redisEval } = setup(() => Promise.resolve([1, ttl]));
    await hit('not-shared');
    expect(redisEval).not.toHaveBeenCalled();
  });

  it('spends no Redis commands on a flood from a caller it already blocks', async () => {
    const { hit, redisEval } = setup(() => Promise.resolve([1, ttl]));
    for (let call = 0; call < 500; call++) {
      await hit();
    }
    expect(redisEval).toHaveBeenCalledTimes(limit);
  });

  it.each([
    ['is down', () => Promise.reject(new Error('down'))],
    ['answers nonsense', () => Promise.resolve('OK')],
  ])('still limits, in memory, when Redis %s', async (_name, reply) => {
    const { hit } = setup(reply);
    for (let call = 0; call < limit; call++) {
      expect((await hit()).isBlocked).toBe(false);
    }
    expect((await hit()).isBlocked).toBe(true);
  });

  it('does not wait for a Redis that never answers', async () => {
    const { hit } = setup(() => new Promise(() => undefined));
    const pending = hit();
    await vi.advanceTimersByTimeAsync(timeoutMs);
    expect((await pending).isBlocked).toBe(false);
  });

  it('warns about an outage once a minute, not once a request', async () => {
    const { hit, warn } = setup(() => Promise.reject(new Error('down')));
    await hit(`${sharedKeyPrefix}a`);
    await hit(`${sharedKeyPrefix}b`);
    expect(warn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    await hit(`${sharedKeyPrefix}c`);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
