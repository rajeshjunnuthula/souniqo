import type { Redis } from 'ioredis';
import {
  createPrismaClient,
  Prisma,
  type PrismaClient,
} from '@souniqo/database';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { ApiException } from '../src/common/apiException.js';
import { CatalogService } from '../src/catalog/catalogService.js';
import { defaultCatalogSettings } from '../src/catalog/catalogSettings.js';
import { RedisKeyValueStore } from '../src/catalog/keyValueStore.js';
import { ResultCache } from '../src/catalog/resultCache.js';
import { PrismaTrackStore } from '../src/catalog/trackStore.js';
import { BudgetedMusicProvider } from '../src/musicProviders/budgetedMusicProvider.js';
import { MonthlyRequestBudget } from '../src/musicProviders/monthlyRequestBudget.js';
import type {
  MusicProvider,
  ProviderTrack,
  ProviderTrackPage,
} from '../src/musicProviders/musicProvider.js';
import { ProviderUnavailableError } from '../src/musicProviders/musicProviderErrors.js';
import {
  connectTestPrisma,
  connectTestRedis,
  connectUnreachableRedis,
} from './support/catalogInfra.js';

const clock = { time: Date.UTC(2026, 11, 22, 12, 0, 0) };
const hourMs = 60 * 60 * 1000;

let prisma: PrismaClient;
let redis: Redis;

beforeAll(() => {
  prisma = connectTestPrisma();
  redis = connectTestRedis();
});

beforeEach(async () => {
  clock.time = Date.UTC(2026, 11, 22, 12, 0, 0);
  await prisma.track.deleteMany();
  await redis.flushdb();
});

afterAll(async () => {
  await prisma.$disconnect();
  await redis.flushdb();
  redis.disconnect();
});

function track(
  id: string,
  changes: Partial<ProviderTrack> = {},
): ProviderTrack {
  return {
    provider: 'audius',
    providerTrackId: id,
    title: `Song ${id}`,
    artistName: 'An Artist',
    albumName: null,
    artworkUrl: 'https://cdn.example/a.jpg',
    durationMs: 200_000,
    genre: 'Pop',
    isStreamable: true,
    ...changes,
  };
}

function pageOf(tracks: ProviderTrack[]): ProviderTrackPage {
  return { tracks, fetchedCount: tracks.length, skippedCount: 0 };
}

function newStore(client: PrismaClient = prisma): PrismaTrackStore {
  return new PrismaTrackStore(
    client,
    () => clock.time,
    defaultCatalogSettings.trackRefreshAfterMs,
  );
}

const quietLog = { warn: () => undefined, error: () => undefined };

describe('PrismaTrackStore (real Postgres)', () => {
  it('saves new tracks and returns them in order with ids of our own', async () => {
    const rows = await newStore().saveAll([track('b'), track('a'), track('c')]);
    expect(rows.map((row) => row.providerTrackId)).toEqual(['b', 'a', 'c']);
    expect(rows.every((row) => /^[0-9a-f-]{36}$/.test(row.id))).toBe(true);
    expect(await prisma.track.count()).toBe(3);
  });

  it('records when the details were fetched, from the injected clock', async () => {
    const [row] = await newStore().saveAll([track('a')]);
    expect(row?.metadataUpdatedAt.getTime()).toBe(clock.time);
  });

  it('keeps the same id when the same track shows up again', async () => {
    const store = newStore();
    const [first] = await store.saveAll([track('a')]);
    const [second] = await store.saveAll([track('a')]);
    expect(second?.id).toBe(first?.id);
    expect(await prisma.track.count()).toBe(1);
  });

  it('returns a track once even if the page repeats it', async () => {
    const rows = await newStore().saveAll([track('a'), track('b'), track('a')]);
    expect(rows.map((row) => row.providerTrackId)).toEqual(['a', 'b']);
    expect(await prisma.track.count()).toBe(2);
  });

  it('handles an empty list without touching the database', async () => {
    expect(await newStore().saveAll([])).toEqual([]);
  });

  it('leaves a recent, unchanged track alone (no rewrite)', async () => {
    const store = newStore();
    const [first] = await store.saveAll([track('a')]);
    clock.time += 11 * hourMs;
    const [second] = await store.saveAll([
      track('a', { title: 'Changed title' }),
    ]);
    expect(second?.title).toBe('Song a');
    expect(second?.metadataUpdatedAt).toEqual(first?.metadataUpdatedAt);
  });

  it('refreshes a track whose details are 12 hours old', async () => {
    const store = newStore();
    await store.saveAll([track('a')]);
    clock.time += 12 * hourMs;
    const [row] = await store.saveAll([
      track('a', { title: 'New title', genre: 'Jazz' }),
    ]);
    expect(row).toMatchObject({ title: 'New title', genre: 'Jazz' });
    expect(row?.metadataUpdatedAt.getTime()).toBe(clock.time);
  });

  it('updates a track at once when it stops being playable, even if it is recent', async () => {
    const store = newStore();
    await store.saveAll([track('a')]);
    const [row] = await store.saveAll([track('a', { isStreamable: false })]);
    expect(row?.isStreamable).toBe(false);
  });

  it('restores a track that becomes playable again', async () => {
    const store = newStore();
    await store.saveAll([track('a')]);
    await store.saveAll([track('a', { isStreamable: false })]);
    const [row] = await store.saveAll([track('a')]);
    expect(row?.isStreamable).toBe(true);
  });

  it('does not save a track it has never seen if it cannot be played', async () => {
    const rows = await newStore().saveAll([
      track('a'),
      track('b', { isStreamable: false }),
    ]);
    expect(rows.map((row) => row.providerTrackId)).toEqual(['a']);
    expect(await prisma.track.count()).toBe(1);
  });

  it('survives two requests saving the same new tracks at the same moment', async () => {
    const tracks = Array.from({ length: 20 }, (_, i) => track(`t${i}`));
    const results = await Promise.all(
      Array.from({ length: 6 }, () => newStore().saveAll(tracks)),
    );
    expect(await prisma.track.count()).toBe(20);
    const idsSeen = results.map((rows) => rows.map((row) => row.id).join(','));
    expect(new Set(idsSeen).size).toBe(1);
    expect(results.every((rows) => rows.length === 20)).toBe(true);
  });

  it('does not deadlock when overlapping lists are saved at once, new or due for a refresh', async () => {
    const tracks = Array.from({ length: 50 }, (_, n) => track(`lock-${n}`));
    const backwards = [...tracks].reverse();
    const refreshEverything = new PrismaTrackStore(prisma, () => clock.time, 0);
    for (let round = 0; round < 4; round++) {
      // The first save of a round inserts; the second finds every row due for a refresh.
      await prisma.track.deleteMany();
      for (const phase of ['insert', 'refresh']) {
        const saved = await Promise.all(
          [tracks, backwards, tracks, backwards, tracks].map((list) =>
            refreshEverything.saveAll(list),
          ),
        );
        expect(
          saved.map((rows) => rows.length),
          phase,
        ).toEqual([50, 50, 50, 50, 50]);
      }
    }
  });

  it('inserts in one agreed order, whatever order the list came in, and still answers in list order', async () => {
    const insert = vi.spyOn(prisma.track, 'createManyAndReturn');
    try {
      const rows = await newStore().saveAll([
        track('b'),
        track('c'),
        track('a'),
      ]);
      expect(rows.map((row) => row.providerTrackId)).toEqual(['b', 'c', 'a']);
      expect(insert).toHaveBeenCalledTimes(1);
      expect(insert.mock.calls[0]?.[0]).toMatchObject({
        data: ['a', 'b', 'c'].map((id) => ({ providerTrackId: id })),
      });
    } finally {
      insert.mockRestore();
    }
  });

  it('copes with another request saving the same tracks between our read and our insert', async () => {
    // Someone else saved a and b a moment ago, but our first read (already done) did not see them.
    const earlier = await newStore().saveAll([track('a'), track('b')]);
    const realFindMany = prisma.track.findMany.bind(prisma.track);
    const spy = vi
      .spyOn(prisma.track, 'findMany')
      .mockImplementationOnce(() =>
        realFindMany({ where: { id: '019b2c00-0000-7000-8000-000000000000' } }),
      );
    try {
      const rows = await newStore().saveAll([
        track('a'),
        track('b'),
        track('c'),
      ]);
      expect(rows.map((row) => row.providerTrackId)).toEqual(['a', 'b', 'c']);
      expect(rows[0]?.id).toBe(earlier[0]?.id);
      expect(rows[1]?.id).toBe(earlier[1]?.id);
      expect(await prisma.track.count()).toBe(3);
    } finally {
      spy.mockRestore();
    }
  });

  it('saves a whole page of 50 in a handful of queries, not one per track', async () => {
    const spies = [
      vi.spyOn(prisma.track, 'findMany'),
      vi.spyOn(prisma.track, 'createManyAndReturn'),
      vi.spyOn(prisma.track, 'update'),
      vi.spyOn(prisma.track, 'findUnique'),
      vi.spyOn(prisma, '$transaction'),
    ];
    try {
      await newStore().saveAll(
        Array.from({ length: 50 }, (_, i) => track(`p${i}`)),
      );
      const queryCount = spies.reduce(
        (total, spy) => total + spy.mock.calls.length,
        0,
      );
      expect(queryCount).toBeLessThanOrEqual(3);
    } finally {
      for (const spy of spies) {
        spy.mockRestore();
      }
    }
  });

  it('finds a track by id, and says undefined for one that is not there', async () => {
    const store = newStore();
    const [saved] = await store.saveAll([track('a')]);
    expect((await store.findById(saved?.id ?? ''))?.providerTrackId).toBe('a');
    expect(
      await store.findById('019b2c00-0000-7000-8000-000000000000'),
    ).toBeUndefined();
  });

  it('refreshes one track with new details', async () => {
    const store = newStore();
    const [saved] = await store.saveAll([track('a')]);
    clock.time += hourMs;
    const row = await store.refresh(
      saved?.id ?? '',
      track('a', { title: 'Better title' }),
    );
    expect(row.title).toBe('Better title');
    expect(row.metadataUpdatedAt.getTime()).toBe(clock.time);
  });

  it('remembers that a track cannot be played, and when it found out', async () => {
    const store = newStore();
    const [saved] = await store.saveAll([track('a')]);
    clock.time += hourMs;
    const row = await store.markUnplayable(saved?.id ?? '');
    expect(row.isStreamable).toBe(false);
    expect(row.metadataUpdatedAt.getTime()).toBe(clock.time);
  });
});

describe('Redis cache and counter (real Redis, test database 15)', () => {
  const page = {
    tracks: [
      {
        id: '01a29caf-fa49-76c9-9e28-e5aba876aeb0',
        title: 'A Song',
        artistName: 'An Artist',
        albumName: null,
        artworkUrl: null,
        durationMs: 1000,
        genre: null,
      },
    ],
    nextCursor: null,
  };

  it('stores a page and reads it back with its age', async () => {
    const cache = new ResultCache(
      new RedisKeyValueStore(redis, 500),
      () => clock.time,
      21_600,
      quietLog,
    );
    await cache.write('catalog:search:v1:abc', page);
    clock.time += 30_000;
    expect(await cache.read('catalog:search:v1:abc')).toEqual({
      page,
      ageMs: 30_000,
    });
  });

  it('makes entries expire (about six hours)', async () => {
    const cache = new ResultCache(
      new RedisKeyValueStore(redis, 500),
      () => clock.time,
      21_600,
      quietLog,
    );
    await cache.write('catalog:search:v1:abc', page);
    const ttl = await redis.ttl('catalog:search:v1:abc');
    expect(ttl).toBeGreaterThan(21_590);
    expect(ttl).toBeLessThanOrEqual(21_600);
  });

  it('ignores an entry that someone damaged', async () => {
    await redis.set(
      'catalog:search:v1:bad',
      '{"storedAt":1,"page":{"tracks":"no"}}',
    );
    const cache = new ResultCache(
      new RedisKeyValueStore(redis, 500),
      () => clock.time,
      21_600,
      quietLog,
    );
    expect(await cache.read('catalog:search:v1:bad')).toBeUndefined();
  });

  it('counts, and sets the expiry once, when the counter is created', async () => {
    const store = new RedisKeyValueStore(redis, 500);
    expect(
      await store.increment('provider:budget:v1:audius:2026-12', 3600),
    ).toBe(1);
    expect(
      await store.increment('provider:budget:v1:audius:2026-12', 3600),
    ).toBe(2);
    expect(
      await store.increment('provider:budget:v1:audius:2026-12', 3600),
    ).toBe(3);
    const ttl = await redis.ttl('provider:budget:v1:audius:2026-12');
    expect(ttl).toBeGreaterThan(3590);
    expect(ttl).toBeLessThanOrEqual(3600);
  });

  it('counts correctly when many calls arrive at once', async () => {
    const budget = new MonthlyRequestBudget(
      new RedisKeyValueStore(redis, 500),
      () => clock.time,
      {
        providerName: 'audius',
        counterTtlSeconds: 3600,
      },
    );
    const counts = await Promise.all(
      Array.from({ length: 50 }, () => budget.record()),
    );
    expect(new Set(counts).size).toBe(50);
    expect(Math.max(...counts.map((count) => count ?? 0))).toBe(50);
  });

  it('answers quickly with "nothing cached" when Redis cannot be reached', async () => {
    const dead = connectUnreachableRedis();
    try {
      const cache = new ResultCache(
        new RedisKeyValueStore(dead, 250),
        () => clock.time,
        21_600,
        quietLog,
      );
      const started = Date.now();
      expect(await cache.read('catalog:search:v1:abc')).toBeUndefined();
      await cache.write('catalog:search:v1:abc', page);
      expect(Date.now() - started).toBeLessThan(1500);
    } finally {
      dead.disconnect();
    }
  });
});

describe('CatalogService over real Postgres and Redis', () => {
  function build(
    provider: MusicProvider,
    redisClient: Redis = redis,
    prismaClient: PrismaClient = prisma,
  ) {
    const keyValue = new RedisKeyValueStore(redisClient, 250);
    return new CatalogService({
      provider,
      cache: new ResultCache(
        keyValue,
        () => clock.time,
        defaultCatalogSettings.staleKeepSeconds,
        quietLog,
      ),
      store: newStore(prismaClient),
      clock: () => clock.time,
      log: quietLog,
      settings: defaultCatalogSettings,
    });
  }

  function fakeProvider() {
    const searchTracks = vi
      .fn<MusicProvider['searchTracks']>()
      .mockResolvedValue(pageOf([track('a'), track('b')]));
    const getTrending = vi
      .fn<MusicProvider['getTrending']>()
      .mockResolvedValue(pageOf([]));
    const getByMood = vi
      .fn<MusicProvider['getByMood']>()
      .mockResolvedValue(pageOf([]));
    const getTrack = vi
      .fn<MusicProvider['getTrack']>()
      .mockResolvedValue(undefined);
    const resolveStream = vi
      .fn<MusicProvider['resolveStream']>()
      .mockResolvedValue({
        url: 'https://creatornode.audius.co/tracks/x?signature=TOP-SECRET-SIGNATURE',
      });
    const provider: MusicProvider = {
      id: 'audius',
      searchTracks,
      getTrending,
      getByMood,
      getTrack,
      resolveStream,
    };
    return {
      provider,
      searchTracks,
      getTrending,
      getByMood,
      getTrack,
      resolveStream,
    };
  }

  it('searches, saves, caches, and then answers the same search from the cache', async () => {
    const { provider, searchTracks } = fakeProvider();
    const service = build(provider);
    const first = await service.search({ q: 'Lo-Fi', limit: 20 });
    const second = await service.search({ q: 'lo-fi ', limit: 20 });
    expect(second).toEqual(first);
    expect(first.tracks.map((t) => t.title)).toEqual(['Song a', 'Song b']);
    expect(searchTracks).toHaveBeenCalledTimes(1);
    expect(await prisma.track.count()).toBe(2);
    const keys = await redis.keys('catalog:search:v1:*');
    expect(keys).toHaveLength(1);
  });

  it('serves the old page from Redis when the provider is down, then recovers', async () => {
    const { provider, searchTracks } = fakeProvider();
    const service = build(provider);
    const first = await service.search({ q: 'x', limit: 20 });
    clock.time += 2 * hourMs;
    searchTracks.mockRejectedValue(new ProviderUnavailableError('down'));
    expect(await service.search({ q: 'x', limit: 20 })).toEqual(first);
    searchTracks.mockResolvedValue(pageOf([track('z')]));
    expect(
      (await service.search({ q: 'x', limit: 20 })).tracks.map((t) => t.title),
    ).toEqual(['Song z']);
  });

  it('still works, straight from the provider, when Redis cannot be reached', async () => {
    const dead = connectUnreachableRedis();
    try {
      const { provider, searchTracks } = fakeProvider();
      const service = build(provider, dead);
      const started = Date.now();
      const result = await service.search({ q: 'x', limit: 20 });
      expect(result.tracks).toHaveLength(2);
      expect(Date.now() - started).toBeLessThan(2000);
      expect(searchTracks).toHaveBeenCalledTimes(1);
    } finally {
      dead.disconnect();
    }
  });

  it('answers 503 (not a hang or a crash) when Postgres cannot be reached and nothing is cached', async () => {
    const unreachable = createPrismaClient('postgresql://u:p@127.0.0.1:1/none');
    try {
      const { provider } = fakeProvider();
      const service = build(provider, redis, unreachable);
      const error: unknown = await service
        .search({ q: 'x', limit: 20 })
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ApiException);
      expect(
        error instanceof ApiException ? [error.getStatus(), error.code] : [],
      ).toEqual([503, 'SERVICE_UNAVAILABLE']);
    } finally {
      await unreachable.$disconnect().catch(() => undefined);
    }
  });

  it('never stores a play link anywhere: not in Postgres, not in Redis', async () => {
    const { provider, resolveStream } = fakeProvider();
    const service = build(provider);
    const { tracks } = await service.search({ q: 'x', limit: 20 });
    const firstTrack = tracks[0];
    expect(firstTrack).toBeDefined();
    const link = await service.resolveStream(firstTrack?.id ?? '');
    expect(link.url).toContain('TOP-SECRET-SIGNATURE');
    await service.resolveStream(firstTrack?.id ?? '');
    expect(resolveStream).toHaveBeenCalledTimes(2);

    const rows = JSON.stringify(await prisma.track.findMany());
    expect(rows).not.toContain('TOP-SECRET-SIGNATURE');
    expect(rows).not.toContain('signature');
    for (const key of await redis.keys('*')) {
      expect(key).not.toContain('SIGNATURE');
      const value = (await redis.get(key)) ?? '';
      expect(value).not.toContain('TOP-SECRET-SIGNATURE');
      expect(value).not.toContain('signature');
    }
  });

  it('marks a track unplayable in Postgres when the provider reports it gone, and then refuses without asking', async () => {
    const { provider, resolveStream } = fakeProvider();
    const service = build(provider);
    const { tracks } = await service.search({ q: 'x', limit: 20 });
    const id = tracks[0]?.id ?? '';
    const { TrackUnavailableError } =
      await import('../src/musicProviders/musicProviderErrors.js');
    resolveStream.mockRejectedValueOnce(new TrackUnavailableError('gone'));
    await expect(service.resolveStream(id)).rejects.toMatchObject({
      code: 'TRACK_UNAVAILABLE',
    });
    expect(
      (await prisma.track.findUnique({ where: { id } }))?.isStreamable,
    ).toBe(false);
    resolveStream.mockClear();
    await expect(service.resolveStream(id)).rejects.toMatchObject({
      code: 'TRACK_UNAVAILABLE',
    });
    expect(resolveStream).not.toHaveBeenCalled();
  });

  it('counts every provider call against the monthly allowance in Redis', async () => {
    const { provider } = fakeProvider();
    const keyValue = new RedisKeyValueStore(redis, 250);
    const budgeted = new BudgetedMusicProvider(
      provider,
      new MonthlyRequestBudget(keyValue, () => clock.time, {
        providerName: 'audius',
        counterTtlSeconds: 3600,
      }),
      { monthlyLimit: 500_000, warnFraction: 0.8, optionalStopFraction: 0.95 },
      quietLog,
    );
    const service = build(budgeted);
    await service.search({ q: 'one', limit: 20 });
    await service.search({ q: 'two', limit: 20 });
    await service.search({ q: 'one', limit: 20 }); // cached: no provider call
    expect(await redis.get('provider:budget:v1:audius:2026-12')).toBe('2');
  });

  it('hides a stored track once the provider says it can no longer be played', async () => {
    const { provider, searchTracks } = fakeProvider();
    const service = build(provider);
    await service.search({ q: 'first', limit: 20 });
    searchTracks.mockResolvedValue(
      pageOf([track('a', { isStreamable: false }), track('b')]),
    );
    const result = await service.search({ q: 'second', limit: 20 });
    expect(result.tracks.map((t) => t.title)).toEqual(['Song b']);
    expect(
      (await prisma.track.findFirst({ where: { providerTrackId: 'a' } }))
        ?.isStreamable,
    ).toBe(false);
  });

  it('shares one provider call between identical searches arriving together', async () => {
    const { provider, searchTracks } = fakeProvider();
    const service = build(provider);
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        service.search({ q: 'same', limit: 20 }),
      ),
    );
    expect(searchTracks).toHaveBeenCalledTimes(1);
    expect(new Set(results.map((r) => JSON.stringify(r))).size).toBe(1);
    expect(await prisma.track.count()).toBe(2);
  });

  it('tells the database error apart from other failures (a bad query is not a 503)', async () => {
    const error = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint',
      { code: 'P2002', clientVersion: 'test' },
    );
    const { provider } = fakeProvider();
    const service = build(provider);
    const spy = vi.spyOn(prisma.track, 'findMany').mockRejectedValueOnce(error);
    await expect(service.search({ q: 'x', limit: 20 })).rejects.toBe(error);
    spy.mockRestore();
  });
});
