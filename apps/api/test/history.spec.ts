import {
  apiErrorResponseSchema,
  historyPageResponseSchema,
  libraryPageSize,
  type HistoryTrack,
} from '@souniqo/contracts';
import type { Track } from '@souniqo/database';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { notLoggedInMessage } from '../src/common/apiException.js';
import { PrismaHistoryStore } from '../src/library/historyStore.js';
import { rateLimits } from '../src/rateLimit/rateLimits.js';
import type { CookieJar } from './support/cookieJar.js';
import {
  call,
  libraryTrackFields,
  makeTracks,
  missingUuid,
  signUp,
} from './support/libraryHelpers.js';
import {
  createTestApp,
  resetAuthTables,
  type TestApp,
} from './support/testApp.js';

const historyPath = '/v1/me/history';
const errorOf = (res: { body: unknown }) =>
  apiErrorResponseSchema.parse(res.body).error;
const pageOf = (res: { body: unknown }) =>
  historyPageResponseSchema.parse(res.body).data;
const played = (who: CookieJar, trackId: string, body: object = { trackId }) =>
  call(ctx, 'post', historyPath, who, body);

let ctx: TestApp;
let alice: CookieJar;
let bob: CookieJar;
let tracks: Track[];

async function reset(): Promise<void> {
  await resetAuthTables(ctx.prisma);
  await ctx.prisma.track.deleteMany();
}

async function userIdOf(email: string): Promise<string> {
  const user = await ctx.prisma.user.findFirstOrThrow({
    where: { emailNormalized: email },
  });
  return user.id;
}

beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await reset();
  await ctx.close();
});
beforeEach(async () => {
  await reset();
  alice = await signUp(ctx, 'alice@example.com');
  bob = await signUp(ctx, 'bob@example.com');
  tracks = await makeTracks(ctx.prisma, 5);
});

describe('a visitor who is not logged in', () => {
  it.each([
    ['get', historyPath],
    ['post', historyPath],
  ] as const)('is refused on %s %s with 401', async (method, path) => {
    const res = await call(
      ctx,
      method,
      path,
      undefined,
      method === 'post' ? { trackId: missingUuid } : undefined,
    );
    expect(res.status).toBe(401);
    expect(errorOf(res)).toMatchObject({
      code: 'UNAUTHENTICATED',
      message: notLoggedInMessage,
    });
  });

  it('records nothing', async () => {
    await call(ctx, 'post', historyPath, undefined, { trackId: tracks[0]?.id });
    expect(await ctx.prisma.userTrackPlay.count()).toBe(0);
  });
});

describe('POST /v1/me/history', () => {
  it('notes the play: 204 with an empty body, one row, a count of 1', async () => {
    const trackId = tracks[0]?.id ?? '';
    const res = await played(alice, trackId);
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    const rows = await ctx.prisma.userTrackPlay.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      trackId,
      playCount: 1,
      userId: await userIdOf('alice@example.com'),
    });
  });

  it('adds one each time, and moves the time forward', async () => {
    const trackId = tracks[0]?.id ?? '';
    await played(alice, trackId);
    const first = await ctx.prisma.userTrackPlay.findFirstOrThrow();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await played(alice, trackId);
    await played(alice, trackId);
    const after = await ctx.prisma.userTrackPlay.findMany();
    expect(after).toHaveLength(1);
    expect(after[0]?.playCount).toBe(3);
    expect(after[0]?.lastPlayedAt.getTime()).toBeGreaterThan(
      first.lastPlayedAt.getTime(),
    );
  });

  it('counts every play when ten start at the same moment', async () => {
    const trackId = tracks[0]?.id ?? '';
    const results = await Promise.all(
      Array.from({ length: 10 }, () => played(alice, trackId)),
    );
    expect(results.map((res) => res.status)).toEqual(
      Array<number>(10).fill(204),
    );
    const row = await ctx.prisma.userTrackPlay.findFirstOrThrow();
    expect(row.playCount).toBe(10);
  });

  it('counts plays of different songs separately when they arrive together', async () => {
    await Promise.all(
      tracks.flatMap((track) => [
        played(alice, track.id),
        played(alice, track.id),
      ]),
    );
    const rows = await ctx.prisma.userTrackPlay.findMany();
    expect(rows).toHaveLength(5);
    expect(rows.every((row) => row.playCount === 2)).toBe(true);
  });

  it('answers 404 for a song we do not have, and notes nothing', async () => {
    const res = await played(alice, missingUuid);
    expect(res.status).toBe(404);
    expect(errorOf(res).code).toBe('NOT_FOUND');
    expect(await ctx.prisma.userTrackPlay.count()).toBe(0);
  });

  it.each([
    ['no body', {}],
    ['an id that is not a UUID', { trackId: 'YmJWK' }],
    ['a number', { trackId: 7 }],
    ['a list', { trackId: [missingUuid] }],
    ['null', { trackId: null }],
  ])('answers 400 for %s', async (_label, body) => {
    const res = await call(ctx, 'post', historyPath, alice, body);
    expect(res.status).toBe(400);
    expect(errorOf(res).details?.map((detail) => detail.field)).toContain(
      'trackId',
    );
  });

  it('ignores a count, a time or a user the request tries to set', async () => {
    const trackId = tracks[0]?.id ?? '';
    const bobId = await userIdOf('bob@example.com');
    await call(ctx, 'post', historyPath, alice, {
      trackId,
      playCount: 999,
      lastPlayedAt: '2000-01-01T00:00:00.000Z',
      userId: bobId,
    });
    const rows = await ctx.prisma.userTrackPlay.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.userId).toBe(await userIdOf('alice@example.com'));
    expect(rows[0]?.playCount).toBe(1);
    expect(rows[0]?.lastPlayedAt.getFullYear()).toBeGreaterThanOrEqual(2026);
  });

  it('refuses a request from another website (Origin check)', async () => {
    const res = await played(alice, tracks[0]?.id ?? '').set(
      'Origin',
      'https://evil.example',
    );
    expect(res.status).toBe(403);
    expect(await ctx.prisma.userTrackPlay.count()).toBe(0);
  });

  it('keeps each person’s count to themselves', async () => {
    const trackId = tracks[0]?.id ?? '';
    await played(alice, trackId);
    await played(alice, trackId);
    await played(bob, trackId);
    const bobRow = await ctx.prisma.userTrackPlay.findFirstOrThrow({
      where: { userId: await userIdOf('bob@example.com') },
    });
    expect(bobRow.playCount).toBe(1);
  });
});

describe('GET /v1/me/history', () => {
  it('lists each song once, most recently played first, with how many times', async () => {
    const [a, b, c] = tracks;
    for (const track of [a, b, c, a]) {
      await played(alice, track?.id ?? '');
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const res = await call(ctx, 'get', historyPath, alice);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const body = historyPageResponseSchema.parse(res.body);
    expect(
      body.data.tracks.map((track) => [track.id, track.playCount]),
    ).toEqual([
      [a?.id, 2],
      [c?.id, 1],
      [b?.id, 1],
    ]);
    expect(body.data.nextCursor).toBeNull();
    expect(body.meta.requestId).toBe(res.headers['x-request-id']);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('shows when each was last played as a time, newest first', async () => {
    await played(alice, tracks[0]?.id ?? '');
    await new Promise((resolve) => setTimeout(resolve, 10));
    await played(alice, tracks[1]?.id ?? '');
    const times = pageOf(await call(ctx, 'get', historyPath, alice)).tracks.map(
      (track) => Date.parse(track.lastPlayedAt),
    );
    expect(times).toHaveLength(2);
    expect(times[0]).toBeGreaterThan(times[1] ?? Number.POSITIVE_INFINITY);
  });

  it('shows only the public fields plus isAvailable, lastPlayedAt and playCount', async () => {
    await played(alice, tracks[0]?.id ?? '');
    const res = await call(ctx, 'get', historyPath, alice);
    for (const track of pageOf(res).tracks) {
      expect(Object.keys(track).sort()).toEqual(
        [...libraryTrackFields, 'lastPlayedAt', 'playCount'].sort(),
      );
    }
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('providerTrackId');
    expect(text).not.toContain('isStreamable');
    expect(text).not.toContain('audius');
  });

  it('keeps a song that was taken down, marked unavailable', async () => {
    const trackId = tracks[0]?.id ?? '';
    await played(alice, trackId);
    await ctx.prisma.track.update({
      where: { id: trackId },
      data: { isStreamable: false },
    });
    const shown = pageOf(await call(ctx, 'get', historyPath, alice)).tracks;
    expect(shown.map((track) => [track.id, track.isAvailable])).toEqual([
      [trackId, false],
    ]);
  });

  it('shows each person only what they played', async () => {
    await played(alice, tracks[0]?.id ?? '');
    await played(bob, tracks[1]?.id ?? '');
    const aliceSees = pageOf(
      await call(ctx, 'get', historyPath, alice),
    ).tracks.map((track) => track.id);
    const bobSees = pageOf(await call(ctx, 'get', historyPath, bob)).tracks.map(
      (track) => track.id,
    );
    expect(aliceSees).toEqual([tracks[0]?.id]);
    expect(bobSees).toEqual([tracks[1]?.id]);
  });

  it('is empty before anything is played', async () => {
    expect(pageOf(await call(ctx, 'get', historyPath, alice))).toEqual({
      tracks: [],
      nextCursor: null,
    });
  });

  it.each(['garbage', 'a'.repeat(201)])(
    'answers 400 for the cursor %j',
    async (cursor) => {
      const res = await call(
        ctx,
        'get',
        `${historyPath}?cursor=${cursor}`,
        alice,
      );
      expect(res.status).toBe(400);
      expect(errorOf(res).details?.map((detail) => detail.field)).toContain(
        'cursor',
      );
    },
  );
});

describe('paging through history', () => {
  async function playedAllAtOnce(count: number): Promise<Track[]> {
    const made = await makeTracks(ctx.prisma, count);
    const userId = await userIdOf('alice@example.com');
    const at = new Date(Date.now() - 60_000);
    await ctx.prisma.userTrackPlay.createMany({
      data: made.map((track) => ({
        userId,
        trackId: track.id,
        lastPlayedAt: at,
      })),
    });
    return made;
  }

  async function allPages(who: CookieJar): Promise<HistoryTrack[][]> {
    const pages: HistoryTrack[][] = [];
    let cursor: string | null = null;
    do {
      const path: string =
        cursor === null
          ? historyPath
          : `${historyPath}?cursor=${encodeURIComponent(cursor)}`;
      const page = pageOf(await call(ctx, 'get', path, who));
      pages.push(page.tracks);
      cursor = page.nextCursor;
    } while (cursor !== null);
    return pages;
  }

  it('gives 50, 50 and the rest, nothing missing or repeated, even when every play has the same time', async () => {
    const made = await playedAllAtOnce(120);
    const pages = await allPages(alice);
    expect(pages.map((page) => page.length)).toEqual([50, 50, 20]);
    const ids = pages.flat().map((track) => track.id);
    expect(new Set(ids).size).toBe(120);
    expect(new Set(ids)).toEqual(new Set(made.map((track) => track.id)));
    expect(ids).toEqual([...ids].sort().reverse());
  });

  it('exactly one page is one page', async () => {
    await playedAllAtOnce(libraryPageSize);
    const page = pageOf(await call(ctx, 'get', historyPath, alice));
    expect(page.tracks).toHaveLength(libraryPageSize);
    expect(page.nextCursor).toBeNull();
  });

  it('does not repeat anything when a song already shown is played again while paging', async () => {
    await playedAllAtOnce(60);
    const first = pageOf(await call(ctx, 'get', historyPath, alice));
    await played(alice, first.tracks[0]?.id ?? '');
    const second = pageOf(
      await call(
        ctx,
        'get',
        `${historyPath}?cursor=${encodeURIComponent(first.nextCursor ?? '')}`,
        alice,
      ),
    );
    const ids = [...first.tracks, ...second.tracks].map((track) => track.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(second.tracks).toHaveLength(10);
  });
});

describe('the store never sets a time backwards', () => {
  it('a play handled late (with an earlier time) still counts but keeps the later time', async () => {
    const store = new PrismaHistoryStore(ctx.prisma);
    const userId = await userIdOf('alice@example.com');
    const trackId = tracks[0]?.id ?? '';
    const later = new Date('2026-12-23T10:00:00.000Z');
    await store.record(userId, trackId, later);
    await store.record(userId, trackId, new Date('2026-12-23T09:59:59.000Z'));
    const row = await ctx.prisma.userTrackPlay.findFirstOrThrow();
    expect(row.lastPlayedAt).toEqual(later);
    expect(row.playCount).toBe(2);
  });
});

describe('rate limit', () => {
  it(`allows ${rateLimits.historyWrite.limit} plays a minute from one address, then answers 429`, async () => {
    const limited = await createTestApp({ RATE_LIMIT_ENABLED: 'true' });
    try {
      await resetAuthTables(limited.prisma);
      const who = await signUp(limited, 'limited@example.com');
      const statuses: number[] = [];
      for (let n = 0; n <= rateLimits.historyWrite.limit; n++) {
        statuses.push(
          (
            await call(limited, 'post', historyPath, who, {
              trackId: missingUuid,
            })
          ).status,
        );
      }
      expect(
        statuses
          .slice(0, rateLimits.historyWrite.limit)
          .every((status) => status === 404),
      ).toBe(true);
      expect(statuses.at(-1)).toBe(429);
    } finally {
      await resetAuthTables(limited.prisma);
      await limited.close();
    }
  });
});
