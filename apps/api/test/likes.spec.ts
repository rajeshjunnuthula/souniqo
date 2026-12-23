import {
  apiErrorResponseSchema,
  libraryTrackPageResponseSchema,
  libraryPageSize,
  likeStatusResponseSchema,
  type LibraryTrack,
} from '@souniqo/contracts';
import type { Track } from '@souniqo/database';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { notLoggedInMessage } from '../src/common/apiException.js';
import { PrismaLikesStore } from '../src/library/likesStore.js';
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

const likesPath = '/v1/me/likes';
const likeUrl = (trackId: string): string => `${likesPath}/${trackId}`;
const statusUrl = (ids: readonly string[]): string =>
  `${likesPath}/status?trackIds=${ids.join(',')}`;

const errorOf = (res: { body: unknown }) =>
  apiErrorResponseSchema.parse(res.body).error;
const pageOf = (res: { body: unknown }) =>
  libraryTrackPageResponseSchema.parse(res.body).data;

let ctx: TestApp;
let alice: CookieJar;
let bob: CookieJar;
let tracks: Track[];

async function reset(): Promise<void> {
  await resetAuthTables(ctx.prisma);
  await ctx.prisma.track.deleteMany();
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

async function userIdOf(email: string): Promise<string> {
  const user = await ctx.prisma.user.findFirstOrThrow({
    where: { emailNormalized: email },
  });
  return user.id;
}

describe('a visitor who is not logged in', () => {
  const routes: ['get' | 'put' | 'delete', string][] = [
    ['get', likesPath],
    ['get', statusUrl([missingUuid])],
    ['put', likeUrl(missingUuid)],
    ['delete', likeUrl(missingUuid)],
  ];
  it.each(routes)('is refused on %s %s with 401', async (method, path) => {
    const res = await call(ctx, method, path);
    expect(res.status).toBe(401);
    expect(errorOf(res)).toMatchObject({
      code: 'UNAUTHENTICATED',
      message: notLoggedInMessage,
    });
  });

  it('changes nothing', async () => {
    await call(ctx, 'put', likeUrl(tracks[0]?.id ?? ''));
    expect(await ctx.prisma.userTrackLike.count()).toBe(0);
  });
});

describe('PUT /v1/me/likes/:trackId', () => {
  it('likes the song and answers 204 with nothing in the body', async () => {
    const trackId = tracks[0]?.id ?? '';
    const res = await call(ctx, 'put', likeUrl(trackId), alice);
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    const rows = await ctx.prisma.userTrackLike.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.userId).toBe(await userIdOf('alice@example.com'));
    expect(rows[0]?.trackId).toBe(trackId);
  });

  it('answers 204 again for a repeat, leaves one like, and keeps the first time', async () => {
    const trackId = tracks[0]?.id ?? '';
    await call(ctx, 'put', likeUrl(trackId), alice);
    const first = await ctx.prisma.userTrackLike.findFirstOrThrow();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await call(ctx, 'put', likeUrl(trackId), alice)).status).toBe(204);
    const after = await ctx.prisma.userTrackLike.findMany();
    expect(after).toHaveLength(1);
    expect(after[0]?.createdAt.getTime()).toBe(first.createdAt.getTime());
  });

  it('is safe when many identical requests arrive at once', async () => {
    const trackId = tracks[0]?.id ?? '';
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        call(ctx, 'put', likeUrl(trackId), alice),
      ),
    );
    expect(results.map((res) => res.status)).toEqual(
      Array<number>(10).fill(204),
    );
    expect(await ctx.prisma.userTrackLike.count()).toBe(1);
  });

  it('answers 404 for a song we do not have, and likes nothing', async () => {
    const res = await call(ctx, 'put', likeUrl(missingUuid), alice);
    expect(res.status).toBe(404);
    expect(errorOf(res).code).toBe('NOT_FOUND');
    expect(await ctx.prisma.userTrackLike.count()).toBe(0);
  });

  it.each(['YmJWK', 'not-a-uuid', '123'])(
    'answers 400 for the id %s (only our own ids work)',
    async (id) => {
      const res = await call(ctx, 'put', likeUrl(id), alice);
      expect(res.status).toBe(400);
      expect(errorOf(res).details?.map((detail) => detail.field)).toContain(
        'trackId',
      );
    },
  );

  it('likes for the person logged in, whatever the request claims', async () => {
    const trackId = tracks[0]?.id ?? '';
    const bobId = await userIdOf('bob@example.com');
    const res = await call(
      ctx,
      'put',
      `${likeUrl(trackId)}?userId=${bobId}`,
      alice,
      { userId: bobId },
    );
    expect(res.status).toBe(204);
    const rows = await ctx.prisma.userTrackLike.findMany();
    expect(rows.map((row) => row.userId)).toEqual([
      await userIdOf('alice@example.com'),
    ]);
  });

  it('works for a song that has been taken down', async () => {
    const [gone] = await makeTracks(ctx.prisma, 1, { isStreamable: false });
    expect(
      (await call(ctx, 'put', likeUrl(gone?.id ?? ''), alice)).status,
    ).toBe(204);
  });

  it('refuses a request from another website (Origin check)', async () => {
    const res = await call(ctx, 'put', likeUrl(tracks[0]?.id ?? ''), alice).set(
      'Origin',
      'https://evil.example',
    );
    expect(res.status).toBe(403);
    expect(await ctx.prisma.userTrackLike.count()).toBe(0);
  });
});

describe('DELETE /v1/me/likes/:trackId', () => {
  it('removes the like, and answers 204 each time, even when there was none', async () => {
    const trackId = tracks[0]?.id ?? '';
    await call(ctx, 'put', likeUrl(trackId), alice);
    expect((await call(ctx, 'delete', likeUrl(trackId), alice)).status).toBe(
      204,
    );
    expect(await ctx.prisma.userTrackLike.count()).toBe(0);
    expect((await call(ctx, 'delete', likeUrl(trackId), alice)).status).toBe(
      204,
    );
    expect(
      (await call(ctx, 'delete', likeUrl(missingUuid), alice)).status,
    ).toBe(204);
  });

  it('removes only the caller’s like, never somebody else’s', async () => {
    const trackId = tracks[0]?.id ?? '';
    await call(ctx, 'put', likeUrl(trackId), alice);
    await call(ctx, 'put', likeUrl(trackId), bob);
    await call(ctx, 'delete', likeUrl(trackId), bob);
    const rows = await ctx.prisma.userTrackLike.findMany();
    expect(rows.map((row) => row.userId)).toEqual([
      await userIdOf('alice@example.com'),
    ]);
  });

  it('answers 400 for a malformed id', async () => {
    expect((await call(ctx, 'delete', likeUrl('YmJWK'), alice)).status).toBe(
      400,
    );
  });
});

describe('GET /v1/me/likes', () => {
  it('lists liked songs newest first, in the documented envelope', async () => {
    for (const track of tracks.slice(0, 3)) {
      await call(ctx, 'put', likeUrl(track.id), alice);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const res = await call(ctx, 'get', likesPath, alice);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const body = libraryTrackPageResponseSchema.parse(res.body);
    expect(body.data.tracks.map((track) => track.id)).toEqual(
      [tracks[2], tracks[1], tracks[0]].map((track) => track?.id),
    );
    expect(body.data.nextCursor).toBeNull();
    expect(body.meta.requestId).toBe(res.headers['x-request-id']);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('shows only the public fields plus isAvailable, never anything from the provider', async () => {
    await call(ctx, 'put', likeUrl(tracks[0]?.id ?? ''), alice);
    const res = await call(ctx, 'get', likesPath, alice);
    for (const track of pageOf(res).tracks) {
      expect(Object.keys(track).sort()).toEqual(libraryTrackFields);
    }
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('audius');
    expect(text).not.toContain('providerTrackId');
    expect(text).not.toContain('isStreamable');
  });

  it('keeps a song that was taken down, marked unavailable', async () => {
    const trackId = tracks[0]?.id ?? '';
    await call(ctx, 'put', likeUrl(trackId), alice);
    await ctx.prisma.track.update({
      where: { id: trackId },
      data: { isStreamable: false },
    });
    const shown = pageOf(await call(ctx, 'get', likesPath, alice)).tracks;
    expect(shown.map((track) => [track.id, track.isAvailable])).toEqual([
      [trackId, false],
    ]);
  });

  it('shows each person only their own likes', async () => {
    await call(ctx, 'put', likeUrl(tracks[0]?.id ?? ''), alice);
    await call(ctx, 'put', likeUrl(tracks[1]?.id ?? ''), bob);
    const aliceSees = pageOf(
      await call(ctx, 'get', likesPath, alice),
    ).tracks.map((track) => track.id);
    const bobSees = pageOf(await call(ctx, 'get', likesPath, bob)).tracks.map(
      (track) => track.id,
    );
    expect(aliceSees).toEqual([tracks[0]?.id]);
    expect(bobSees).toEqual([tracks[1]?.id]);
  });

  it('is empty for someone who has liked nothing', async () => {
    expect(pageOf(await call(ctx, 'get', likesPath, alice))).toEqual({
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
        `${likesPath}?cursor=${cursor}`,
        alice,
      );
      expect(res.status).toBe(400);
      expect(errorOf(res).details?.map((detail) => detail.field)).toContain(
        'cursor',
      );
    },
  );

  it('ignores a page size in the address: pages are always the same size', async () => {
    const many = await makeTracks(ctx.prisma, libraryPageSize + 5);
    const userId = await userIdOf('alice@example.com');
    const at = new Date();
    await ctx.prisma.userTrackLike.createMany({
      data: many.map((track) => ({ userId, trackId: track.id, createdAt: at })),
    });
    const res = await call(ctx, 'get', `${likesPath}?limit=1000`, alice);
    expect(pageOf(res).tracks).toHaveLength(libraryPageSize);
  });
});

describe('paging through likes', () => {
  /** Creates `count` songs and likes them all at the very same millisecond. */
  async function likeAllAtOnce(count: number, email: string): Promise<Track[]> {
    const made = await makeTracks(ctx.prisma, count);
    const userId = await userIdOf(email);
    const at = new Date(Date.now() - 60_000);
    await ctx.prisma.userTrackLike.createMany({
      data: made.map((track) => ({ userId, trackId: track.id, createdAt: at })),
    });
    return made;
  }

  async function allPages(who: CookieJar): Promise<LibraryTrack[][]> {
    const pages: LibraryTrack[][] = [];
    let cursor: string | null = null;
    do {
      const path: string =
        cursor === null
          ? likesPath
          : `${likesPath}?cursor=${encodeURIComponent(cursor)}`;
      const page = pageOf(await call(ctx, 'get', path, who));
      pages.push(page.tracks);
      cursor = page.nextCursor;
    } while (cursor !== null);
    return pages;
  }

  it('gives pages of 50, then 50, then the rest, with no song missing or repeated, even when every like has the same time', async () => {
    const made = await likeAllAtOnce(120, 'alice@example.com');
    const pages = await allPages(alice);
    expect(pages.map((page) => page.length)).toEqual([50, 50, 20]);
    const ids = pages.flat().map((track) => track.id);
    expect(new Set(ids).size).toBe(120);
    expect(new Set(ids)).toEqual(new Set(made.map((track) => track.id)));
    // Same time, so the tie is broken by song id, newest id first.
    expect(ids).toEqual([...ids].sort().reverse());
  });

  it('has a next page only when there really is one (exactly 50 likes is one page)', async () => {
    await likeAllAtOnce(libraryPageSize, 'alice@example.com');
    const page = pageOf(await call(ctx, 'get', likesPath, alice));
    expect(page.tracks).toHaveLength(libraryPageSize);
    expect(page.nextCursor).toBeNull();
  });

  it('does not repeat or skip anything when someone likes a new song while paging', async () => {
    await likeAllAtOnce(60, 'alice@example.com');
    const first = pageOf(await call(ctx, 'get', likesPath, alice));
    const [fresh] = await makeTracks(ctx.prisma, 1);
    await call(ctx, 'put', likeUrl(fresh?.id ?? ''), alice);
    const second = pageOf(
      await call(
        ctx,
        'get',
        `${likesPath}?cursor=${encodeURIComponent(first.nextCursor ?? '')}`,
        alice,
      ),
    );
    const ids = [...first.tracks, ...second.tracks].map((track) => track.id);
    expect(new Set(ids).size).toBe(60);
    expect(ids).not.toContain(fresh?.id);
  });

  it('does not skip a song when one already shown is unliked while paging', async () => {
    const made = await likeAllAtOnce(60, 'alice@example.com');
    const first = pageOf(await call(ctx, 'get', likesPath, alice));
    const firstId = first.tracks[0]?.id ?? '';
    await call(ctx, 'delete', likeUrl(firstId), alice);
    const second = pageOf(
      await call(
        ctx,
        'get',
        `${likesPath}?cursor=${encodeURIComponent(first.nextCursor ?? '')}`,
        alice,
      ),
    );
    expect(first.tracks.length + second.tracks.length).toBe(60);
    expect(second.tracks).toHaveLength(10);
    expect(made.map((track) => track.id)).toContain(firstId);
  });

  it('another person using someone’s cursor only ever gets their own songs', async () => {
    await likeAllAtOnce(60, 'alice@example.com');
    const [bobsSong] = await makeTracks(ctx.prisma, 1);
    await call(ctx, 'put', likeUrl(bobsSong?.id ?? ''), bob);
    const aliceFirst = pageOf(await call(ctx, 'get', likesPath, alice));
    const asBob = pageOf(
      await call(
        ctx,
        'get',
        `${likesPath}?cursor=${encodeURIComponent(aliceFirst.nextCursor ?? '')}`,
        bob,
      ),
    );
    const aliceIds = new Set(aliceFirst.tracks.map((track) => track.id));
    for (const track of asBob.tracks) {
      expect(aliceIds.has(track.id)).toBe(false);
    }
  });
});

describe('GET /v1/me/likes/status', () => {
  it('says which of the asked-about songs the caller has liked, in the order asked', async () => {
    const [a, b, c] = tracks;
    await call(ctx, 'put', likeUrl(c?.id ?? ''), alice);
    await call(ctx, 'put', likeUrl(a?.id ?? ''), alice);
    const res = await call(
      ctx,
      'get',
      statusUrl([a?.id ?? '', b?.id ?? '', c?.id ?? '']),
      alice,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(likeStatusResponseSchema.parse(res.body).data.likedTrackIds).toEqual(
      [a?.id, c?.id],
    );
  });

  it('does not show another person’s likes', async () => {
    const trackId = tracks[0]?.id ?? '';
    await call(ctx, 'put', likeUrl(trackId), bob);
    const res = await call(ctx, 'get', statusUrl([trackId]), alice);
    expect(likeStatusResponseSchema.parse(res.body).data.likedTrackIds).toEqual(
      [],
    );
  });

  it('simply leaves out a song we do not have', async () => {
    const res = await call(ctx, 'get', statusUrl([missingUuid]), alice);
    expect(likeStatusResponseSchema.parse(res.body).data.likedTrackIds).toEqual(
      [],
    );
  });

  it('accepts 50 songs and answers 400 for 51', async () => {
    const ids = (count: number): string[] =>
      Array.from(
        { length: count },
        (_u, n) => `019b2c00-0000-7000-8000-${String(n).padStart(12, '0')}`,
      );
    expect((await call(ctx, 'get', statusUrl(ids(50)), alice)).status).toBe(
      200,
    );
    const res = await call(ctx, 'get', statusUrl(ids(51)), alice);
    expect(res.status).toBe(400);
    expect(errorOf(res).details?.map((detail) => detail.field)).toContain(
      'trackIds',
    );
  });

  it.each([
    ['nothing', `${likesPath}/status`],
    ['an empty list', `${likesPath}/status?trackIds=`],
    ['a bad id', `${likesPath}/status?trackIds=nope`],
    [
      'the same song twice',
      `${likesPath}/status?trackIds=${missingUuid},${missingUuid}`,
    ],
    [
      'the field given twice',
      `${likesPath}/status?trackIds=${missingUuid}&trackIds=${missingUuid}`,
    ],
  ])('answers 400 for %s', async (_label, path) => {
    expect((await call(ctx, 'get', path, alice)).status).toBe(400);
  });
});

describe('the store keeps the first like time', () => {
  it('a later like of the same song does not move it', async () => {
    const store = new PrismaLikesStore(ctx.prisma);
    const userId = await userIdOf('alice@example.com');
    const trackId = tracks[0]?.id ?? '';
    const early = new Date('2026-01-01T00:00:00.000Z');
    await store.add(userId, trackId, early);
    await store.add(userId, trackId, new Date('2026-06-01T00:00:00.000Z'));
    const row = await ctx.prisma.userTrackLike.findFirstOrThrow();
    expect(row.createdAt).toEqual(early);
  });
});

describe('rate limit', () => {
  const limit = rateLimits.likesWrite.limit;
  const methods: ['put' | 'delete', string][] = [
    ['put', 'likes'],
    ['delete', 'unlikes'],
  ];

  it.each(methods)(
    `allows ${limit} %s requests a minute from one address, then answers 429 RATE_LIMITED`,
    async (method) => {
      const limited = await createTestApp({ RATE_LIMIT_ENABLED: 'true' });
      try {
        await resetAuthTables(limited.prisma);
        const who = await signUp(limited, 'limited@example.com');
        const statuses: number[] = [];
        for (let n = 0; n <= limit; n++) {
          statuses.push(
            (await call(limited, method, likeUrl(missingUuid), who)).status,
          );
        }
        const allowed = statuses.slice(0, limit);
        expect(allowed.every((status) => status !== 429)).toBe(true);
        const blocked = statuses.at(-1);
        expect(blocked).toBe(429);
      } finally {
        await resetAuthTables(limited.prisma);
        await limited.close();
      }
    },
  );

  it('is tighter than the general limit, so the specific rule really applies', () => {
    expect(limit).toBeLessThan(rateLimits.general.limit);
  });
});
