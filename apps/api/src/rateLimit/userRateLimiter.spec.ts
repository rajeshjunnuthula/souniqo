import { ThrottlerStorageService } from '@nestjs/throttler';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiException } from '../common/apiException.js';
import { sharedKeyPrefix } from './sharedLimitKey.js';
import { UserRateLimiter } from './userRateLimiter.js';

const rule = { limit: 3, ttl: 60_000 };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

async function checkTimes(
  limiter: UserRateLimiter,
  userId: string,
  times: number,
): Promise<void> {
  for (let call = 0; call < times; call++) {
    await limiter.check(userId);
  }
}

async function overLimitError(limiter: UserRateLimiter): Promise<ApiException> {
  try {
    await limiter.check('a');
  } catch (error) {
    if (error instanceof ApiException) {
      return error;
    }
  }
  throw new Error('Expected an ApiException');
}

describe('UserRateLimiter', () => {
  it('allows up to the limit, then answers 429 RATE_LIMITED', async () => {
    const limiter = new UserRateLimiter(rule, new ThrottlerStorageService());
    await checkTimes(limiter, 'a', rule.limit);
    const error = await overLimitError(limiter);
    expect(error.getStatus()).toBe(429);
    expect(error.code).toBe('RATE_LIMITED');
    expect(error.message).toBe('Too many searches. Try again in 60 seconds.');
  });

  it('never limits when turned off (automated tests only)', async () => {
    const storage = new ThrottlerStorageService();
    const limiter = new UserRateLimiter(rule, storage, false);
    await checkTimes(limiter, 'a', rule.limit * 5);
    expect(storage.storage.size).toBe(0);
  });

  it('counts each user separately', async () => {
    const limiter = new UserRateLimiter(rule, new ThrottlerStorageService());
    await checkTimes(limiter, 'a', rule.limit);
    await expect(limiter.check('b')).resolves.toBeUndefined();
  });

  it('says how long is left, and lets the user search again when it is over', async () => {
    const limiter = new UserRateLimiter(rule, new ThrottlerStorageService());
    await checkTimes(limiter, 'a', rule.limit);
    vi.advanceTimersByTime(45_000);
    expect((await overLimitError(limiter)).message).toBe(
      'Too many searches. Try again in 15 seconds.',
    );
    vi.advanceTimersByTime(15_000);
    await expect(limiter.check('a')).resolves.toBeUndefined();
  });

  it('asks for a count shared by every copy of the API, with no extra block time', async () => {
    const storage = new ThrottlerStorageService();
    const increment = vi.spyOn(storage, 'increment');
    await new UserRateLimiter(rule, storage).check('a');
    const [key, ttl, limit, blockMs] = increment.mock.calls[0] ?? [];
    expect(key?.startsWith(sharedKeyPrefix)).toBe(true);
    expect([ttl, limit, blockMs]).toEqual([rule.ttl, rule.limit, 0]);
  });
});
