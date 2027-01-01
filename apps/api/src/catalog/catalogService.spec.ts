import { randomUUID } from 'node:crypto';
import type { SearchTracksQuery, TrackPage } from '@souniqo/contracts';
import { Prisma } from '@souniqo/database';
import { describe, expect, it, vi } from 'vitest';
import { ApiException } from '../common/apiException.js';
import type {
  MusicProvider,
  ProviderTrack,
  ProviderTrackPage,
} from '../musicProviders/musicProvider.js';
import {
  ProviderUnavailableError,
  TrackUnavailableError,
} from '../musicProviders/musicProviderErrors.js';
import { CatalogService } from './catalogService.js';
import { defaultCatalogSettings } from './catalogSettings.js';
import { decodeCursor, encodeCursor } from './cursor.js';
import type { CachedPage, PageCache } from './resultCache.js';
import type { TrackRow, TrackStore } from './trackStore.js';

const startTime = Date.UTC(2026, 11, 22, 12, 0, 0);

function providerTrack(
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

function row(providerId: string, changes: Partial<TrackRow> = {}): TrackRow {
  return {
    id: randomUUID(),
    provider: 'audius',
    providerTrackId: providerId,
    title: `Song ${providerId}`,
    artistName: 'An Artist',
    albumName: null,
    artworkUrl: 'https://cdn.example/a.jpg',
    durationMs: 200_000,
    genre: 'Pop',
    isStreamable: true,
    metadataUpdatedAt: new Date(startTime),
    createdAt: new Date(startTime),
    ...changes,
  };
}

function pageOf(
  tracks: ProviderTrack[],
  fetchedCount = tracks.length,
  skippedCount = 0,
): ProviderTrackPage {
  return { tracks, fetchedCount, skippedCount };
}

function databaseDown(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(
    "Can't reach database server",
    {
      code: 'P1001',
      clientVersion: 'test',
    },
  );
}

/** Every collaborator is a fake that records what it was asked. */
function setup(
  options: {
    cached?: CachedPage;
    rows?: TrackRow[];
    limitOverrides?: Partial<typeof defaultCatalogSettings>;
  } = {},
) {
  const clock = { time: startTime };
  const logs: string[] = [];
  const stored = new Map<string, TrackRow>(
    (options.rows ?? []).map((r) => [r.id, r]),
  );

  const searchTracks = vi
    .fn<MusicProvider['searchTracks']>()
    .mockResolvedValue(pageOf([]));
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
      url: 'https://creatornode.audius.co/x?signature=secret',
    });
  const provider: MusicProvider = {
    id: 'audius',
    searchTracks,
    getTrending,
    getByMood,
    getTrack,
    resolveStream,
  };

  const cacheEntries = new Map<string, CachedPage>();
  const cacheKeysRead: string[] = [];
  const cacheWrites: { key: string; page: TrackPage }[] = [];
  const cache: PageCache = {
    read: (key) => {
      cacheKeysRead.push(key);
      return Promise.resolve(cacheEntries.get(key) ?? options.cached);
    },
    write: (key, page) => {
      cacheWrites.push({ key, page });
      cacheEntries.set(key, { page, ageMs: 0 });
      return Promise.resolve();
    },
  };

  const saveAll = vi.fn<TrackStore['saveAll']>((tracks) => {
    const rows = tracks.flatMap((track) => {
      const existing = [...stored.values()].find(
        (r) => r.providerTrackId === track.providerTrackId,
      );
      if (existing) {
        return [existing];
      }
      if (!track.isStreamable) {
        return [];
      }
      const created = row(track.providerTrackId, {
        title: track.title,
        artistName: track.artistName,
        genre: track.genre,
        durationMs: track.durationMs,
        isStreamable: true,
      });
      stored.set(created.id, created);
      return [created];
    });
    return Promise.resolve(rows);
  });
  const findById = vi.fn<TrackStore['findById']>((id) =>
    Promise.resolve(stored.get(id)),
  );
  const refresh = vi.fn<TrackStore['refresh']>((id, track) => {
    const current = stored.get(id);
    if (!current) {
      return Promise.reject(new Error('no such row'));
    }
    const updated = {
      ...current,
      title: track.title,
      metadataUpdatedAt: new Date(clock.time),
    };
    stored.set(id, updated);
    return Promise.resolve(updated);
  });
  const markUnplayable = vi.fn<TrackStore['markUnplayable']>((id) => {
    const current = stored.get(id);
    if (!current) {
      return Promise.reject(new Error('no such row'));
    }
    const updated = {
      ...current,
      isStreamable: false,
      metadataUpdatedAt: new Date(clock.time),
    };
    stored.set(id, updated);
    return Promise.resolve(updated);
  });
  const store: TrackStore = { saveAll, findById, refresh, markUnplayable };

  const service = new CatalogService({
    provider,
    cache,
    store,
    clock: () => clock.time,
    log: { warn: (m) => logs.push(m), error: (m) => logs.push(m) },
    settings: { ...defaultCatalogSettings, ...options.limitOverrides },
  });
  return {
    service,
    clock,
    logs,
    stored,
    searchTracks,
    getTrending,
    getByMood,
    getTrack,
    resolveStream,
    saveAll,
    findById,
    refresh,
    markUnplayable,
    cacheEntries,
    cacheKeysRead,
    cacheWrites,
  };
}

const search = (
  q: string,
  extra: Partial<SearchTracksQuery> = {},
): SearchTracksQuery => ({ q, limit: 20, ...extra });

async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected a failure');
}

function apiError(error: unknown): { status: number; code: string } {
  expect(error).toBeInstanceOf(ApiException);
  if (!(error instanceof ApiException)) {
    throw new Error('not an ApiException');
  }
  return { status: error.getStatus(), code: error.code };
}

describe('search: the basics', () => {
  it('asks the provider, saves the tracks, and returns them in the public shape', async () => {
    const t = setup();
    t.searchTracks.mockResolvedValue(
      pageOf([providerTrack('a'), providerTrack('b')]),
    );
    const result = await t.service.search(search('lofi'));
    expect(result.tracks.map((track) => track.title)).toEqual([
      'Song a',
      'Song b',
    ]);
    expect(t.saveAll).toHaveBeenCalledTimes(1);
    expect(t.cacheWrites).toHaveLength(1);
  });

  it('returns only allow-listed fields: no provider ids, no flags', async () => {
    const t = setup();
    t.searchTracks.mockResolvedValue(pageOf([providerTrack('a')]));
    const [first] = (await t.service.search(search('x'))).tracks;
    expect(Object.keys(first ?? {}).sort()).toEqual([
      'albumName',
      'artistName',
      'artworkUrl',
      'durationMs',
      'genre',
      'id',
      'title',
    ]);
    expect(JSON.stringify(first)).not.toContain('audius');
  });

  it('uses our own ids, not the provider ids', async () => {
    const t = setup();
    t.searchTracks.mockResolvedValue(pageOf([providerTrack('a')]));
    const [first] = (await t.service.search(search('x'))).tracks;
    expect(first?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('hides tracks that cannot be played', async () => {
    const t = setup();
    t.searchTracks.mockResolvedValue(
      pageOf([
        providerTrack('a'),
        providerTrack('b', { isStreamable: false }),
        providerTrack('c'),
      ]),
    );
    const result = await t.service.search(search('x'));
    expect(result.tracks.map((track) => track.title)).toEqual([
      'Song a',
      'Song c',
    ]);
  });

  it('hides a track we already stored that has stopped being playable', async () => {
    const gone = row('gone', { isStreamable: false });
    const t = setup({ rows: [gone, row('fine')] });
    t.searchTracks.mockResolvedValue(
      pageOf([
        providerTrack('gone', { isStreamable: false }),
        providerTrack('fine'),
      ]),
    );
    const result = await t.service.search(search('x'));
    expect(result.tracks.map((track) => track.title)).toEqual(['Song fine']);
  });

  it('logs how many tracks were skipped, never what they were', async () => {
    const t = setup();
    t.searchTracks.mockResolvedValue(pageOf([providerTrack('a')], 4, 3));
    await t.service.search(search('secret search words'));
    expect(t.logs).toEqual([
      'Skipped 3 malformed tracks from the music service.',
    ]);
  });

  it('never puts the search text in a log line', async () => {
    const t = setup();
    t.searchTracks.mockRejectedValue(new ProviderUnavailableError('down'));
    await failureOf(t.service.search(search('my private search')));
    t.searchTracks.mockResolvedValue(pageOf([providerTrack('a')], 1, 1));
    await t.service.search(search('my private search again'));
    expect(t.logs.join('\n')).not.toMatch(/private/);
  });
});

describe('search: asking the provider', () => {
  it('sends lower-cased, Unicode-normalised text', async () => {
    const t = setup();
    await t.service.search(search('LO-FI Beats Ａ')); // a full-width A
    expect(t.searchTracks).toHaveBeenCalledWith('lo-fi beats a', {
      limit: 20,
      offset: 0,
    });
  });

  it('treats different spacing as the same search', async () => {
    const t = setup();
    await t.service.search(search('  lo   fi\t'));
    expect(t.searchTracks).toHaveBeenCalledWith('lo fi', {
      limit: 20,
      offset: 0,
    });
  });

  it.each([[''], ['   '], ['\t\n']])(
    'refuses blank text %j without asking the provider',
    async (q) => {
      const t = setup();
      const error = await failureOf(t.service.search(search(q)));
      expect(apiError(error)).toEqual({
        status: 400,
        code: 'VALIDATION_ERROR',
      });
      expect(error instanceof ApiException ? error.details : undefined).toEqual(
        [{ field: 'q', message: 'Enter something to search for.' }],
      );
      expect(t.searchTracks).not.toHaveBeenCalled();
      expect(t.cacheKeysRead).toEqual([]);
    },
  );

  it('asks for the page the cursor points at', async () => {
    const t = setup();
    await t.service.search(
      search('x', { limit: 10, cursor: encodeCursor(30) }),
    );
    expect(t.searchTracks).toHaveBeenCalledWith('x', { limit: 10, offset: 30 });
  });
});

describe('search: paging', () => {
  it('gives a next cursor when the provider sent a full page', async () => {
    const t = setup();
    t.searchTracks.mockResolvedValue(
      pageOf([providerTrack('a'), providerTrack('b')], 2),
    );
    const result = await t.service.search(search('x', { limit: 2 }));
    expect(decodeCursor(result.nextCursor ?? '', 500)).toBe(2);
  });

  it('counts what the provider sent, not what was shown, so skipped or hidden tracks do not end paging early', async () => {
    const t = setup();
    t.searchTracks.mockResolvedValue(pageOf([providerTrack('a')], 3, 1));
    const result = await t.service.search(search('x', { limit: 3 }));
    expect(result.tracks).toHaveLength(1);
    expect(decodeCursor(result.nextCursor ?? '', 500)).toBe(3);
  });

  it('adds the offset it started from', async () => {
    const t = setup();
    t.searchTracks.mockResolvedValue(
      pageOf([providerTrack('a'), providerTrack('b')], 2),
    );
    const result = await t.service.search(
      search('x', { limit: 2, cursor: encodeCursor(40) }),
    );
    expect(decodeCursor(result.nextCursor ?? '', 500)).toBe(42);
  });

  it('has no next cursor on a short page (the end of the results)', async () => {
    const t = setup();
    t.searchTracks.mockResolvedValue(pageOf([providerTrack('a')], 1));
    expect(
      (await t.service.search(search('x', { limit: 5 }))).nextCursor,
    ).toBeNull();
  });

  it('has no next cursor on an empty result', async () => {
    const t = setup();
    expect((await t.service.search(search('x'))).nextCursor).toBeNull();
  });

  it('stops offering pages beyond the maximum offset', async () => {
    const t = setup({ limitOverrides: { maxOffset: 40 } });
    t.searchTracks.mockResolvedValue(pageOf([providerTrack('a')], 20));
    expect(
      (await t.service.search(search('x', { cursor: encodeCursor(20) })))
        .nextCursor,
    ).not.toBeNull();
    expect(
      (await t.service.search(search('x', { cursor: encodeCursor(40) })))
        .nextCursor,
    ).toBeNull();
  });

  it.each([
    ['garbage'],
    [Buffer.from('{"offset":-5}').toString('base64url')],
    [encodeCursor(501)],
  ])(
    'refuses the bad cursor %s with a 400 that names the field',
    async (cursor) => {
      const t = setup();
      const error = await failureOf(t.service.search(search('x', { cursor })));
      expect(apiError(error)).toEqual({
        status: 400,
        code: 'VALIDATION_ERROR',
      });
      expect(error instanceof ApiException ? error.details : undefined).toEqual(
        [{ field: 'cursor', message: 'This page link is not valid.' }],
      );
      expect(t.searchTracks).not.toHaveBeenCalled();
    },
  );
});

describe('search: the cache', () => {
  it('answers from the cache without touching the provider or the database while a page is fresh', async () => {
    const cachedPage: TrackPage = { tracks: [], nextCursor: null };
    const t = setup({ cached: { page: cachedPage, ageMs: 59_999 } });
    expect(await t.service.search(search('x'))).toBe(cachedPage);
    expect(t.searchTracks).not.toHaveBeenCalled();
    expect(t.saveAll).not.toHaveBeenCalled();
  });

  it('fetches again once the cached page is 60 seconds old', async () => {
    const t = setup({
      cached: { page: { tracks: [], nextCursor: null }, ageMs: 60_000 },
    });
    t.searchTracks.mockResolvedValue(pageOf([providerTrack('a')]));
    const result = await t.service.search(search('x'));
    expect(result.tracks).toHaveLength(1);
    expect(t.searchTracks).toHaveBeenCalledTimes(1);
  });

  it('reuses a page for the same search written differently, but not for a different page or size', async () => {
    const t = setup();
    t.searchTracks.mockResolvedValue(pageOf([providerTrack('a')]));
    await t.service.search(search('Lo-Fi'));
    await t.service.search(search('LO-FI'));
    expect(t.searchTracks).toHaveBeenCalledTimes(1);
    await t.service.search(search('lo-fi', { limit: 10 }));
    await t.service.search(search('lo-fi', { cursor: encodeCursor(20) }));
    expect(t.searchTracks).toHaveBeenCalledTimes(3);
  });

  it('uses a key of the documented shape and keeps the search text out of it', async () => {
    const t = setup();
    await t.service.search(search('very secret words'));
    const [key] = t.cacheKeysRead;
    expect(key).toMatch(/^catalog:search:v1:[0-9a-f]{32}$/);
    expect(key).not.toContain('secret');
  });

  it('shares one provider call between identical searches running at the same moment', async () => {
    const t = setup();
    let release: (page: ProviderTrackPage) => void = () => undefined;
    t.searchTracks.mockImplementation(
      () =>
        new Promise<ProviderTrackPage>((resolve) => {
          release = resolve;
        }),
    );
    const results = Promise.all([
      t.service.search(search('x')),
      t.service.search(search('x')),
      t.service.search(search('x')),
    ]);
    await vi.waitFor(() => {
      expect(t.searchTracks).toHaveBeenCalled();
    });
    release(pageOf([providerTrack('a')]));
    const [first, second, third] = await results;
    expect(first).toEqual(second);
    expect(second).toEqual(third);
    expect(t.searchTracks).toHaveBeenCalledTimes(1);
    expect(t.cacheWrites).toHaveLength(1);
    expect(t.saveAll).toHaveBeenCalledTimes(1);
  });

  it('does not share work between different searches', async () => {
    const t = setup();
    await Promise.all([
      t.service.search(search('one')),
      t.service.search(search('two')),
    ]);
    expect(t.searchTracks).toHaveBeenCalledTimes(2);
  });
});

describe('search: when things fail', () => {
  const stale: CachedPage = {
    page: { tracks: [], nextCursor: encodeCursor(20) },
    ageMs: 3_600_000,
  };

  it('answers 502 when the provider fails and nothing is cached', async () => {
    const t = setup();
    t.searchTracks.mockRejectedValue(new ProviderUnavailableError('down'));
    expect(apiError(await failureOf(t.service.search(search('x'))))).toEqual({
      status: 502,
      code: 'UPSTREAM_UNAVAILABLE',
    });
  });

  it('serves the older page when the provider fails and one is cached', async () => {
    const t = setup({ cached: stale });
    t.searchTracks.mockRejectedValue(new ProviderUnavailableError('down'));
    expect(await t.service.search(search('x'))).toBe(stale.page);
    expect(t.logs).toEqual([
      'Serving an older page (3600s old) because a new one failed.',
    ]);
  });

  it('does not store a failure in the cache', async () => {
    const t = setup();
    t.searchTracks.mockRejectedValue(new ProviderUnavailableError('down'));
    await failureOf(t.service.search(search('x')));
    expect(t.cacheWrites).toEqual([]);
  });

  it('answers 503 when the database cannot be reached and nothing is cached', async () => {
    const t = setup();
    t.searchTracks.mockResolvedValue(pageOf([providerTrack('a')]));
    t.saveAll.mockRejectedValue(databaseDown());
    expect(apiError(await failureOf(t.service.search(search('x'))))).toEqual({
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
    });
  });

  it('serves the older page when the database cannot be reached but one is cached', async () => {
    const t = setup({ cached: stale });
    t.searchTracks.mockResolvedValue(pageOf([providerTrack('a')]));
    t.saveAll.mockRejectedValue(databaseDown());
    expect(await t.service.search(search('x'))).toBe(stale.page);
  });

  it('does not hide a real bug as a 502: unexpected errors come out as they are', async () => {
    const t = setup();
    const bug = new TypeError('something we did wrong');
    t.searchTracks.mockRejectedValue(bug);
    expect(await failureOf(t.service.search(search('x')))).toBe(bug);
  });

  it('lets every caller in a shared run see the same failure', async () => {
    const t = setup();
    t.searchTracks.mockRejectedValue(new ProviderUnavailableError('down'));
    const outcomes = await Promise.allSettled([
      t.service.search(search('x')),
      t.service.search(search('x')),
    ]);
    expect(outcomes.map((outcome) => outcome.status)).toEqual([
      'rejected',
      'rejected',
    ]);
    expect(t.searchTracks).toHaveBeenCalledTimes(1);
  });
});

describe('byMood', () => {
  it('asks once for a full page and keeps it for three hours', async () => {
    const t = setup();
    await t.service.byMood({ mood: 'sad', genre: 'Jazz' });
    expect(t.getByMood).toHaveBeenCalledWith({
      mood: 'sad',
      genre: 'Jazz',
      limit: 50,
      offset: 0,
    });
    await t.service.byMood({ mood: 'sad' });
    expect(t.cacheKeysRead).toEqual([
      'catalog:mood:v1:sad:Jazz',
      'catalog:mood:v1:sad:all',
    ]);

    const page = { tracks: [], nextCursor: null };
    const hoursMs = 3 * 60 * 60 * 1000;
    const fresh = setup({ cached: { page, ageMs: hoursMs - 1 } });
    await fresh.service.byMood({ mood: 'sad' });
    expect(fresh.getByMood).not.toHaveBeenCalled();
    const old = setup({ cached: { page, ageMs: hoursMs } });
    await old.service.byMood({ mood: 'sad' });
    expect(old.getByMood).toHaveBeenCalledTimes(1);
  });

  it('leaves out spoken word, long mixes and a third song by one artist', async () => {
    const t = setup();
    const minuteMs = 60_000;
    t.getByMood.mockResolvedValue(
      pageOf([
        providerTrack('talk', { genre: 'Podcasts' }),
        providerTrack('set', { durationMs: 15 * minuteMs + 1 }),
        providerTrack('long', { durationMs: 15 * minuteMs }),
        ...['x', 'y', 'z'].map((id) =>
          providerTrack(id, { title: id, artistName: 'One' }),
        ),
      ]),
    );
    const { tracks, nextCursor } = await t.service.byMood({ mood: 'sad' });
    expect(tracks).toHaveLength(3);
    expect(tracks.map(({ title }) => title).slice(1)).toEqual(['x', 'y']);
    expect(nextCursor).toBeNull();
  });
});

describe('trending', () => {
  it('asks for the genre and page, and caches under a key that names them', async () => {
    const t = setup();
    t.getTrending.mockResolvedValue(pageOf([providerTrack('a')]));
    await t.service.trending({
      genre: 'Jazz',
      limit: 10,
      cursor: encodeCursor(20),
    });
    expect(t.getTrending).toHaveBeenCalledWith({
      genre: 'Jazz',
      limit: 10,
      offset: 20,
    });
    expect(t.cacheKeysRead).toEqual(['catalog:trending:v1:Jazz:20:10']);
  });

  it('uses "all" in the key when there is no genre', async () => {
    const t = setup();
    await t.service.trending({ limit: 20 });
    expect(t.cacheKeysRead).toEqual(['catalog:trending:v1:all:0:20']);
  });

  it('lets a caller accept an older page, for search and for trending', async () => {
    const page = { tracks: [], nextCursor: null };
    const cached = { page, ageMs: 500_000 };
    const fresh = setup({ cached });
    await fresh.service.trending({ limit: 20 }, 501);
    await fresh.service.search({ q: 'x', limit: 20 }, 501);
    expect(fresh.getTrending).not.toHaveBeenCalled();
    expect(fresh.searchTracks).not.toHaveBeenCalled();

    const old = setup({ cached });
    await old.service.trending({ limit: 20 }, 500);
    await old.service.search({ q: 'x', limit: 20 }, 500);
    expect(old.getTrending).toHaveBeenCalledTimes(1);
    expect(old.searchTracks).toHaveBeenCalledTimes(1);
  });

  it('counts a trending page as fresh for 120 seconds, not 60', async () => {
    const page: TrackPage = { tracks: [], nextCursor: null };
    const fresh = setup({ cached: { page, ageMs: 119_000 } });
    await fresh.service.trending({ limit: 20 });
    expect(fresh.getTrending).not.toHaveBeenCalled();

    const old = setup({ cached: { page, ageMs: 120_000 } });
    await old.service.trending({ limit: 20 });
    expect(old.getTrending).toHaveBeenCalledTimes(1);
  });

  it('refuses a bad cursor', async () => {
    const t = setup();
    expect(
      apiError(
        await failureOf(t.service.trending({ limit: 20, cursor: 'nope' })),
      ),
    ).toEqual({
      status: 400,
      code: 'VALIDATION_ERROR',
    });
  });

  it('hides unplayable tracks and falls back to an older page, like search', async () => {
    const t = setup({
      cached: { page: { tracks: [], nextCursor: null }, ageMs: 500_000 },
    });
    t.getTrending.mockRejectedValue(new ProviderUnavailableError('down'));
    expect((await t.service.trending({ limit: 20 })).tracks).toEqual([]);
  });
});

describe('getTrack', () => {
  it('answers 404 for an id we do not know', async () => {
    const t = setup();
    expect(apiError(await failureOf(t.service.getTrack(randomUUID())))).toEqual(
      { status: 404, code: 'NOT_FOUND' },
    );
  });

  it('returns a recent track straight from the database', async () => {
    const stored = row('a');
    const t = setup({ rows: [stored] });
    const track = await t.service.getTrack(stored.id);
    expect(track).toMatchObject({ id: stored.id, title: 'Song a' });
    expect(t.getTrack).not.toHaveBeenCalled();
  });

  it('refreshes a track that is 12 hours old, and returns the new details', async () => {
    const stored = row('a', {
      metadataUpdatedAt: new Date(startTime - 12 * 3_600_000),
    });
    const t = setup({ rows: [stored] });
    t.getTrack.mockResolvedValue(providerTrack('a', { title: 'Renamed' }));
    expect((await t.service.getTrack(stored.id)).title).toBe('Renamed');
    expect(t.refresh).toHaveBeenCalledTimes(1);
  });

  it('does not refresh a track that is just under 12 hours old', async () => {
    const stored = row('a', {
      metadataUpdatedAt: new Date(startTime - 12 * 3_600_000 + 1),
    });
    const t = setup({ rows: [stored] });
    await t.service.getTrack(stored.id);
    expect(t.getTrack).not.toHaveBeenCalled();
  });

  it('marks a track unplayable, and answers 410, when the provider no longer knows it', async () => {
    const stored = row('a', {
      metadataUpdatedAt: new Date(startTime - 13 * 3_600_000),
    });
    const t = setup({ rows: [stored] });
    t.getTrack.mockResolvedValue(undefined);
    expect(apiError(await failureOf(t.service.getTrack(stored.id)))).toEqual({
      status: 410,
      code: 'TRACK_UNAVAILABLE',
    });
    expect(t.markUnplayable).toHaveBeenCalledWith(stored.id);
  });

  it('serves the stored copy when the provider cannot be reached for the refresh', async () => {
    const stored = row('a', {
      metadataUpdatedAt: new Date(startTime - 13 * 3_600_000),
    });
    const t = setup({ rows: [stored] });
    t.getTrack.mockRejectedValue(new ProviderUnavailableError('down'));
    expect((await t.service.getTrack(stored.id)).title).toBe('Song a');
    expect(t.logs).toEqual([
      'Could not refresh a track; using the stored copy.',
    ]);
  });

  it('serves the stored copy when saving the refresh fails because the database dropped', async () => {
    const stored = row('a', {
      metadataUpdatedAt: new Date(startTime - 13 * 3_600_000),
    });
    const t = setup({ rows: [stored] });
    t.getTrack.mockResolvedValue(providerTrack('a'));
    t.refresh.mockRejectedValue(databaseDown());
    expect((await t.service.getTrack(stored.id)).title).toBe('Song a');
  });

  it('answers 410 for a track already known to be unplayable, without asking the provider', async () => {
    const stored = row('a', { isStreamable: false });
    const t = setup({ rows: [stored] });
    expect(apiError(await failureOf(t.service.getTrack(stored.id)))).toEqual({
      status: 410,
      code: 'TRACK_UNAVAILABLE',
    });
    expect(t.getTrack).not.toHaveBeenCalled();
  });

  it('answers 503 when the database cannot be reached', async () => {
    const t = setup();
    t.findById.mockRejectedValue(databaseDown());
    expect(apiError(await failureOf(t.service.getTrack(randomUUID())))).toEqual(
      { status: 503, code: 'SERVICE_UNAVAILABLE' },
    );
  });

  it('lets an unexpected error from the provider through', async () => {
    const stored = row('a', {
      metadataUpdatedAt: new Date(startTime - 13 * 3_600_000),
    });
    const t = setup({ rows: [stored] });
    const bug = new TypeError('our bug');
    t.getTrack.mockRejectedValue(bug);
    expect(await failureOf(t.service.getTrack(stored.id))).toBe(bug);
  });
});

describe('resolveStream', () => {
  it('returns a link and says when to stop trusting it', async () => {
    const stored = row('a');
    const t = setup({ rows: [stored] });
    const link = await t.service.resolveStream(stored.id);
    expect(link.url).toBe('https://creatornode.audius.co/x?signature=secret');
    expect(link.expiresAt).toBe(new Date(startTime + 600_000).toISOString());
    expect(t.resolveStream).toHaveBeenCalledWith('a');
  });

  it('asks the provider every time: a link is never reused', async () => {
    const stored = row('a');
    const t = setup({ rows: [stored] });
    await t.service.resolveStream(stored.id);
    await t.service.resolveStream(stored.id);
    expect(t.resolveStream).toHaveBeenCalledTimes(2);
  });

  it('never stores or caches the link', async () => {
    const stored = row('a');
    const t = setup({ rows: [stored] });
    await t.service.resolveStream(stored.id);
    expect(t.cacheWrites).toEqual([]);
    expect(t.saveAll).not.toHaveBeenCalled();
    expect(t.refresh).not.toHaveBeenCalled();
    expect(t.markUnplayable).not.toHaveBeenCalled();
    expect(JSON.stringify([...t.stored.values()])).not.toContain('signature');
  });

  it('answers 404 for an unknown track', async () => {
    const t = setup();
    expect(
      apiError(await failureOf(t.service.resolveStream(randomUUID()))),
    ).toEqual({ status: 404, code: 'NOT_FOUND' });
    expect(t.resolveStream).not.toHaveBeenCalled();
  });

  it('answers 410 for an unplayable track without calling the provider', async () => {
    const stored = row('a', { isStreamable: false });
    const t = setup({ rows: [stored] });
    expect(
      apiError(await failureOf(t.service.resolveStream(stored.id))),
    ).toEqual({ status: 410, code: 'TRACK_UNAVAILABLE' });
    expect(t.resolveStream).not.toHaveBeenCalled();
  });

  it('answers 410 and remembers it when the provider says the track cannot be played', async () => {
    const stored = row('a');
    const t = setup({ rows: [stored] });
    t.resolveStream.mockRejectedValue(new TrackUnavailableError('gone'));
    expect(
      apiError(await failureOf(t.service.resolveStream(stored.id))),
    ).toEqual({ status: 410, code: 'TRACK_UNAVAILABLE' });
    expect(t.markUnplayable).toHaveBeenCalledWith(stored.id);
    expect(t.stored.get(stored.id)?.isStreamable).toBe(false);
  });

  it('still answers 410 if remembering it fails', async () => {
    const stored = row('a');
    const t = setup({ rows: [stored] });
    t.resolveStream.mockRejectedValue(new TrackUnavailableError('gone'));
    t.markUnplayable.mockRejectedValue(databaseDown());
    expect(
      apiError(await failureOf(t.service.resolveStream(stored.id))),
    ).toEqual({ status: 410, code: 'TRACK_UNAVAILABLE' });
  });

  it('answers 502 when the provider is down, and does not mark the track unplayable', async () => {
    const stored = row('a');
    const t = setup({ rows: [stored] });
    t.resolveStream.mockRejectedValue(new ProviderUnavailableError('down'));
    expect(
      apiError(await failureOf(t.service.resolveStream(stored.id))),
    ).toEqual({ status: 502, code: 'UPSTREAM_UNAVAILABLE' });
    expect(t.markUnplayable).not.toHaveBeenCalled();
  });

  it('lets an unexpected error through', async () => {
    const stored = row('a');
    const t = setup({ rows: [stored] });
    const bug = new TypeError('our bug');
    t.resolveStream.mockRejectedValue(bug);
    expect(await failureOf(t.service.resolveStream(stored.id))).toBe(bug);
  });

  it('answers 503 when the database cannot be reached', async () => {
    const t = setup();
    t.findById.mockRejectedValue(databaseDown());
    expect(
      apiError(await failureOf(t.service.resolveStream(randomUUID()))),
    ).toEqual({ status: 503, code: 'SERVICE_UNAVAILABLE' });
  });
});
