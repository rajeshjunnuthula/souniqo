import { describe, expect, it, vi } from 'vitest';
import { AiSearchQuota } from './aiSearchQuota.js';
import { aiSearchSettings } from './aiSearchSettings.js';

const lateEvening = Date.parse('2027-01-01T23:59:00Z');

function quotaOf(perPerson: number, total: number) {
  const counts = new Map<string, number>();
  const increment = vi.fn((key: string, _ttlSeconds: number) => {
    const next = (counts.get(key) ?? 0) + 1;
    counts.set(key, next);
    return Promise.resolve(next);
  });
  const clock = { now: lateEvening };
  const store = {
    increment,
    get: () => Promise.resolve(undefined),
    set: () => Promise.resolve(),
  };
  const quota = new AiSearchQuota(store, () => clock.now, { perPerson, total });
  return { quota, clock, increment };
}

describe('AiSearchQuota', () => {
  it('allows each person their own number', async () => {
    const { quota } = quotaOf(2, 100);
    await expect(quota.take('ann')).resolves.toBeUndefined();
    await expect(quota.take('ann')).resolves.toBeUndefined();
    await expect(quota.take('ann')).resolves.toBe('personalLimit');
    await expect(quota.take('bob')).resolves.toBeUndefined();
  });

  it('allows everyone together the total', async () => {
    const { quota } = quotaOf(5, 2);
    await quota.take('ann');
    await quota.take('bob');
    await expect(quota.take('cat')).resolves.toBe('appLimit');
  });

  it('does not let someone past their limit use up the total', async () => {
    const { quota } = quotaOf(1, 2);
    await quota.take('ann');
    await quota.take('ann');
    await quota.take('ann');
    await expect(quota.take('bob')).resolves.toBeUndefined();
  });

  it('starts again the next day', async () => {
    const { quota, clock } = quotaOf(1, 1);
    await quota.take('ann');
    clock.now += 2 * 60_000;
    await expect(quota.take('ann')).resolves.toBeUndefined();
  });

  it('lets the counters expire', async () => {
    const { quota, increment } = quotaOf(1, 1);
    await quota.take('ann');
    expect(increment.mock.calls.map(([, ttl]) => ttl)).toEqual([
      aiSearchSettings.counterTtlSeconds,
      aiSearchSettings.counterTtlSeconds,
    ]);
  });

  it('says no when it cannot count', async () => {
    const { quota, increment } = quotaOf(5, 5);
    increment.mockRejectedValue(new Error('Redis is down'));
    await expect(quota.take('ann')).resolves.toBe('unavailable');
  });
});
