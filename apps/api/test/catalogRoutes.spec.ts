import {
  apiErrorResponseSchema,
  streamLinkResponseSchema,
  trackPageResponseSchema,
  trackResponseSchema,
  trackPageLimitMax,
  searchQueryMaxLength,
  type Track,
} from '@souniqo/contracts';
import request from 'supertest';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { notLoggedInMessage } from '../src/common/apiException.js';
import { rateLimits } from '../src/rateLimit/rateLimits.js';
import { CookieJar } from './support/cookieJar.js';
import {
  fakeStreamUrl,
  FakeMusicProvider,
  MemoryKeyValueStore,
  providerTrack,
} from './support/fakeMusicProvider.js';
import {
  createTestApp,
  resetAuthTables,
  type TestApp,
} from './support/testApp.js';
import { testWebOrigin } from './support/testEnv.js';
import { authRoutes } from './support/authRoutes.js';
import { defined } from './support/defined.js';

const password = 'correct-horse-battery-staple';
const trackRoutes = {
  search: '/v1/tracks/search',
  trending: '/v1/tracks/trending',
  one: (id: string): string => `/v1/tracks/${id}`,
  stream: (id: string): string => `/v1/tracks/${id}/stream`,
} as const;
const missingUuid = '00000000-0000-4000-8000-000000000000';

/** The only fields a track may have when it leaves the API. */
const publicTrackFields = [
  'albumName',
  'artistName',
  'artworkUrl',
  'durationMs',
  'genre',
  'id',
  'title',
];

const moodRoute = (mood: string): string => `/v1/tracks/mood?mood=${mood}`;

let ctx: TestApp;
let provider: FakeMusicProvider;
let kv: MemoryKeyValueStore;
let jar: CookieJar;

async function start(overrides: Record<string, string> = {}): Promise<void> {
  provider = new FakeMusicProvider();
  kv = new MemoryKeyValueStore();
  ctx = await createTestApp(overrides, {
    musicProvider: provider,
    keyValueStore: kv,
  });
}

async function signUp(email: string): Promise<CookieJar> {
  const cookies = new CookieJar();
  const res = await request(ctx.server)
    .post(authRoutes.register)
    .set('Origin', testWebOrigin)
    .send({ displayName: 'Listener', email, password });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  cookies.update(res);
  return cookies;
}

/** A GET as the signed-in listener, or as a visitor with no cookies when `who` is null. */
function get(path: string, who: CookieJar | null = jar) {
  const cookie = who?.header(path) ?? '';
  const req = request(ctx.server).get(path);
  return cookie === '' ? req : req.set('Cookie', cookie);
}

const errorOf = (res: { body: unknown }) =>
  apiErrorResponseSchema.parse(res.body).error;

function tracksOf(res: { body: unknown }): Track[] {
  return trackPageResponseSchema.parse(res.body).data.tracks;
}

describe('catalog routes (default limits off)', () => {
  beforeAll(async () => {
    await start();
  });
  afterAll(async () => {
    await resetAuthTables(ctx.prisma);
    await ctx.prisma.track.deleteMany();
    await ctx.close();
  });
  beforeEach(async () => {
    await resetAuthTables(ctx.prisma);
    await ctx.prisma.track.deleteMany();
    kv.values.clear();
    provider.mode = 'working';
    provider.tracks = ['a1', 'b2', 'c3'].map((id) => providerTrack(id));
    provider.calls.search.length = 0;
    provider.calls.trending.length = 0;
    provider.calls.track.length = 0;
    provider.calls.stream.length = 0;
    jar = await signUp('listener@example.com');
  });

  it('gives songs of a mood, and only for a mood we have', async () => {
    provider.moodTracks = [providerTrack('tears')];
    const res = await get(moodRoute('sad'));
    expect(res.status).toBe(200);
    expect(tracksOf(res).map(({ title }) => title)).toEqual(['Song tears']);
    expect((await get(moodRoute('Melancholy'))).status).toBe(400);
    expect((await get('/v1/tracks/mood')).status).toBe(400);
  });

  describe('login is required', () => {
    const routes = [
      trackRoutes.search + '?q=love',
      trackRoutes.trending,
      moodRoute('sad'),
      trackRoutes.one(missingUuid),
      trackRoutes.stream(missingUuid),
    ];
    it.each(routes)('GET %s answers 401 when logged out', async (route) => {
      const res = await get(route, null);
      expect(res.status).toBe(401);
      expect(errorOf(res)).toMatchObject({
        code: 'UNAUTHENTICATED',
        message: notLoggedInMessage,
      });
      expect(provider.calls.search).toHaveLength(0);
      expect(provider.calls.trending).toHaveLength(0);
      expect(provider.calls.stream).toHaveLength(0);
    });
  });

  describe('GET /v1/tracks/search', () => {
    it('answers with the documented envelope and only allow-listed track fields', async () => {
      const res = await get(`${trackRoutes.search}?q=love`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const body = trackPageResponseSchema.parse(res.body);
      expect(body.meta.requestId).toBe(res.headers['x-request-id']);
      expect(body.data.tracks).toHaveLength(3);
      expect(res.headers['cache-control']).toBe('no-store');
      for (const track of body.data.tracks) {
        expect(Object.keys(track).sort()).toEqual(publicTrackFields);
      }
      expect(body.data.tracks[0]).toMatchObject({
        title: 'Song a1',
        artistName: 'Artist a1',
        durationMs: 215_000,
      });
    });

    it('never exposes the provider or its ids', async () => {
      provider.tracks = [
        providerTrack('zq9x1', {
          title: 'Plain title',
          artistName: 'Plain artist',
          artworkUrl: 'https://cdn.example/art.jpg',
        }),
      ];
      const res = await get(`${trackRoutes.search}?q=love`);
      const text = JSON.stringify(res.body);
      for (const secret of [
        'audius',
        'providerTrackId',
        'isStreamable',
        'zq9x1',
      ]) {
        expect(text).not.toContain(secret);
      }
    });

    it('cleans the search text and serves a repeat from the cache', async () => {
      await get(
        `${trackRoutes.search}?q=${encodeURIComponent('  Love   Song ')}`,
      );
      await get(`${trackRoutes.search}?q=love%20song`);
      expect(provider.calls.search).toHaveLength(1);
      expect(provider.calls.search[0]?.query).toBe('love song');
    });

    it('pages with a cursor', async () => {
      const first = await get(`${trackRoutes.search}?q=love&limit=2`);
      const firstPage = trackPageResponseSchema.parse(first.body).data;
      expect(firstPage.tracks.map((track) => track.title)).toEqual([
        'Song a1',
        'Song b2',
      ]);
      const cursor = defined(firstPage.nextCursor, 'nextCursor');
      const second = await get(
        `${trackRoutes.search}?q=love&limit=2&cursor=${encodeURIComponent(cursor)}`,
      );
      const secondPage = trackPageResponseSchema.parse(second.body).data;
      expect(secondPage.tracks.map((track) => track.title)).toEqual([
        'Song c3',
      ]);
      expect(secondPage.nextCursor).toBeNull();
    });

    it('hides tracks that cannot be played', async () => {
      provider.tracks = [
        providerTrack('a1'),
        providerTrack('b2', { isStreamable: false }),
      ];
      const res = await get(`${trackRoutes.search}?q=love`);
      expect(tracksOf(res).map((track) => track.title)).toEqual(['Song a1']);
    });

    const badQueries: [string, string, string][] = [
      ['no text at all', '', 'q'],
      ['blank text', '?q=%20%20%20', 'q'],
      [
        'text that is too long',
        `?q=${'x'.repeat(searchQueryMaxLength + 1)}`,
        'q',
      ],
      ['the same field twice', '?q=a&q=b', 'q'],
      ['a limit of 0', '?q=love&limit=0', 'limit'],
      [
        'a limit above the maximum',
        `?q=love&limit=${trackPageLimitMax + 1}`,
        'limit',
      ],
      ['a limit that is not a number', '?q=love&limit=lots', 'limit'],
      [
        'a cursor that is too long',
        `?q=love&cursor=${'x'.repeat(201)}`,
        'cursor',
      ],
      ['a cursor that is not ours', '?q=love&cursor=garbage', 'cursor'],
    ];
    it.each(badQueries)(
      'answers 400 for %s and never asks the music service',
      async (_name, query, field) => {
        const res = await get(`${trackRoutes.search}${query}`);
        expect(res.status).toBe(400);
        const error = errorOf(res);
        expect(error.code).toBe('VALIDATION_ERROR');
        expect(error.details?.map((detail) => detail.field)).toContain(field);
        expect(provider.calls.search).toHaveLength(0);
      },
    );

    it('answers 502 when the music service is down and nothing is cached', async () => {
      provider.mode = 'down';
      const res = await get(`${trackRoutes.search}?q=love`);
      expect(res.status).toBe(502);
      expect(errorOf(res).code).toBe('UPSTREAM_UNAVAILABLE');
    });
  });

  describe('GET /v1/tracks/trending', () => {
    it('lists tracks and passes the genre on', async () => {
      const res = await get(`${trackRoutes.trending}?genre=Electronic&limit=2`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(tracksOf(res)).toHaveLength(2);
      expect(provider.calls.trending[0]).toMatchObject({
        genre: 'Electronic',
        limit: 2,
        offset: 0,
      });
    });

    it('works without a genre', async () => {
      const res = await get(trackRoutes.trending);
      expect(res.status).toBe(200);
      expect(provider.calls.trending[0]?.genre).toBeUndefined();
    });

    it.each(['?genre=NotAGenre', '?genre=', '?limit=51', '?cursor=garbage'])(
      'answers 400 for %s',
      async (query) => {
        const res = await get(`${trackRoutes.trending}${query}`);
        expect(res.status).toBe(400);
        expect(errorOf(res).code).toBe('VALIDATION_ERROR');
        expect(provider.calls.trending).toHaveLength(0);
      },
    );
  });

  describe('GET /v1/tracks/:id', () => {
    async function savedTrackId(): Promise<string> {
      const search = await get(`${trackRoutes.search}?q=love`);
      return defined(tracksOf(search)[0], 'first track').id;
    }

    it('returns one saved track, allow-listed', async () => {
      const id = await savedTrackId();
      const res = await get(trackRoutes.one(id));
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const { track } = trackResponseSchema.parse(res.body).data;
      expect(track.id).toBe(id);
      expect(Object.keys(track).sort()).toEqual(publicTrackFields);
    });

    it('answers 404 for a well-formed id we do not have', async () => {
      const res = await get(trackRoutes.one(missingUuid));
      expect(res.status).toBe(404);
      expect(errorOf(res).code).toBe('NOT_FOUND');
    });

    it.each(['not-a-uuid', 'YmJWK', '123'])(
      'answers 400 for the malformed id %s (a provider id is never accepted)',
      async (id) => {
        const res = await get(trackRoutes.one(id));
        expect(res.status).toBe(400);
        const error = errorOf(res);
        expect(error.code).toBe('VALIDATION_ERROR');
        expect(error.details?.map((detail) => detail.field)).toContain('id');
        expect(provider.calls.track).toHaveLength(0);
      },
    );
  });

  describe('GET /v1/tracks/:id/stream', () => {
    async function savedTrackId(): Promise<string> {
      const search = await get(`${trackRoutes.search}?q=love`);
      return defined(tracksOf(search)[0], 'first track').id;
    }

    it('returns a play link that is never cached by the browser', async () => {
      const id = await savedTrackId();
      const res = await get(trackRoutes.stream(id));
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const link = streamLinkResponseSchema.parse(res.body).data;
      expect(link.url).toBe(fakeStreamUrl);
      expect(new Date(link.expiresAt).getTime()).toBeGreaterThan(Date.now());
      expect(res.headers['cache-control']).toBe('no-store');
    });

    it('asks the music service for the provider id, not ours', async () => {
      const id = await savedTrackId();
      await get(trackRoutes.stream(id));
      expect(provider.calls.stream).toEqual(['a1']);
    });

    it('does not keep the play link in Postgres or in the cache', async () => {
      const id = await savedTrackId();
      await get(trackRoutes.stream(id));
      expect(JSON.stringify(await ctx.prisma.track.findMany())).not.toContain(
        'signed',
      );
      expect([...kv.values.values()].join('\n')).not.toContain('signed');
    });

    it('answers 404 for an unknown track', async () => {
      const res = await get(trackRoutes.stream(missingUuid));
      expect(res.status).toBe(404);
      expect(provider.calls.stream).toHaveLength(0);
    });

    it('answers 410 when the track has been taken down, and remembers it', async () => {
      const id = await savedTrackId();
      provider.mode = 'trackGone';
      const gone = await get(trackRoutes.stream(id));
      expect(gone.status).toBe(410);
      expect(errorOf(gone).code).toBe('TRACK_UNAVAILABLE');
      provider.mode = 'working';
      provider.calls.stream.length = 0;
      const again = await get(trackRoutes.stream(id));
      expect(again.status).toBe(410);
      expect(provider.calls.stream).toHaveLength(0);
    });

    it('answers 502 when the music service is down', async () => {
      const id = await savedTrackId();
      provider.mode = 'down';
      const res = await get(trackRoutes.stream(id));
      expect(res.status).toBe(502);
      expect(errorOf(res).code).toBe('UPSTREAM_UNAVAILABLE');
    });

    it('answers 400 for a malformed id', async () => {
      const res = await get(trackRoutes.stream('YmJWK'));
      expect(res.status).toBe(400);
    });
  });
});

describe('catalog rate limits', () => {
  // A fresh app per test: the limiters' counters live in memory.
  afterEach(async () => {
    await resetAuthTables(ctx.prisma);
    await ctx.close();
  });

  async function startLimited(): Promise<void> {
    await start({ RATE_LIMIT_ENABLED: 'true', TRUST_PROXY_HOPS: '1' });
    await resetAuthTables(ctx.prisma);
    provider.tracks = [providerTrack('a1')];
  }

  /** A search from a pretend visitor at its own address, so only the user limit can stop it. */
  function searchFrom(address: string, who: CookieJar, text: string) {
    return get(`${trackRoutes.search}?q=${text}`, who).set(
      'X-Forwarded-For',
      address,
    );
  }

  it(`limits searches per address to ${rateLimits.catalogSearch.limit} a minute`, async () => {
    await startLimited();
    jar = await signUp('ip@example.com');
    const statuses: number[] = [];
    for (let call = 0; call <= rateLimits.catalogSearch.limit; call++) {
      statuses.push((await searchFrom('10.0.0.1', jar, 'love')).status);
    }
    expect(statuses.slice(0, rateLimits.catalogSearch.limit)).toEqual(
      Array<number>(rateLimits.catalogSearch.limit).fill(200),
    );
    expect(statuses.at(-1)).toBe(429);
  });

  const otherLimits = [
    ['trending', rateLimits.catalogTrending, trackRoutes.trending],
    ['one track', rateLimits.catalogTrack, trackRoutes.one(missingUuid)],
    ['a play link', rateLimits.catalogStream, trackRoutes.stream(missingUuid)],
  ] as const;
  it.each(otherLimits)(
    'limits %s per address, then answers 429 RATE_LIMITED',
    async (_name, rule, route) => {
      await startLimited();
      jar = await signUp('routes@example.com');
      for (let call = 0; call < rule.limit; call++) {
        const res = await get(route).set('X-Forwarded-For', '10.2.0.1');
        expect(res.status, `call ${call}`).not.toBe(429);
      }
      const blocked = await get(route).set('X-Forwarded-For', '10.2.0.1');
      expect(blocked.status).toBe(429);
      expect(errorOf(blocked).code).toBe('RATE_LIMITED');
    },
  );

  it(`limits one user to ${rateLimits.catalogSearchPerUser.limit} searches an hour, from any address`, async () => {
    await startLimited();
    jar = await signUp('user@example.com');
    const other = await signUp('other@example.com');
    const { limit } = rateLimits.catalogSearchPerUser;
    for (let call = 0; call < limit; call++) {
      const res = await searchFrom(
        `10.1.${Math.floor(call / 200)}.${call % 200}`,
        jar,
        `q${call}`,
      );
      expect(res.status, `search ${call}`).toBe(200);
    }
    const blocked = await searchFrom('10.9.9.9', jar, 'one-more');
    expect(blocked.status).toBe(429);
    expect(errorOf(blocked).code).toBe('RATE_LIMITED');
    expect(Number(blocked.headers['retry-after'] ?? 0)).toBeGreaterThanOrEqual(
      0,
    );
    // Someone else is not affected.
    expect((await searchFrom('10.9.9.9', other, 'fine')).status).toBe(200);
  });
});
