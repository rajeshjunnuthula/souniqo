import {
  moodTrackCount,
  musicMoods,
  streamLinkResponseSchema,
  trackPageResponseSchema,
  trendingGenres,
} from '@souniqo/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CookieJar } from './support/cookieJar.js';
import { defined } from './support/defined.js';
import { MemoryKeyValueStore } from './support/fakeMusicProvider.js';
import {
  createTestApp,
  resetAuthTables,
  type TestApp,
} from './support/testApp.js';
import { testWebOrigin } from './support/testEnv.js';
import { authRoutes } from './support/authRoutes.js';

/**
 * Talks to the real Audius (about 16 requests). Skipped unless AUDIUS_LIVE=1, so normal runs
 * never touch the internet. Run it with `pnpm --filter @souniqo/api test:live`.
 */
const isLive = process.env['AUDIUS_LIVE'] === '1';

describe.skipIf(!isLive)('the real Audius, through our API', () => {
  let ctx: TestApp;
  const jar = new CookieJar();

  beforeAll(async () => {
    // Only the catalog's Redis is faked: the music service is the real one.
    ctx = await createTestApp({}, { keyValueStore: new MemoryKeyValueStore() });
    await resetAuthTables(ctx.prisma);
    await ctx.prisma.track.deleteMany();
    const res = await request(ctx.server)
      .post(authRoutes.register)
      .set('Origin', testWebOrigin)
      .send({
        displayName: 'Live',
        email: 'live@example.com',
        password: 'correct-horse-battery-staple',
      });
    jar.update(res);
  });

  afterAll(async () => {
    await ctx.prisma.track.deleteMany();
    await resetAuthTables(ctx.prisma);
    await ctx.close();
  });

  it.each(musicMoods)('has a full row of %s songs', async (mood) => {
    const path = `/v1/tracks/mood?mood=${mood}`;
    const res = await request(ctx.server)
      .get(path)
      .set('Cookie', jar.header(path));
    expect(res.status).toBe(200);
    const { tracks } = trackPageResponseSchema.parse(res.body).data;
    expect(tracks).toHaveLength(moodTrackCount);
  });

  function get(path: string) {
    return request(ctx.server).get(path).set('Cookie', jar.header(path));
  }

  it('searches, and every track fits our public shape', async () => {
    const res = await get('/v1/tracks/search?q=lofi&limit=10');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const { tracks } = trackPageResponseSchema.parse(res.body).data;
    expect(tracks.length).toBeGreaterThan(0);
  });

  it('lists trending tracks, with and without a genre', async () => {
    const all = await get('/v1/tracks/trending?limit=5');
    expect(all.status).toBe(200);
    expect(
      trackPageResponseSchema.parse(all.body).data.tracks.length,
    ).toBeGreaterThan(0);
    const electronic = await get(
      '/v1/tracks/trending?genre=Electronic&limit=5',
    );
    expect(electronic.status).toBe(200);
    expect(trendingGenres).toContain('Electronic');
  });

  it('hands out a play link that really serves audio', async () => {
    const search = await get('/v1/tracks/search?q=lofi&limit=10');
    const track = defined(
      trackPageResponseSchema.parse(search.body).data.tracks[0],
      'a track',
    );
    const one = await get(`/v1/tracks/${track.id}`);
    expect(one.status).toBe(200);

    const stream = await get(`/v1/tracks/${track.id}/stream`);
    expect(stream.status, JSON.stringify(stream.body)).toBe(200);
    const { url } = streamLinkResponseSchema.parse(stream.body).data;
    expect(url.startsWith('https://')).toBe(true);

    // Ask for the first kilobyte only, like a browser starting playback.
    const audio = await fetch(url, { headers: { Range: 'bytes=0-1023' } });
    expect([200, 206]).toContain(audio.status);
    expect(audio.headers.get('content-type') ?? '').toMatch(/^audio\//);
    await audio.body?.cancel();
  });

  it('says 404 for an id we do not have, and 400 for a malformed one', async () => {
    expect(
      (await get('/v1/tracks/00000000-0000-4000-8000-000000000000')).status,
    ).toBe(404);
    expect((await get('/v1/tracks/YmJWK')).status).toBe(400);
  });
});
