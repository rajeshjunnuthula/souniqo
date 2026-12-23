import {
  apiErrorResponseSchema,
  maxPlaylistsPerUser,
  maxTracksPerPlaylist,
  libraryPageSize,
  playlistCoverCount,
  playlistDetailResponseSchema,
  playlistResponseSchema,
  playlistsResponseSchema,
  addPlaylistTrackResponseSchema,
  type PlaylistSummary,
} from '@souniqo/contracts';
import type { Track } from '@souniqo/database';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { notLoggedInMessage } from '../src/common/apiException.js';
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

const listPath = '/v1/me/playlists';
const playlistPath = (id: string): string => `/v1/playlists/${id}`;
const tracksPath = (id: string): string => `${playlistPath(id)}/tracks`;
const trackPath = (id: string, trackId: string): string =>
  `${tracksPath(id)}/${trackId}`;
const positionPath = (id: string, trackId: string): string =>
  `${trackPath(id, trackId)}/position`;

const errorOf = (res: { body: unknown }) =>
  apiErrorResponseSchema.parse(res.body).error;
const summaryOf = (res: { body: unknown }): PlaylistSummary =>
  playlistResponseSchema.parse(res.body).data.playlist;

let ctx: TestApp;
let alice: CookieJar;
let bob: CookieJar;
let aliceId: string;
let tracks: Track[];

async function reset(): Promise<void> {
  await resetAuthTables(ctx.prisma);
  await ctx.prisma.track.deleteMany();
}

async function userIdOf(email: string): Promise<string> {
  return (
    await ctx.prisma.user.findFirstOrThrow({
      where: { emailNormalized: email },
    })
  ).id;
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
  aliceId = await userIdOf('alice@example.com');
  tracks = await makeTracks(ctx.prisma, 6);
});

/** Creates a playlist straight in the database, with the given songs in order. */
async function seedPlaylist(
  ownerId: string,
  name: string,
  songs: readonly Track[] = [],
): Promise<string> {
  const playlist = await ctx.prisma.playlist.create({
    data: { ownerId, name },
  });
  if (songs.length > 0) {
    await ctx.prisma.playlistTrack.createMany({
      data: songs.map((song, position) => ({
        playlistId: playlist.id,
        trackId: song.id,
        position,
      })),
    });
  }
  return playlist.id;
}

async function orderOf(playlistId: string): Promise<string[]> {
  const rows = await ctx.prisma.playlistTrack.findMany({
    where: { playlistId },
    orderBy: { position: 'asc' },
  });
  return rows.map((row) => row.trackId);
}

/** The positions in a playlist, which must always be exactly 0, 1, 2, ... */
async function expectDense(playlistId: string): Promise<void> {
  const rows = await ctx.prisma.playlistTrack.findMany({
    where: { playlistId },
    orderBy: { position: 'asc' },
  });
  expect(rows.map((row) => row.position)).toEqual(
    rows.map((_row, index) => index),
  );
}

async function everything(): Promise<string> {
  const playlists = await ctx.prisma.playlist.findMany({
    orderBy: { id: 'asc' },
  });
  const entries = await ctx.prisma.playlistTrack.findMany({
    orderBy: [{ playlistId: 'asc' }, { trackId: 'asc' }],
  });
  return JSON.stringify({ playlists, entries });
}

const ids = (list: readonly Track[]): string[] => list.map((track) => track.id);

// ---------------------------------------------------------------------------------------------
describe('who can do what: every route as visitor, other person and owner', () => {
  interface Route {
    name: string;
    method: 'get' | 'post' | 'patch' | 'put' | 'delete';
    path: (playlistId: string, trackId: string) => string;
    body?: (trackId: string) => object;
    ownerStatus: number;
    /** Routes that name a playlist answer 404 to everyone but its owner. */
    onePlaylist: boolean;
  }
  const routes: Route[] = [
    {
      name: 'list',
      method: 'get',
      path: () => listPath,
      ownerStatus: 200,
      onePlaylist: false,
    },
    {
      name: 'create',
      method: 'post',
      path: () => listPath,
      body: () => ({ name: 'New' }),
      ownerStatus: 201,
      onePlaylist: false,
    },
    {
      name: 'read',
      method: 'get',
      path: (p) => playlistPath(p),
      ownerStatus: 200,
      onePlaylist: true,
    },
    {
      name: 'rename',
      method: 'patch',
      path: (p) => playlistPath(p),
      body: () => ({ name: 'Renamed' }),
      ownerStatus: 200,
      onePlaylist: true,
    },
    {
      name: 'delete',
      method: 'delete',
      path: (p) => playlistPath(p),
      ownerStatus: 204,
      onePlaylist: true,
    },
    {
      name: 'add a song',
      method: 'post',
      path: (p) => tracksPath(p),
      body: (trackId) => ({ trackId }),
      ownerStatus: 201,
      onePlaylist: true,
    },
    {
      name: 'remove a song',
      method: 'delete',
      path: (p, t) => trackPath(p, t),
      ownerStatus: 204,
      onePlaylist: true,
    },
    {
      name: 'move a song',
      method: 'put',
      path: (p, t) => positionPath(p, t),
      body: () => ({ position: 0 }),
      ownerStatus: 200,
      onePlaylist: true,
    },
  ];

  async function setup() {
    const [first, second, third] = tracks;
    const playlistId = await seedPlaylist(aliceId, 'Alice mix', [
      first as Track,
      second as Track,
    ]);
    return { playlistId, inList: second as Track, spare: third as Track };
  }
  const fill = (route: Route, trackId: string): object | undefined =>
    route.body?.(trackId);

  it.each(routes)(
    'visitor: $name answers 401 and changes nothing',
    async (route) => {
      const { playlistId, inList, spare } = await setup();
      const before = await everything();
      const trackId = route.name === 'add a song' ? spare.id : inList.id;
      const res = await call(
        ctx,
        route.method,
        route.path(playlistId, trackId),
        undefined,
        fill(route, trackId),
      );
      expect(res.status).toBe(401);
      expect(errorOf(res)).toMatchObject({
        code: 'UNAUTHENTICATED',
        message: notLoggedInMessage,
      });
      expect(await everything()).toBe(before);
    },
  );

  it.each(routes.filter((route) => route.onePlaylist))(
    "another person: $name on someone else's playlist is a plain 404 and changes nothing",
    async (route) => {
      const { playlistId, inList, spare } = await setup();
      const before = await everything();
      const trackId = route.name === 'add a song' ? spare.id : inList.id;
      const res = await call(
        ctx,
        route.method,
        route.path(playlistId, trackId),
        bob,
        fill(route, trackId),
      );
      expect(res.status).toBe(404);
      expect(errorOf(res).code).toBe('NOT_FOUND');
      expect(await everything()).toBe(before);
    },
  );

  it.each(routes.filter((route) => route.onePlaylist))(
    "another person's 404 for $name looks exactly like a playlist that does not exist (ids cannot be probed)",
    async (route) => {
      const { playlistId, inList, spare } = await setup();
      const trackId = route.name === 'add a song' ? spare.id : inList.id;
      const real = await call(
        ctx,
        route.method,
        route.path(playlistId, trackId),
        bob,
        fill(route, trackId),
      );
      const ghost = await call(
        ctx,
        route.method,
        route.path(missingUuid, trackId),
        bob,
        fill(route, trackId),
      );
      expect(real.status).toBe(ghost.status);
      const { requestId: _a, ...realError } = errorOf(real);
      const { requestId: _b, ...ghostError } = errorOf(ghost);
      expect(realError).toEqual(ghostError);
    },
  );

  it.each(routes)('owner: $name works (%#)', async (route) => {
    const { playlistId, inList, spare } = await setup();
    const trackId = route.name === 'add a song' ? spare.id : inList.id;
    const res = await call(
      ctx,
      route.method,
      route.path(playlistId, trackId),
      alice,
      fill(route, trackId),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(route.ownerStatus);
  });

  it("the other person's own list never includes someone else's playlists", async () => {
    await setup();
    const res = await call(ctx, 'get', listPath, bob);
    expect(playlistsResponseSchema.parse(res.body).data.playlists).toEqual([]);
  });

  it('refuses a request from another website on every change (Origin check)', async () => {
    const { playlistId, inList } = await setup();
    const before = await everything();
    for (const route of routes.filter((r) => r.method !== 'get')) {
      const res = await call(
        ctx,
        route.method,
        route.path(playlistId, inList.id),
        alice,
        fill(route, inList.id),
      ).set('Origin', 'https://evil.example');
      expect(res.status, route.name).toBe(403);
    }
    expect(await everything()).toBe(before);
  });
});

// ---------------------------------------------------------------------------------------------
describe('creating and listing playlists', () => {
  it('creates a playlist for the person logged in and answers 201 with its summary', async () => {
    const res = await call(ctx, 'post', listPath, alice, {
      name: 'Late night drive',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const playlist = summaryOf(res);
    expect(playlist).toMatchObject({
      name: 'Late night drive',
      trackCount: 0,
      durationMs: 0,
      coverUrls: [],
    });
    const row = await ctx.prisma.playlist.findUniqueOrThrow({
      where: { id: playlist.id },
    });
    expect(row.ownerId).toBe(aliceId);
  });

  it('shows only the fields of a summary (never the owner)', async () => {
    const res = await call(ctx, 'post', listPath, alice, { name: 'Mix' });
    expect(Object.keys(summaryOf(res)).sort()).toEqual([
      'coverUrls',
      'durationMs',
      'id',
      'name',
      'trackCount',
      'updatedAt',
    ]);
    expect(JSON.stringify(res.body)).not.toContain(aliceId);
  });

  it('cleans the name, like the contract says', async () => {
    const res = await call(ctx, 'post', listPath, alice, {
      name: '  Late   night\n drive  ',
    });
    expect(summaryOf(res).name).toBe('Late night drive');
  });

  it('creates for the logged-in person even if the body names another owner', async () => {
    const res = await call(ctx, 'post', listPath, alice, {
      name: 'Mix',
      ownerId: await userIdOf('bob@example.com'),
    });
    const row = await ctx.prisma.playlist.findUniqueOrThrow({
      where: { id: summaryOf(res).id },
    });
    expect(row.ownerId).toBe(aliceId);
  });

  it.each([
    ['no name', {}],
    ['an empty name', { name: '' }],
    ['only spaces', { name: '   ' }],
    ['101 characters', { name: 'x'.repeat(101) }],
    ['a hidden control character', { name: 'Mix\u0000' }],
    ['a text-direction override', { name: 'Mix‮fdp' }],
    ['a number', { name: 5 }],
  ])(
    'answers 400 for %s, naming the field, and creates nothing',
    async (_label, body) => {
      const res = await call(ctx, 'post', listPath, alice, body);
      expect(res.status).toBe(400);
      expect(errorOf(res).details?.map((detail) => detail.field)).toContain(
        'name',
      );
      expect(await ctx.prisma.playlist.count()).toBe(0);
    },
  );

  it('lets two people (and one person) use the same name', async () => {
    await call(ctx, 'post', listPath, alice, { name: 'Mix' });
    await call(ctx, 'post', listPath, alice, { name: 'Mix' });
    await call(ctx, 'post', listPath, bob, { name: 'Mix' });
    expect(await ctx.prisma.playlist.count()).toBe(3);
  });

  it('lists the caller’s playlists, most recently changed first', async () => {
    const first = summaryOf(
      await call(ctx, 'post', listPath, alice, { name: 'First' }),
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    const second = summaryOf(
      await call(ctx, 'post', listPath, alice, { name: 'Second' }),
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    await call(ctx, 'post', tracksPath(first.id), alice, {
      trackId: tracks[0]?.id,
    });
    const res = await call(ctx, 'get', listPath, alice);
    expect(
      playlistsResponseSchema.parse(res.body).data.playlists.map((p) => p.id),
    ).toEqual([first.id, second.id]);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('shows each playlist’s song count, total length and up to four covers in order, skipping songs without one', async () => {
    const songs = await makeTracks(ctx.prisma, 6);
    // Covers whose alphabetical order is the opposite of playlist order, so the order is really tested.
    for (const [index, song] of songs.entries()) {
      songs[index] = await ctx.prisma.track.update({
        where: { id: song.id },
        data: {
          artworkUrl: `https://cdn.example/${String.fromCharCode(122 - index)}.jpg`,
        },
      });
    }
    await ctx.prisma.track.update({
      where: { id: songs[1]?.id ?? '' },
      data: { artworkUrl: null },
    });
    songs[1] = await ctx.prisma.track.findUniqueOrThrow({
      where: { id: songs[1]?.id ?? '' },
    });
    const id = await seedPlaylist(aliceId, 'Covers', songs);
    const res = await call(ctx, 'get', listPath, alice);
    const [playlist] = playlistsResponseSchema.parse(res.body).data.playlists;
    expect(playlist?.id).toBe(id);
    expect(playlist?.trackCount).toBe(6);
    expect(playlist?.durationMs).toBe(6 * 200_000);
    expect(playlist?.coverUrls).toHaveLength(playlistCoverCount);
    const expected = songs
      .filter((song) => song.id !== songs[1]?.id)
      .slice(0, playlistCoverCount);
    expect(playlist?.coverUrls).toEqual(
      expected.map((song) => song.artworkUrl),
    );
  });

  it('adds up lengths larger than 32 bits correctly', async () => {
    const [long] = await makeTracks(ctx.prisma, 1);
    await ctx.prisma.track.update({
      where: { id: long?.id ?? '' },
      data: { durationMs: 2_000_000_000 },
    });
    const [other] = await makeTracks(ctx.prisma, 1);
    await ctx.prisma.track.update({
      where: { id: other?.id ?? '' },
      data: { durationMs: 2_000_000_000 },
    });
    await seedPlaylist(aliceId, 'Huge', [long as Track, other as Track]);
    const [playlist] = playlistsResponseSchema.parse(
      (await call(ctx, 'get', listPath, alice)).body,
    ).data.playlists;
    expect(playlist?.durationMs).toBe(4_000_000_000);
  });

  it('is empty for someone with no playlists', async () => {
    const res = await call(ctx, 'get', listPath, bob);
    expect(playlistsResponseSchema.parse(res.body).data.playlists).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
describe('a person with several playlists always gets the one they asked about', () => {
  /** An older playlist and a newer one, so "the first in the list" is not the one being asked about. */
  async function two() {
    const older = await seedPlaylist(aliceId, 'Older', tracks.slice(0, 2));
    await new Promise((resolve) => setTimeout(resolve, 15));
    const newer = await seedPlaylist(aliceId, 'Newer', tracks.slice(2, 3));
    return { older, newer };
  }

  it('reading', async () => {
    const { older } = await two();
    const body = playlistDetailResponseSchema.parse(
      (await call(ctx, 'get', playlistPath(older), alice)).body,
    );
    expect(body.data.playlist).toMatchObject({
      id: older,
      name: 'Older',
      trackCount: 2,
    });
  });

  it('adding a song that is already there (which changes nothing)', async () => {
    const { older } = await two();
    const res = await call(ctx, 'post', tracksPath(older), alice, {
      trackId: tracks[0]?.id,
    });
    expect(res.status).toBe(200);
    expect(
      addPlaylistTrackResponseSchema.parse(res.body).data.playlist,
    ).toMatchObject({ id: older, name: 'Older', trackCount: 2 });
  });

  it('moving a song to where it already is (which changes nothing)', async () => {
    const { older } = await two();
    const res = await call(
      ctx,
      'put',
      positionPath(older, tracks[0]?.id ?? ''),
      alice,
      { position: 0 },
    );
    expect(summaryOf(res)).toMatchObject({
      id: older,
      name: 'Older',
      trackCount: 2,
    });
  });

  it('renaming, adding, and moving for real', async () => {
    const { older } = await two();
    expect(
      summaryOf(
        await call(ctx, 'patch', playlistPath(older), alice, {
          name: 'Older!',
        }),
      ),
    ).toMatchObject({ id: older, name: 'Older!' });
    const added = await call(ctx, 'post', tracksPath(older), alice, {
      trackId: tracks[4]?.id,
    });
    expect(
      addPlaylistTrackResponseSchema.parse(added.body).data.playlist,
    ).toMatchObject({ id: older, trackCount: 3 });
    expect(
      summaryOf(
        await call(
          ctx,
          'put',
          positionPath(older, tracks[4]?.id ?? ''),
          alice,
          { position: 0 },
        ),
      ),
    ).toMatchObject({ id: older, trackCount: 3 });
  });

  it('creating describes the new one, not the first in the list', async () => {
    await two();
    const created = summaryOf(
      await call(ctx, 'post', listPath, alice, { name: 'Brand new' }),
    );
    expect(created).toMatchObject({ name: 'Brand new', trackCount: 0 });
  });
});

// ---------------------------------------------------------------------------------------------
describe('changes to the same playlist queue up (the lock), and nothing else waits', () => {
  const settleMs = 500;

  /**
   * Holds a database lock, runs `action` while it is held, and reports whether the action had
   * finished before the lock was let go. A change that has to wait is held back; one that does not
   * finishes straight away.
   */
  async function whileLocked(
    lock: { kind: 'playlist' | 'user'; id: string },
    action: () => PromiseLike<{ status: number }>,
  ): Promise<{ finishedWhileLocked: boolean; status: number }> {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => undefined;
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const holder = ctx.prisma.$transaction(
      async (tx) => {
        if (lock.kind === 'playlist') {
          await tx.$queryRaw`SELECT "id" FROM "playlists" WHERE "id" = ${lock.id}::uuid FOR UPDATE`;
        } else {
          await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${lock.id}::uuid FOR NO KEY UPDATE`;
        }
        locked();
        await held;
      },
      { timeout: 20_000 },
    );
    await isLocked;
    let finished = false;
    const request = Promise.resolve(action()).then((res) => {
      finished = true;
      return res;
    });
    await new Promise((resolve) => setTimeout(resolve, settleMs));
    const finishedWhileLocked = finished;
    release();
    await holder;
    const res = await request;
    return { finishedWhileLocked, status: res.status };
  }

  async function playlistWithSongs(): Promise<string> {
    return seedPlaylist(aliceId, 'Locked', tracks.slice(0, 3));
  }

  it.each([
    [
      'adding a song',
      (id: string) =>
        call(ctx, 'post', tracksPath(id), alice, { trackId: tracks[4]?.id }),
      201,
    ],
    [
      'removing a song',
      (id: string) =>
        call(ctx, 'delete', trackPath(id, tracks[0]?.id ?? ''), alice),
      204,
    ],
    [
      'moving a song',
      (id: string) =>
        call(ctx, 'put', positionPath(id, tracks[0]?.id ?? ''), alice, {
          position: 2,
        }),
      200,
    ],
  ] as const)(
    '%s waits while the same playlist is being changed, then goes through',
    async (_name, action, status) => {
      const id = await playlistWithSongs();
      const outcome = await whileLocked({ kind: 'playlist', id }, () =>
        action(id),
      );
      expect(outcome.finishedWhileLocked).toBe(false);
      expect(outcome.status).toBe(status);
      await expectDense(id);
    },
  );

  it('a change to a different playlist does not wait', async () => {
    const locked = await playlistWithSongs();
    const other = await seedPlaylist(aliceId, 'Other');
    const outcome = await whileLocked({ kind: 'playlist', id: locked }, () =>
      call(ctx, 'post', tracksPath(other), alice, { trackId: tracks[4]?.id }),
    );
    expect(outcome.finishedWhileLocked).toBe(true);
    expect(outcome.status).toBe(201);
  });

  it('reading a playlist does not wait either', async () => {
    const id = await playlistWithSongs();
    const outcome = await whileLocked({ kind: 'playlist', id }, () =>
      call(ctx, 'get', playlistPath(id), alice),
    );
    expect(outcome.finishedWhileLocked).toBe(true);
    expect(outcome.status).toBe(200);
  });

  it('creating a playlist waits for another create by the same person, so the cap cannot be beaten', async () => {
    const outcome = await whileLocked({ kind: 'user', id: aliceId }, () =>
      call(ctx, 'post', listPath, alice, { name: 'Waits' }),
    );
    expect(outcome.finishedWhileLocked).toBe(false);
    expect(outcome.status).toBe(201);
  });

  it('a different person creating does not wait', async () => {
    const outcome = await whileLocked({ kind: 'user', id: aliceId }, () =>
      call(ctx, 'post', listPath, bob, { name: 'Bob does not wait' }),
    );
    expect(outcome.finishedWhileLocked).toBe(true);
  });

  it('logging in is not held up while that lock is held (creating a playlist never blocks the login)', async () => {
    const outcome = await whileLocked({ kind: 'user', id: aliceId }, () =>
      call(ctx, 'post', '/v1/auth/login', undefined, {
        email: 'alice@example.com',
        password: 'correct-horse-battery-staple',
      }),
    );
    expect(outcome.finishedWhileLocked).toBe(true);
    expect(outcome.status).toBe(200);
  });
});

// ---------------------------------------------------------------------------------------------
describe('the cap on playlists', () => {
  async function fill(ownerId: string, count: number): Promise<void> {
    await ctx.prisma.playlist.createMany({
      data: Array.from({ length: count }, (_u, n) => ({
        ownerId,
        name: `P${n}`,
      })),
    });
  }

  it(`allows ${maxPlaylistsPerUser} playlists and answers 409 LIMIT_REACHED for one more`, async () => {
    await fill(aliceId, maxPlaylistsPerUser - 1);
    expect(
      (await call(ctx, 'post', listPath, alice, { name: 'The last one' }))
        .status,
    ).toBe(201);
    const res = await call(ctx, 'post', listPath, alice, {
      name: 'One too many',
    });
    expect(res.status).toBe(409);
    expect(errorOf(res).code).toBe('LIMIT_REACHED');
    expect(
      await ctx.prisma.playlist.count({ where: { ownerId: aliceId } }),
    ).toBe(maxPlaylistsPerUser);
  });

  it('counts each person separately', async () => {
    await fill(aliceId, maxPlaylistsPerUser);
    expect(
      (await call(ctx, 'post', listPath, bob, { name: 'Bob is fine' })).status,
    ).toBe(201);
  });

  it('frees a slot when a playlist is deleted', async () => {
    await fill(aliceId, maxPlaylistsPerUser);
    const [one] = await ctx.prisma.playlist.findMany({
      where: { ownerId: aliceId },
      take: 1,
    });
    await call(ctx, 'delete', playlistPath(one?.id ?? ''), alice);
    expect(
      (await call(ctx, 'post', listPath, alice, { name: 'Room again' })).status,
    ).toBe(201);
  });

  it('cannot be beaten by ten requests for the last slot arriving together', async () => {
    await fill(aliceId, maxPlaylistsPerUser - 1);
    const results = await Promise.all(
      Array.from({ length: 10 }, (_u, n) =>
        call(ctx, 'post', listPath, alice, { name: `Race ${n}` }),
      ),
    );
    const statuses = results.map((res) => res.status).sort((a, b) => a - b);
    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    expect(statuses.filter((status) => status === 409)).toHaveLength(9);
    expect(
      await ctx.prisma.playlist.count({ where: { ownerId: aliceId } }),
    ).toBe(maxPlaylistsPerUser);
  });
});

// ---------------------------------------------------------------------------------------------
describe('reading one playlist', () => {
  it('shows the summary and its songs in order, with isAvailable, and only public fields', async () => {
    const songs = tracks.slice(0, 3);
    await ctx.prisma.track.update({
      where: { id: songs[1]?.id ?? '' },
      data: { isStreamable: false },
    });
    const id = await seedPlaylist(aliceId, 'Mix', songs);
    const res = await call(ctx, 'get', playlistPath(id), alice);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const body = playlistDetailResponseSchema.parse(res.body);
    expect(body.data.playlist).toMatchObject({
      id,
      name: 'Mix',
      trackCount: 3,
    });
    expect(
      body.data.tracks.map((track) => [track.id, track.isAvailable]),
    ).toEqual([
      [songs[0]?.id, true],
      [songs[1]?.id, false],
      [songs[2]?.id, true],
    ]);
    expect(body.data.nextCursor).toBeNull();
    expect(body.meta.requestId).toBe(res.headers['x-request-id']);
    for (const track of body.data.tracks) {
      expect(Object.keys(track).sort()).toEqual(libraryTrackFields);
    }
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('providerTrackId');
    expect(text).not.toContain('isStreamable');
    expect(text).not.toContain('audius');
  });

  it('is empty, but fine, for a new playlist', async () => {
    const id = await seedPlaylist(aliceId, 'Empty');
    const body = playlistDetailResponseSchema.parse(
      (await call(ctx, 'get', playlistPath(id), alice)).body,
    );
    expect(body.data.tracks).toEqual([]);
    expect(body.data.nextCursor).toBeNull();
  });

  it.each(['not-a-uuid', 'YmJWK', '123'])(
    'answers 400 for the id %s',
    async (id) => {
      const res = await call(ctx, 'get', playlistPath(id), alice);
      expect(res.status).toBe(400);
      expect(errorOf(res).details?.map((detail) => detail.field)).toContain(
        'playlistId',
      );
    },
  );

  it('answers 404 for a playlist that does not exist', async () => {
    expect(
      (await call(ctx, 'get', playlistPath(missingUuid), alice)).status,
    ).toBe(404);
  });

  describe('paging', () => {
    async function bigPlaylist(
      count: number,
    ): Promise<{ id: string; songs: Track[] }> {
      const songs = await makeTracks(ctx.prisma, count);
      return { id: await seedPlaylist(aliceId, 'Big', songs), songs };
    }
    async function readAll(id: string): Promise<string[][]> {
      const pages: string[][] = [];
      let cursor: string | null = null;
      do {
        const path: string =
          cursor === null
            ? playlistPath(id)
            : `${playlistPath(id)}?cursor=${encodeURIComponent(cursor)}`;
        const body = playlistDetailResponseSchema.parse(
          (await call(ctx, 'get', path, alice)).body,
        );
        pages.push(body.data.tracks.map((track) => track.id));
        cursor = body.data.nextCursor;
      } while (cursor !== null);
      return pages;
    }

    it('gives 50, 50 and the rest, in playlist order, with nothing missing or repeated', async () => {
      const { id, songs } = await bigPlaylist(120);
      const pages = await readAll(id);
      expect(pages.map((page) => page.length)).toEqual([50, 50, 20]);
      expect(pages.flat()).toEqual(ids(songs));
    });

    it('exactly one page is one page', async () => {
      const { id } = await bigPlaylist(libraryPageSize);
      const body = playlistDetailResponseSchema.parse(
        (await call(ctx, 'get', playlistPath(id), alice)).body,
      );
      expect(body.data.tracks).toHaveLength(libraryPageSize);
      expect(body.data.nextCursor).toBeNull();
    });

    it.each(['garbage', 'a'.repeat(201)])(
      'answers 400 for the cursor %j',
      async (cursor) => {
        const id = await seedPlaylist(aliceId, 'Mix');
        const res = await call(
          ctx,
          'get',
          `${playlistPath(id)}?cursor=${cursor}`,
          alice,
        );
        expect(res.status).toBe(400);
        expect(errorOf(res).details?.map((detail) => detail.field)).toContain(
          'cursor',
        );
      },
    );

    it('ignores a page size in the address', async () => {
      const { id } = await bigPlaylist(libraryPageSize + 10);
      const body = playlistDetailResponseSchema.parse(
        (await call(ctx, 'get', `${playlistPath(id)}?limit=1000`, alice)).body,
      );
      expect(body.data.tracks).toHaveLength(libraryPageSize);
    });
  });
});

// ---------------------------------------------------------------------------------------------
describe('renaming and deleting', () => {
  it('renames, cleans the name, touches the time, and changes nothing else', async () => {
    const id = await seedPlaylist(aliceId, 'Old', tracks.slice(0, 2));
    const before = await ctx.prisma.playlist.findUniqueOrThrow({
      where: { id },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const res = await call(ctx, 'patch', playlistPath(id), alice, {
      name: '  New   name ',
    });
    expect(res.status).toBe(200);
    expect(summaryOf(res)).toMatchObject({
      id,
      name: 'New name',
      trackCount: 2,
    });
    const after = await ctx.prisma.playlist.findUniqueOrThrow({
      where: { id },
    });
    expect(after.ownerId).toBe(before.ownerId);
    expect(after.updatedAt.getTime()).toBeGreaterThan(
      before.updatedAt.getTime(),
    );
  });

  it('ignores an owner or id in the body', async () => {
    const id = await seedPlaylist(aliceId, 'Mine');
    await call(ctx, 'patch', playlistPath(id), alice, {
      name: 'Still mine',
      ownerId: await userIdOf('bob@example.com'),
      id: missingUuid,
    });
    const row = await ctx.prisma.playlist.findUniqueOrThrow({ where: { id } });
    expect([row.ownerId, row.name]).toEqual([aliceId, 'Still mine']);
  });

  it('answers 400 for a bad name and leaves the old one', async () => {
    const id = await seedPlaylist(aliceId, 'Keep me');
    for (const name of ['', 'x'.repeat(101), 'a\u0000b']) {
      expect(
        (await call(ctx, 'patch', playlistPath(id), alice, { name })).status,
      ).toBe(400);
    }
    expect(
      (await ctx.prisma.playlist.findUniqueOrThrow({ where: { id } })).name,
    ).toBe('Keep me');
  });

  it('deletes the playlist and its entries but not the songs, and answers 204', async () => {
    const id = await seedPlaylist(aliceId, 'Gone', tracks.slice(0, 3));
    const res = await call(ctx, 'delete', playlistPath(id), alice);
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect(await ctx.prisma.playlist.count()).toBe(0);
    expect(await ctx.prisma.playlistTrack.count()).toBe(0);
    expect(await ctx.prisma.track.count()).toBe(6);
  });

  it('answers 404 when deleting a playlist that is already gone', async () => {
    const id = await seedPlaylist(aliceId, 'Once');
    await call(ctx, 'delete', playlistPath(id), alice);
    expect((await call(ctx, 'delete', playlistPath(id), alice)).status).toBe(
      404,
    );
  });
});

// ---------------------------------------------------------------------------------------------
describe('adding songs', () => {
  it('adds a song at the end and answers 201 with added: true and the new totals', async () => {
    const id = await seedPlaylist(aliceId, 'Mix', tracks.slice(0, 2));
    const res = await call(ctx, 'post', tracksPath(id), alice, {
      trackId: tracks[2]?.id,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const body = addPlaylistTrackResponseSchema.parse(res.body);
    expect(body.data.added).toBe(true);
    expect(body.data.playlist.trackCount).toBe(3);
    expect(await orderOf(id)).toEqual(ids(tracks.slice(0, 3)));
    await expectDense(id);
  });

  it('answers 200 with added: false when the song is already there, and changes nothing', async () => {
    const id = await seedPlaylist(aliceId, 'Mix', tracks.slice(0, 2));
    const before = await ctx.prisma.playlist.findUniqueOrThrow({
      where: { id },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const res = await call(ctx, 'post', tracksPath(id), alice, {
      trackId: tracks[0]?.id,
    });
    expect(res.status).toBe(200);
    expect(addPlaylistTrackResponseSchema.parse(res.body).data.added).toBe(
      false,
    );
    expect(await orderOf(id)).toEqual(ids(tracks.slice(0, 2)));
    const after = await ctx.prisma.playlist.findUniqueOrThrow({
      where: { id },
    });
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
  });

  it('can add a song that was taken down (it is then shown as unavailable)', async () => {
    const [gone] = await makeTracks(ctx.prisma, 1, { isStreamable: false });
    const id = await seedPlaylist(aliceId, 'Mix');
    expect(
      (await call(ctx, 'post', tracksPath(id), alice, { trackId: gone?.id }))
        .status,
    ).toBe(201);
    const body = playlistDetailResponseSchema.parse(
      (await call(ctx, 'get', playlistPath(id), alice)).body,
    );
    expect(body.data.tracks.map((track) => track.isAvailable)).toEqual([false]);
  });

  it('answers 404 for a song we do not have', async () => {
    const id = await seedPlaylist(aliceId, 'Mix');
    const res = await call(ctx, 'post', tracksPath(id), alice, {
      trackId: missingUuid,
    });
    expect(res.status).toBe(404);
    expect(await ctx.prisma.playlistTrack.count()).toBe(0);
  });

  it.each([
    ['nothing', {}],
    ['an id that is not a UUID', { trackId: 'YmJWK' }],
    ['a number', { trackId: 7 }],
    ['a list', { trackId: [missingUuid] }],
  ])('answers 400 for %s', async (_label, body) => {
    const id = await seedPlaylist(aliceId, 'Mix');
    const res = await call(ctx, 'post', tracksPath(id), alice, body);
    expect(res.status).toBe(400);
    expect(errorOf(res).details?.map((detail) => detail.field)).toContain(
      'trackId',
    );
  });

  it('ignores a position or playlist the body tries to set', async () => {
    const id = await seedPlaylist(aliceId, 'Mix', tracks.slice(0, 2));
    await call(ctx, 'post', tracksPath(id), alice, {
      trackId: tracks[2]?.id,
      position: 0,
      playlistId: missingUuid,
    });
    expect(await orderOf(id)).toEqual(ids(tracks.slice(0, 3)));
  });

  it('touches the playlist’s time, so it moves to the top of the list', async () => {
    const old = await seedPlaylist(aliceId, 'Old');
    await new Promise((resolve) => setTimeout(resolve, 10));
    await seedPlaylist(aliceId, 'Newer');
    await new Promise((resolve) => setTimeout(resolve, 10));
    await call(ctx, 'post', tracksPath(old), alice, { trackId: tracks[0]?.id });
    const list = playlistsResponseSchema.parse(
      (await call(ctx, 'get', listPath, alice)).body,
    ).data.playlists;
    expect(list[0]?.id).toBe(old);
  });

  describe('when many arrive together', () => {
    it('twenty different songs added at once get the places 0 to 19, each exactly once', async () => {
      const songs = await makeTracks(ctx.prisma, 20);
      const id = await seedPlaylist(aliceId, 'Race');
      const results = await Promise.all(
        songs.map((song) =>
          call(ctx, 'post', tracksPath(id), alice, { trackId: song.id }),
        ),
      );
      expect(results.map((res) => res.status)).toEqual(
        Array<number>(20).fill(201),
      );
      await expectDense(id);
      expect(new Set(await orderOf(id))).toEqual(new Set(ids(songs)));
    });

    it('the same song added ten times at once is added once (one 201, nine 200)', async () => {
      const id = await seedPlaylist(aliceId, 'Race');
      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          call(ctx, 'post', tracksPath(id), alice, { trackId: tracks[0]?.id }),
        ),
      );
      const statuses = results.map((res) => res.status).sort((a, b) => a - b);
      expect(statuses.filter((status) => status === 201)).toHaveLength(1);
      expect(statuses.filter((status) => status === 200)).toHaveLength(9);
      expect(await ctx.prisma.playlistTrack.count()).toBe(1);
    });

    it('adds to two playlists at the same time without either waiting for or disturbing the other', async () => {
      const first = await seedPlaylist(aliceId, 'One');
      const second = await seedPlaylist(aliceId, 'Two');
      await Promise.all(
        tracks.flatMap((song) => [
          call(ctx, 'post', tracksPath(first), alice, { trackId: song.id }),
          call(ctx, 'post', tracksPath(second), alice, { trackId: song.id }),
        ]),
      );
      await expectDense(first);
      await expectDense(second);
      expect((await orderOf(first)).length).toBe(6);
      expect((await orderOf(second)).length).toBe(6);
    });
  });
});

// ---------------------------------------------------------------------------------------------
describe('the cap on songs in a playlist', () => {
  async function fullPlaylist(
    count: number,
  ): Promise<{ id: string; songs: Track[] }> {
    const songs = await makeTracks(ctx.prisma, count);
    return { id: await seedPlaylist(aliceId, 'Full', songs), songs };
  }

  it(`allows ${maxTracksPerPlaylist} songs and answers 409 LIMIT_REACHED for one more`, async () => {
    const { id } = await fullPlaylist(maxTracksPerPlaylist - 1);
    expect(
      (
        await call(ctx, 'post', tracksPath(id), alice, {
          trackId: tracks[0]?.id,
        })
      ).status,
    ).toBe(201);
    const res = await call(ctx, 'post', tracksPath(id), alice, {
      trackId: tracks[1]?.id,
    });
    expect(res.status).toBe(409);
    expect(errorOf(res).code).toBe('LIMIT_REACHED');
    expect(
      await ctx.prisma.playlistTrack.count({ where: { playlistId: id } }),
    ).toBe(maxTracksPerPlaylist);
  }, 60_000);

  it('still says 200 "already there" for a song that is in a full playlist', async () => {
    const { id, songs } = await fullPlaylist(maxTracksPerPlaylist);
    const res = await call(ctx, 'post', tracksPath(id), alice, {
      trackId: songs[10]?.id,
    });
    expect(res.status).toBe(200);
    expect(addPlaylistTrackResponseSchema.parse(res.body).data.added).toBe(
      false,
    );
  }, 60_000);

  it('cannot be beaten by ten different songs racing for the last place', async () => {
    const { id } = await fullPlaylist(maxTracksPerPlaylist - 1);
    const spare = await makeTracks(ctx.prisma, 10);
    const results = await Promise.all(
      spare.map((song) =>
        call(ctx, 'post', tracksPath(id), alice, { trackId: song.id }),
      ),
    );
    const statuses = results.map((res) => res.status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    expect(statuses.filter((status) => status === 409)).toHaveLength(9);
    expect(
      await ctx.prisma.playlistTrack.count({ where: { playlistId: id } }),
    ).toBe(maxTracksPerPlaylist);
    await expectDense(id);
  }, 60_000);

  it('frees a place when a song is removed', async () => {
    const { id, songs } = await fullPlaylist(maxTracksPerPlaylist);
    await call(ctx, 'delete', trackPath(id, songs[0]?.id ?? ''), alice);
    expect(
      (
        await call(ctx, 'post', tracksPath(id), alice, {
          trackId: tracks[0]?.id,
        })
      ).status,
    ).toBe(201);
  }, 60_000);
});

// ---------------------------------------------------------------------------------------------
describe('removing songs', () => {
  it('removes the song, answers 204, and closes the gap so places stay 0, 1, 2, ...', async () => {
    const id = await seedPlaylist(aliceId, 'Mix', tracks.slice(0, 5));
    const res = await call(
      ctx,
      'delete',
      trackPath(id, tracks[1]?.id ?? ''),
      alice,
    );
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect(await orderOf(id)).toEqual(
      ids([tracks[0], tracks[2], tracks[3], tracks[4]] as Track[]),
    );
    await expectDense(id);
  });

  it.each([0, 4])(
    'works for the song at place %d (first and last)',
    async (index) => {
      const id = await seedPlaylist(aliceId, 'Mix', tracks.slice(0, 5));
      await call(ctx, 'delete', trackPath(id, tracks[index]?.id ?? ''), alice);
      await expectDense(id);
      expect(await ctx.prisma.playlistTrack.count()).toBe(4);
    },
  );

  it('answers 204 again for a song that is not in the playlist, and changes nothing (not even the time)', async () => {
    const id = await seedPlaylist(aliceId, 'Mix', tracks.slice(0, 2));
    const before = await ctx.prisma.playlist.findUniqueOrThrow({
      where: { id },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(
      (await call(ctx, 'delete', trackPath(id, tracks[5]?.id ?? ''), alice))
        .status,
    ).toBe(204);
    expect(
      (await call(ctx, 'delete', trackPath(id, missingUuid), alice)).status,
    ).toBe(204);
    expect(await orderOf(id)).toEqual(ids(tracks.slice(0, 2)));
    expect(
      (
        await ctx.prisma.playlist.findUniqueOrThrow({ where: { id } })
      ).updatedAt.getTime(),
    ).toBe(before.updatedAt.getTime());
  });

  it('leaves the song itself, and other playlists’ copies of it, alone', async () => {
    const mine = await seedPlaylist(aliceId, 'Mine', tracks.slice(0, 2));
    const other = await seedPlaylist(aliceId, 'Other', tracks.slice(0, 2));
    await call(ctx, 'delete', trackPath(mine, tracks[0]?.id ?? ''), alice);
    expect(await orderOf(other)).toEqual(ids(tracks.slice(0, 2)));
    expect(await ctx.prisma.track.count()).toBe(6);
  });

  it('answers 400 for malformed ids', async () => {
    const id = await seedPlaylist(aliceId, 'Mix');
    expect(
      (await call(ctx, 'delete', trackPath(id, 'YmJWK'), alice)).status,
    ).toBe(400);
    expect(
      (await call(ctx, 'delete', trackPath('nope', tracks[0]?.id ?? ''), alice))
        .status,
    ).toBe(400);
  });

  it('keeps places dense when ten removals arrive together', async () => {
    const songs = await makeTracks(ctx.prisma, 20);
    const id = await seedPlaylist(aliceId, 'Race', songs);
    const doomed = songs.filter((_s, index) => index % 2 === 0);
    const results = await Promise.all(
      doomed.map((song) => call(ctx, 'delete', trackPath(id, song.id), alice)),
    );
    expect(results.map((res) => res.status)).toEqual(
      Array<number>(10).fill(204),
    );
    await expectDense(id);
    expect(new Set(await orderOf(id))).toEqual(
      new Set(ids(songs.filter((_s, index) => index % 2 === 1))),
    );
  });

  it('keeps places dense when adds and removals arrive together', async () => {
    const existing = await makeTracks(ctx.prisma, 10);
    const incoming = await makeTracks(ctx.prisma, 10);
    const id = await seedPlaylist(aliceId, 'Race', existing);
    await Promise.all([
      ...existing
        .slice(0, 5)
        .map((song) => call(ctx, 'delete', trackPath(id, song.id), alice)),
      ...incoming.map((song) =>
        call(ctx, 'post', tracksPath(id), alice, { trackId: song.id }),
      ),
    ]);
    await expectDense(id);
    expect(
      await ctx.prisma.playlistTrack.count({ where: { playlistId: id } }),
    ).toBe(15);
  });

  it('a song added while the playlist is deleted ends cleanly (no half-playlist is left)', async () => {
    const id = await seedPlaylist(aliceId, 'Doomed', tracks.slice(0, 2));
    const results = await Promise.all([
      call(ctx, 'delete', playlistPath(id), alice),
      ...tracks
        .slice(2)
        .map((song) =>
          call(ctx, 'post', tracksPath(id), alice, { trackId: song.id }),
        ),
    ]);
    for (const res of results) {
      expect([200, 201, 204, 404]).toContain(res.status);
    }
    expect(await ctx.prisma.playlist.count()).toBe(0);
    expect(await ctx.prisma.playlistTrack.count()).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------
describe('moving songs', () => {
  const move = (
    id: string,
    song: Track | undefined,
    position: number,
    who: CookieJar = alice,
  ) => call(ctx, 'put', positionPath(id, song?.id ?? ''), who, { position });

  async function five(): Promise<{ id: string; songs: Track[] }> {
    const songs = tracks.slice(0, 5);
    return { id: await seedPlaylist(aliceId, 'Mix', songs), songs };
  }

  it('moves a song to the top', async () => {
    const { id, songs } = await five();
    const res = await move(id, songs[3], 0);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(summaryOf(res).id).toBe(id);
    expect(await orderOf(id)).toEqual(
      ids([songs[3], songs[0], songs[1], songs[2], songs[4]] as Track[]),
    );
    await expectDense(id);
  });

  it('moves a song up one place', async () => {
    const { id, songs } = await five();
    await move(id, songs[2], 1);
    expect(await orderOf(id)).toEqual(
      ids([songs[0], songs[2], songs[1], songs[3], songs[4]] as Track[]),
    );
  });

  it('moves a song down one place', async () => {
    const { id, songs } = await five();
    await move(id, songs[1], 2);
    expect(await orderOf(id)).toEqual(
      ids([songs[0], songs[2], songs[1], songs[3], songs[4]] as Track[]),
    );
  });

  it('moves a song to the very end', async () => {
    const { id, songs } = await five();
    await move(id, songs[0], 4);
    expect(await orderOf(id)).toEqual(
      ids([songs[1], songs[2], songs[3], songs[4], songs[0]] as Track[]),
    );
    await expectDense(id);
  });

  it('treats a place past the end as "the end"', async () => {
    const { id, songs } = await five();
    expect((await move(id, songs[0], 500)).status).toBe(200);
    expect((await orderOf(id)).at(-1)).toBe(songs[0]?.id);
    await expectDense(id);
  });

  it('moving to where it already is changes nothing, not even the time', async () => {
    const { id, songs } = await five();
    const before = await ctx.prisma.playlist.findUniqueOrThrow({
      where: { id },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect((await move(id, songs[2], 2)).status).toBe(200);
    expect(await orderOf(id)).toEqual(ids(songs));
    expect(
      (
        await ctx.prisma.playlist.findUniqueOrThrow({ where: { id } })
      ).updatedAt.getTime(),
    ).toBe(before.updatedAt.getTime());
  });

  it('touches the time when something moved', async () => {
    const { id, songs } = await five();
    const before = await ctx.prisma.playlist.findUniqueOrThrow({
      where: { id },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    await move(id, songs[0], 3);
    expect(
      (
        await ctx.prisma.playlist.findUniqueOrThrow({ where: { id } })
      ).updatedAt.getTime(),
    ).toBeGreaterThan(before.updatedAt.getTime());
  });

  it('works on a playlist of one song', async () => {
    const id = await seedPlaylist(aliceId, 'One', tracks.slice(0, 1));
    expect((await move(id, tracks[0], 0)).status).toBe(200);
    expect((await move(id, tracks[0], 9)).status).toBe(200);
    await expectDense(id);
  });

  it('answers 404 for a song that exists but is not in this playlist, and changes nothing', async () => {
    const { id } = await five();
    const before = await everything();
    const res = await move(id, tracks[5], 0);
    expect(res.status).toBe(404);
    expect(await everything()).toBe(before);
  });

  it.each([-1, 1.5, 1000, '2', null])(
    'answers 400 for the place %j',
    async (position) => {
      const { id, songs } = await five();
      const res = await call(
        ctx,
        'put',
        positionPath(id, songs[0]?.id ?? ''),
        alice,
        { position },
      );
      expect(res.status).toBe(400);
      expect(errorOf(res).details?.map((detail) => detail.field)).toContain(
        'position',
      );
      expect(await orderOf(id)).toEqual(ids(songs));
    },
  );

  it('shows the new order when the playlist is read', async () => {
    const { id, songs } = await five();
    await move(id, songs[4], 0);
    const body = playlistDetailResponseSchema.parse(
      (await call(ctx, 'get', playlistPath(id), alice)).body,
    );
    expect(body.data.tracks.map((track) => track.id)).toEqual(
      [songs[4], songs[0], songs[1], songs[2], songs[3]].map((s) => s?.id),
    );
  });

  it('keeps the same songs and dense places when many moves arrive together', async () => {
    const songs = await makeTracks(ctx.prisma, 12);
    const id = await seedPlaylist(aliceId, 'Race', songs);
    const results = await Promise.all(
      songs.map((song, index) => move(id, song, (index * 5 + 3) % 12)),
    );
    expect(results.map((res) => res.status)).toEqual(
      Array<number>(12).fill(200),
    );
    await expectDense(id);
    expect(new Set(await orderOf(id))).toEqual(new Set(ids(songs)));
  });

  it('keeps places dense when moves, adds and removals all arrive together', async () => {
    const existing = await makeTracks(ctx.prisma, 10);
    const incoming = await makeTracks(ctx.prisma, 5);
    const id = await seedPlaylist(aliceId, 'Race', existing);
    await Promise.all([
      ...existing.slice(0, 4).map((song, index) => move(id, song, 9 - index)),
      ...existing
        .slice(6)
        .map((song) => call(ctx, 'delete', trackPath(id, song.id), alice)),
      ...incoming.map((song) =>
        call(ctx, 'post', tracksPath(id), alice, { trackId: song.id }),
      ),
    ]);
    await expectDense(id);
    expect(
      await ctx.prisma.playlistTrack.count({ where: { playlistId: id } }),
    ).toBe(11);
  });

  it('cannot move a song in someone else’s playlist', async () => {
    const { id, songs } = await five();
    const before = await orderOf(id);
    expect((await move(id, songs[0], 4, bob)).status).toBe(404);
    expect(await orderOf(id)).toEqual(before);
  });
});

// ---------------------------------------------------------------------------------------------
describe('rate limits on changes', () => {
  const limit = rateLimits.playlistsWrite.limit;
  const changes: [
    string,
    (
      id: string,
      trackId: string,
    ) => ['post' | 'patch' | 'put' | 'delete', string, object | undefined],
  ][] = [
    ['create', () => ['post', listPath, { name: 'x' }]],
    ['rename', (id) => ['patch', playlistPath(id), { name: 'x' }]],
    ['delete', (id) => ['delete', playlistPath(id), undefined]],
    ['add a song', (id) => ['post', tracksPath(id), { trackId: missingUuid }]],
    ['remove a song', (id, t) => ['delete', trackPath(id, t), undefined]],
    ['move a song', (id, t) => ['put', positionPath(id, t), { position: 0 }]],
  ];

  it.each(changes)(
    `allows ${limit} "%s" requests a minute from one address, then answers 429`,
    async (_name, build) => {
      const limited = await createTestApp({ RATE_LIMIT_ENABLED: 'true' });
      try {
        await resetAuthTables(limited.prisma);
        const who = await signUp(limited, 'limited@example.com');
        const statuses: number[] = [];
        for (let n = 0; n <= limit; n++) {
          const [method, path, body] = build(missingUuid, missingUuid);
          statuses.push((await call(limited, method, path, who, body)).status);
        }
        expect(statuses.slice(0, limit).every((status) => status !== 429)).toBe(
          true,
        );
        expect(statuses.at(-1)).toBe(429);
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
