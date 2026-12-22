import type { TrackPage } from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import type { KeyValueStore } from './keyValueStore.js';
import { ResultCache } from './resultCache.js';

const page: TrackPage = {
  tracks: [
    {
      id: '01a29caf-fa49-76c9-9e28-e5aba876aeb0',
      title: 'A Song',
      artistName: 'An Artist',
      albumName: null,
      artworkUrl: 'https://cdn.example/a.jpg',
      durationMs: 180_000,
      genre: 'Pop',
    },
  ],
  nextCursor: null,
};

function memoryStore(
  failWith?: Error,
): KeyValueStore & { data: Map<string, string>; ttls: number[] } {
  const data = new Map<string, string>();
  const ttls: number[] = [];
  return {
    data,
    ttls,
    get: (key) =>
      failWith ? Promise.reject(failWith) : Promise.resolve(data.get(key)),
    set: (key, value, ttl) => {
      if (failWith) {
        return Promise.reject(failWith);
      }
      data.set(key, value);
      ttls.push(ttl);
      return Promise.resolve();
    },
    increment: () => Promise.resolve(1),
  };
}

function cacheOver(store: KeyValueStore, clock: { time: number }) {
  const warnings: string[] = [];
  const cache = new ResultCache(store, () => clock.time, 21_600, {
    warn: (message) => warnings.push(message),
    error: (message) => warnings.push(message),
  });
  return { cache, warnings };
}

describe('ResultCache', () => {
  it('returns nothing for a key that is not there', async () => {
    const { cache } = cacheOver(memoryStore(), { time: 1000 });
    expect(await cache.read('k')).toBeUndefined();
  });

  it('returns what was written, with its age', async () => {
    const clock = { time: 1_000_000 };
    const { cache } = cacheOver(memoryStore(), clock);
    await cache.write('k', page);
    clock.time += 45_000;
    expect(await cache.read('k')).toEqual({ page, ageMs: 45_000 });
  });

  it('keeps an entry for the configured time', async () => {
    const store = memoryStore();
    await cacheOver(store, { time: 1 }).cache.write('k', page);
    expect(store.ttls).toEqual([21_600]);
  });

  it('never reports a negative age if the clock moved back', async () => {
    const clock = { time: 5000 };
    const { cache } = cacheOver(memoryStore(), clock);
    await cache.write('k', page);
    clock.time = 1000;
    expect((await cache.read('k'))?.ageMs).toBe(0);
  });

  it('treats a Redis failure on read as "nothing cached", and says so in the log', async () => {
    const { cache, warnings } = cacheOver(memoryStore(new Error('down')), {
      time: 1,
    });
    expect(await cache.read('k')).toBeUndefined();
    expect(warnings).toHaveLength(1);
  });

  it('does not throw when a write fails', async () => {
    const { cache, warnings } = cacheOver(memoryStore(new Error('down')), {
      time: 1,
    });
    await expect(cache.write('k', page)).resolves.toBeUndefined();
    expect(warnings).toHaveLength(1);
  });

  it.each([
    ['text that is not JSON', 'not json'],
    ['JSON of the wrong shape', '{"hello":1}'],
    [
      'a page with a track missing fields',
      JSON.stringify({
        storedAt: 1,
        page: { tracks: [{ id: 'x' }], nextCursor: null },
      }),
    ],
    [
      'a page with an http artwork address',
      JSON.stringify({
        storedAt: 1,
        page: {
          ...page,
          tracks: [{ ...page.tracks[0], artworkUrl: 'http://x.example/a.jpg' }],
        },
      }),
    ],
  ])('ignores an entry that holds %s', async (_name, stored) => {
    const store = memoryStore();
    store.data.set('k', stored);
    const { cache, warnings } = cacheOver(store, { time: 10 });
    expect(await cache.read('k')).toBeUndefined();
    expect(warnings).toHaveLength(1);
  });
});
