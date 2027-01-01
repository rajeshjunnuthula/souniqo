import { randomUUID } from 'node:crypto';
import {
  apiErrorResponseSchema,
  historyPageResponseSchema,
  libraryPageSize,
  type HistoryTrack,
} from '@souniqo/contracts';
import type { Track } from '@souniqo/database';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { notLoggedInMessage } from '../src/common/apiException.js';
import type { CookieJar } from './support/cookieJar.js';
import {
  call,
  libraryTrackFields,
  makeTracks,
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
/** A play, made the way the website makes one now: a "started" event. */
const played = (who: CookieJar, trackId: string) =>
  call(ctx, 'post', '/v1/playback/events', who, {
    type: 'started',
    eventId: randomUUID(),
    trackId,
    occurredAt: new Date().toISOString(),
  });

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
  it('is refused on GET /v1/me/history with 401', async () => {
    const res = await call(ctx, 'get', historyPath);
    expect(res.status).toBe(401);
    expect(errorOf(res)).toMatchObject({
      code: 'UNAUTHENTICATED',
      message: notLoggedInMessage,
    });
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
