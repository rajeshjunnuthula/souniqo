import type { Recommendations } from '@souniqo/contracts';
import { describe, expect, it, vi } from 'vitest';
import type { KeyValueStore } from '../catalog/keyValueStore.js';
import { RedisRecommendationCache } from './recommendationCache.js';
import { recommendationSettings } from './recommendationSettings.js';

const value: Recommendations = { basis: 'taste', tracks: [] };

function setup() {
  const entries = new Map<string, string>();
  const get = vi.fn<KeyValueStore['get']>((key) =>
    Promise.resolve(entries.get(key)),
  );
  const set = vi.fn<KeyValueStore['set']>((key, text) => {
    entries.set(key, text);
    return Promise.resolve();
  });
  const logs: string[] = [];
  const log = (message: string): void => {
    logs.push(message);
  };
  const cache = new RedisRecommendationCache(
    { get, set, increment: () => Promise.resolve(1) },
    { warn: log, error: log },
  );
  return { cache, entries, get, set, logs };
}

describe('RedisRecommendationCache', () => {
  it('gives back what was written, to that person only', async () => {
    const { cache } = setup();
    await cache.write('alice', value);
    expect(await cache.read('alice')).toEqual(value);
    expect(await cache.read('bob')).toBeUndefined();
  });

  it('keeps an entry for half an hour', async () => {
    const { cache, set } = setup();
    await cache.write('alice', value);
    expect(recommendationSettings.cacheSeconds).toBe(1800);
    expect(set.mock.calls[0]?.[2]).toBe(1800);
  });

  it.each(['not json', '{"basis":"taste"}'])(
    'treats the unreadable entry %j as nothing cached',
    async (text) => {
      const { cache, entries, logs } = setup();
      await cache.write('alice', value);
      for (const key of entries.keys()) {
        entries.set(key, text);
      }
      expect(await cache.read('alice')).toBeUndefined();
      expect(logs).toHaveLength(1);
    },
  );

  it('never fails when Redis does', async () => {
    const { cache, get, set, logs } = setup();
    get.mockRejectedValue(new Error('down'));
    set.mockRejectedValue(new Error('down'));
    expect(await cache.read('alice')).toBeUndefined();
    await expect(cache.write('alice', value)).resolves.toBeUndefined();
    expect(logs).toHaveLength(2);
  });
});
