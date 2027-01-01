import { randomUUID } from 'node:crypto';
import {
  apiErrorResponseSchema,
  recommendationsResponseSchema,
} from '@souniqo/contracts';
import type { Track } from '@souniqo/database';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  ProviderTrackPage,
  TrendingRequest,
} from '../src/musicProviders/musicProvider.js';
import { rateLimits } from '../src/rateLimit/rateLimits.js';
import { recommendationSettings } from '../src/recommendations/recommendationSettings.js';
import type { CookieJar } from './support/cookieJar.js';
import {
  FakeMusicProvider,
  MemoryKeyValueStore,
  providerTrack,
} from './support/fakeMusicProvider.js';
import { call, signUp } from './support/libraryHelpers.js';
import {
  createTestApp,
  resetAuthTables,
  type TestApp,
} from './support/testApp.js';

const path = '/v1/me/recommendations';

/** Trending by genre really is by genre here, as it is at the music service. */
class GenreAwareProvider extends FakeMusicProvider {
  override async getTrending(
    request: TrendingRequest,
  ): Promise<ProviderTrackPage> {
    const page = await super.getTrending(request);
    const tracks = page.tracks.filter(
      (track) => request.genre === undefined || track.genre === request.genre,
    );
    return { ...page, tracks };
  }
}

const provider = new GenreAwareProvider();
const redis = new MemoryKeyValueStore();
let ctx: TestApp;
let alice: CookieJar;
let bob: CookieJar;
let songs: Map<string, Track>;

const errorOf = (res: { body: unknown }) =>
  apiErrorResponseSchema.parse(res.body).error;

async function recommendationsFor(who: CookieJar) {
  const res = await call(ctx, 'get', path, who);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return recommendationsResponseSchema.parse(res.body).data;
}
const titlesFor = async (who: CookieJar) =>
  (await recommendationsFor(who)).tracks.map((track) => track.title);

function idOf(name: string): string {
  const song = songs.get(name);
  if (song === undefined) {
    throw new Error(`No song called ${name}`);
  }
  return song.id;
}
async function expectStatus(
  request: PromiseLike<{ status: number }>,
  status: number,
): Promise<void> {
  expect((await request).status).toBe(status);
}
const like = (who: CookieJar, name: string) =>
  expectStatus(call(ctx, 'put', `/v1/me/likes/${idOf(name)}`, who), 204);

const report = (who: CookieJar, name: string, event: object, ageMs = 0) =>
  expectStatus(
    call(ctx, 'post', '/v1/playback/events', who, {
      eventId: randomUUID(),
      trackId: idOf(name),
      occurredAt: new Date(Date.now() - ageMs).toISOString(),
      ...event,
    }),
    201,
  );
const skip = (who: CookieJar, name: string, listenedMs: number) =>
  report(who, name, { type: 'ended', outcome: 'skipped', listenedMs });

async function reset(): Promise<void> {
  await resetAuthTables(ctx.prisma);
  await ctx.prisma.track.deleteMany();
  redis.values.clear();
}

beforeAll(async () => {
  ctx = await createTestApp(
    {},
    { musicProvider: provider, keyValueStore: redis },
  );
});
afterAll(async () => {
  await reset();
  await ctx.close();
});
beforeEach(async () => {
  await reset();
  provider.mode = 'working';
  provider.calls.search.length = 0;
  provider.calls.trending.length = 0;
  provider.tracks = [
    providerTrack('pop1', { genre: 'Pop' }),
    providerTrack('pop2', { genre: 'Pop' }),
    providerTrack('rock1', { genre: 'Rock' }),
    providerTrack('jazz1', { genre: 'Jazz' }),
    providerTrack('jazz2', { genre: 'Jazz' }),
    providerTrack('jazz3', { genre: 'Jazz' }),
  ];
  alice = await signUp(ctx, 'alice@example.com');
  bob = await signUp(ctx, 'bob@example.com');
  // Showing trending is what puts songs in the database.
  await expectStatus(call(ctx, 'get', '/v1/tracks/trending', alice), 200);
  const rows = await ctx.prisma.track.findMany();
  songs = new Map(rows.map((row) => [row.providerTrackId, row]));
});

describe('GET /v1/me/recommendations', () => {
  it('needs a login', async () => {
    const res = await call(ctx, 'get', path);
    expect(res.status).toBe(401);
    expect(errorOf(res).code).toBe('UNAUTHENTICATED');
  });

  it('gives a newcomer the trending songs in order', async () => {
    const result = await recommendationsFor(alice);
    expect(result.basis).toBe('trending');
    expect(result.tracks.map((track) => track.title)).toEqual(
      provider.tracks.map((track) => track.title),
    );
    expect(result.tracks[0]?.reason).toEqual({ kind: 'trending' });
  });

  it('puts the liked genre first, gives the reason, and leaves the liked song out', async () => {
    await like(alice, 'jazz1');
    const result = await recommendationsFor(alice);
    expect(result.basis).toBe('taste');
    expect(result.tracks.slice(0, 2).map((track) => track.title)).toEqual([
      'Song jazz2',
      'Song jazz3',
    ]);
    expect(result.tracks[0]?.reason).toEqual({ kind: 'genre', genre: 'Jazz' });
    expect(result.tracks.map((track) => track.title)).not.toContain(
      'Song jazz1',
    );
  });

  it('finds more by a liked artist, with the artist as the reason', async () => {
    provider.tracks.push(
      providerTrack('more', { artistName: 'Artist jazz1', genre: 'Folk' }),
    );
    await like(alice, 'jazz1');
    const more = (await recommendationsFor(alice)).tracks.find(
      (track) => track.title === 'Song more',
    );
    expect(more?.reason).toEqual({
      kind: 'artist',
      artistName: 'Artist jazz1',
    });
  });

  it('learns from playlists and finished songs, and leaves those songs out', async () => {
    const created = await call(ctx, 'post', '/v1/me/playlists', alice, {
      name: 'Mine',
    });
    expect(created.status).toBe(201);
    const playlist = await ctx.prisma.playlist.findFirstOrThrow();
    await expectStatus(
      call(ctx, 'post', `/v1/playlists/${playlist.id}/tracks`, alice, {
        trackId: idOf('jazz1'),
      }),
      201,
    );
    await report(bob, 'rock1', { type: 'started' });
    await report(bob, 'rock1', {
      type: 'ended',
      outcome: 'completed',
      listenedMs: 200_000,
    });
    provider.tracks.push(providerTrack('rock2', { genre: 'Rock' }));

    const forAlice = await titlesFor(alice);
    expect(forAlice[0]).toBe('Song jazz2');
    expect(forAlice).not.toContain('Song jazz1');
    redis.values.clear();
    const forBob = await titlesFor(bob);
    expect(forBob[0]).toBe('Song rock2');
    expect(forBob).not.toContain('Song rock1');
  });

  it('drops a song skipped early and pushes its genre down; a late skip says nothing', async () => {
    const { earlySkipMs } = recommendationSettings;
    await skip(alice, 'pop1', earlySkipMs - 1);
    await skip(bob, 'pop1', earlySkipMs);
    const forAlice = await titlesFor(alice);
    expect(forAlice).not.toContain('Song pop1');
    expect(forAlice.at(-1)).toBe('Song pop2');
    expect((await titlesFor(bob)).slice(0, 2)).toEqual([
      'Song pop1',
      'Song pop2',
    ]);
  });

  it('brings a song back once it was not played for a week', async () => {
    await report(alice, 'jazz1', { type: 'started' });
    expect(await titlesFor(alice)).not.toContain('Song jazz1');
    await ctx.prisma.userTrackPlay.updateMany({
      data: {
        lastPlayedAt: new Date(
          Date.now() - recommendationSettings.justPlayedMs - 60_000,
        ),
      },
    });
    redis.values.clear();
    expect(await titlesFor(alice)).toContain('Song jazz1');
  });

  it('leaves out a song that became unplayable after its list was cached', async () => {
    await ctx.prisma.track.update({
      where: { id: idOf('pop1') },
      data: { isStreamable: false },
    });
    // The catalog would refresh the row from the service, so the cached list is what matters here.
    provider.tracks = provider.tracks.map((track) =>
      track.providerTrackId === 'pop1'
        ? { ...track, isStreamable: false }
        : track,
    );
    await recommendationsFor(alice);
    await ctx.prisma.track.update({
      where: { id: idOf('pop2') },
      data: { isStreamable: false },
    });
    const titles = await titlesFor(alice);
    expect(titles).not.toContain('Song pop1');
    expect(titles).not.toContain('Song pop2');
    expect(titles).toContain('Song rock1');
  });

  it("never lets one person's taste reach another", async () => {
    await like(alice, 'jazz1');
    expect((await recommendationsFor(alice)).basis).toBe('taste');
    const forBob = await recommendationsFor(bob);
    expect(forBob.basis).toBe('trending');
    expect(forBob.tracks.map((track) => track.title)).toContain('Song jazz1');
  });

  it("leaves out only this person's songs, not ones someone else has or played", async () => {
    await call(ctx, 'post', '/v1/me/playlists', bob, { name: 'His' });
    const his = await ctx.prisma.playlist.findFirstOrThrow();
    await expectStatus(
      call(ctx, 'post', `/v1/playlists/${his.id}/tracks`, bob, {
        trackId: idOf('jazz1'),
      }),
      201,
    );
    await report(bob, 'rock1', { type: 'started' });
    expect(await titlesFor(alice)).toEqual(
      provider.tracks.map((track) => track.title),
    );
  });

  it('counts a finished song for more than several that were only started', async () => {
    await report(alice, 'rock1', {
      type: 'ended',
      outcome: 'completed',
      listenedMs: 200_000,
    });
    await report(alice, 'pop1', { type: 'started' });
    provider.tracks.push(
      providerTrack('rock2', { genre: 'Rock' }),
      providerTrack('pop3', { genre: 'Pop' }),
    );
    redis.values.clear();
    const result = await recommendationsFor(alice);
    expect(
      result.tracks.find((track) => track.title === 'Song rock2')?.reason,
    ).toEqual({ kind: 'genre', genre: 'Rock' });
  });

  it('forgets events from longer ago than the window', async () => {
    await report(alice, 'jazz1', { type: 'started' });
    expect((await recommendationsFor(alice)).basis).toBe('taste');
    const longAgo = new Date(
      Date.now() - recommendationSettings.eventWindowMs - 60_000,
    );
    await ctx.prisma.playbackEvent.updateMany({
      data: { occurredAt: longAgo },
    });
    redis.values.clear();
    expect((await recommendationsFor(alice)).basis).toBe('trending');
  });

  it('asks the music service once, then answers this person and the next from the cache', async () => {
    await like(alice, 'jazz1');
    await like(bob, 'jazz1');
    provider.calls.trending.length = 0;
    const first = await recommendationsFor(alice);
    expect(await recommendationsFor(alice)).toEqual(first);
    await recommendationsFor(bob);
    expect(provider.calls.trending.map((request) => request.genre)).toEqual([
      undefined,
      'Jazz',
    ]);
    expect(provider.calls.search).toHaveLength(1);
  });

  it('answers 502 when the music service is down and nothing is cached', async () => {
    redis.values.clear();
    provider.mode = 'down';
    const res = await call(ctx, 'get', path, alice);
    expect(res.status).toBe(502);
    expect(errorOf(res).code).toBe('UPSTREAM_UNAVAILABLE');
  });

  it('shows only public fields', async () => {
    const res = await call(ctx, 'get', path, alice);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('providerTrackId');
    expect(text).not.toContain('isStreamable');
    expect(text).not.toContain('score');
    expect(res.headers['cache-control']).toBe('no-store');
  });
});

describe('the limit on recommendations', () => {
  it(`allows ${rateLimits.recommendations.limit} a minute, then answers 429`, async () => {
    const limited = await createTestApp(
      { RATE_LIMIT_ENABLED: 'true' },
      { musicProvider: provider, keyValueStore: redis },
    );
    try {
      const statuses: number[] = [];
      for (let n = 0; n <= rateLimits.recommendations.limit; n++) {
        statuses.push((await call(limited, 'get', path, alice)).status);
      }
      expect(new Set(statuses.slice(0, -1))).toEqual(new Set([200]));
      expect(statuses.at(-1)).toBe(429);
    } finally {
      await limited.close();
    }
  });
});
