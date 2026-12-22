import { describe, expect, it, vi } from 'vitest';
import { RedisKeyValueStore, type RedisCommands } from './keyValueStore.js';

function fakeRedis(overrides: Partial<RedisCommands> = {}): RedisCommands & {
  calls: string[];
} {
  const calls: string[] = [];
  return {
    calls,
    get: (key) => {
      calls.push(`get ${key}`);
      return Promise.resolve(null);
    },
    set: (key, value, mode, seconds) => {
      calls.push(`set ${key} ${value} ${mode} ${seconds}`);
      return Promise.resolve('OK');
    },
    incr: (key) => {
      calls.push(`incr ${key}`);
      return Promise.resolve(1);
    },
    expire: (key, seconds) => {
      calls.push(`expire ${key} ${seconds}`);
      return Promise.resolve(1);
    },
    ...overrides,
  };
}

describe('RedisKeyValueStore', () => {
  it('turns a missing key into undefined', async () => {
    expect(
      await new RedisKeyValueStore(fakeRedis(), 100).get('k'),
    ).toBeUndefined();
  });

  it('returns a stored value', async () => {
    const redis = fakeRedis({ get: () => Promise.resolve('hello') });
    expect(await new RedisKeyValueStore(redis, 100).get('k')).toBe('hello');
  });

  it('sets a value with an expiry in a single command', async () => {
    const redis = fakeRedis();
    await new RedisKeyValueStore(redis, 100).set('k', 'v', 60);
    expect(redis.calls).toEqual(['set k v EX 60']);
  });

  it('sets the expiry only when a counter is created, not on every increment', async () => {
    const first = fakeRedis({ incr: () => Promise.resolve(1) });
    expect(await new RedisKeyValueStore(first, 100).increment('c', 3600)).toBe(
      1,
    );
    expect(first.calls).toEqual(['expire c 3600']);

    const later = fakeRedis({ incr: () => Promise.resolve(41) });
    expect(await new RedisKeyValueStore(later, 100).increment('c', 3600)).toBe(
      41,
    );
    expect(later.calls).toEqual([]);
  });

  it('gives up on a command that is too slow', async () => {
    vi.useFakeTimers();
    try {
      const never = fakeRedis({
        get: () => new Promise<string | null>(() => undefined),
      });
      const result = new RedisKeyValueStore(never, 250).get('k');
      const assertion = expect(result).rejects.toThrow(
        'did not answer in time',
      );
      await vi.advanceTimersByTimeAsync(250);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it('passes a Redis failure on', async () => {
    const broken = fakeRedis({
      get: () => Promise.reject(new Error('connection lost')),
    });
    await expect(new RedisKeyValueStore(broken, 100).get('k')).rejects.toThrow(
      'connection lost',
    );
  });

  it('leaves no timer running after a fast answer', async () => {
    vi.useFakeTimers();
    try {
      await new RedisKeyValueStore(fakeRedis(), 250).get('k');
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
