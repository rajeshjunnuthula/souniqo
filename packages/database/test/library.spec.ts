import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPrismaClient, MusicProvider } from '../src/index.js';
import {
  getTestDatabaseUrl,
  testDatabaseName,
} from '../src/testing/testDatabase.js';

const connectionString = getTestDatabaseUrl();
const prisma = createPrismaClient(connectionString);
const pool = new pg.Pool({ connectionString });

/** Postgres error codes the rules raise. */
const uniqueViolation = '23505';
const foreignKeyViolation = '23503';
const checkViolation = '23514';

beforeAll(() => {
  // These tests delete rows, so they must never run on the development database.
  expect(new URL(connectionString).pathname).toBe(`/${testDatabaseName}`);
});

beforeEach(async () => {
  // Deleting users removes their playlists, entries, likes and plays (that is itself tested below).
  await prisma.user.deleteMany();
  await prisma.track.deleteMany();
});

afterAll(async () => {
  await prisma.$disconnect();
  await pool.end();
});

async function makeUser(email = 'owner@example.com'): Promise<string> {
  const user = await prisma.user.create({
    data: {
      emailNormalized: email,
      passwordHash: 'argon2id-hash-placeholder',
      displayName: 'Test User',
    },
  });
  return user.id;
}

async function makeTracks(count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let index = 0; index < count; index++) {
    const track = await prisma.track.create({
      data: {
        provider: MusicProvider.audius,
        providerTrackId: `t${index}`,
        title: `Song ${index}`,
        artistName: 'An Artist',
        durationMs: 180_000,
        isStreamable: true,
        metadataUpdatedAt: new Date(),
      },
    });
    ids.push(track.id);
  }
  return ids;
}

/** One song's id. */
async function makeTrack(): Promise<string> {
  const [id] = await makeTracks(1);
  if (id === undefined) {
    throw new Error('no track was created');
  }
  return id;
}

async function makePlaylist(ownerId: string, name = 'Mix'): Promise<string> {
  const playlist = await prisma.playlist.create({ data: { ownerId, name } });
  return playlist.id;
}

/** Runs SQL and returns the Postgres error code it fails with, or undefined if it succeeds. */
async function failureCode(
  sql: string,
  values: unknown[] = [],
): Promise<string | undefined> {
  try {
    await pool.query(sql, values);
    return undefined;
  } catch (error) {
    return error instanceof Error && 'code' in error
      ? String(error.code)
      : 'unknown';
  }
}

/** Runs several statements in one transaction; resolves to the error code of the first failure, or undefined. */
async function transactionFailure(
  statements: [string, unknown[]][],
): Promise<string | undefined> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const [sql, values] of statements) {
      await client.query(sql, values);
    }
    await client.query('COMMIT');
    return undefined;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    return error instanceof Error && 'code' in error
      ? String(error.code)
      : 'unknown';
  } finally {
    client.release();
  }
}

const insertEntry =
  'INSERT INTO "playlistTracks" ("playlistId", "trackId", "position") VALUES ($1, $2, $3)';

async function positionsOf(playlistId: string): Promise<number[]> {
  const { rows } = await pool.query<{ position: number }>(
    'SELECT "position" FROM "playlistTracks" WHERE "playlistId" = $1 ORDER BY "position"',
    [playlistId],
  );
  return rows.map((row) => row.position);
}

describe('playlists', () => {
  it('belongs to one owner and gets a time-ordered id and timestamps', async () => {
    const ownerId = await makeUser();
    const playlist = await prisma.playlist.create({
      data: { ownerId, name: 'Late night drive' },
    });
    expect(playlist.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-/);
    expect(playlist.ownerId).toBe(ownerId);
    expect(playlist.createdAt).toBeInstanceOf(Date);
    expect(playlist.updatedAt).toBeInstanceOf(Date);
  });

  it('accepts a name of 1 and of 100 characters', async () => {
    const ownerId = await makeUser();
    await prisma.playlist.create({ data: { ownerId, name: 'a' } });
    await prisma.playlist.create({ data: { ownerId, name: 'b'.repeat(100) } });
    expect(await prisma.playlist.count()).toBe(2);
  });

  it('counts characters, not bytes: 100 emoji fit, 101 do not', async () => {
    const ownerId = await makeUser();
    await prisma.playlist.create({ data: { ownerId, name: '🎵'.repeat(100) } });
    await expect(
      prisma.playlist.create({ data: { ownerId, name: '🎵'.repeat(101) } }),
    ).rejects.toThrow();
  });

  it.each([
    ['empty', ''],
    ['101 characters', 'x'.repeat(101)],
    ['spaces at the start', ' Mix'],
    ['spaces at the end', 'Mix '],
    ['only spaces', '   '],
  ])('refuses a name that is %s', async (_label, name) => {
    const ownerId = await makeUser();
    await expect(
      prisma.playlist.create({ data: { ownerId, name } }),
    ).rejects.toThrow();
    expect(await prisma.playlist.count()).toBe(0);
  });

  it('refuses a playlist for an owner that does not exist', async () => {
    expect(
      await failureCode(
        'INSERT INTO "playlists" ("id", "ownerId", "name", "updatedAt") VALUES (gen_random_uuid(), gen_random_uuid(), \'x\', now())',
      ),
    ).toBe(foreignKeyViolation);
  });

  it('lets two people have a playlist with the same name', async () => {
    const first = await makeUser('one@example.com');
    const second = await makeUser('two@example.com');
    await prisma.playlist.create({ data: { ownerId: first, name: 'Mix' } });
    await prisma.playlist.create({ data: { ownerId: second, name: 'Mix' } });
    expect(await prisma.playlist.count()).toBe(2);
  });
});

describe('playlistTracks: one song once, positions in order', () => {
  it('refuses the same song twice in one playlist', async () => {
    const ownerId = await makeUser();
    const track = await makeTrack();
    const playlistId = await makePlaylist(ownerId);
    await pool.query(insertEntry, [playlistId, track, 0]);
    expect(await failureCode(insertEntry, [playlistId, track, 1])).toBe(
      uniqueViolation,
    );
  });

  it('allows the same song in different playlists', async () => {
    const ownerId = await makeUser();
    const track = await makeTrack();
    await pool.query(insertEntry, [await makePlaylist(ownerId, 'A'), track, 0]);
    await pool.query(insertEntry, [await makePlaylist(ownerId, 'B'), track, 0]);
    expect(await prisma.playlistTrack.count()).toBe(2);
  });

  it('refuses a negative position', async () => {
    const ownerId = await makeUser();
    const track = await makeTrack();
    const playlistId = await makePlaylist(ownerId);
    expect(await failureCode(insertEntry, [playlistId, track, -1])).toBe(
      checkViolation,
    );
  });

  it('refuses two songs at the same position, when the transaction ends', async () => {
    const ownerId = await makeUser();
    const [first, second] = await makeTracks(2);
    const playlistId = await makePlaylist(ownerId);
    const code = await transactionFailure([
      [insertEntry, [playlistId, first, 0]],
      [insertEntry, [playlistId, second, 0]],
    ]);
    expect(code).toBe(uniqueViolation);
    expect(await positionsOf(playlistId)).toEqual([]);
  });

  it('lets one statement shift every position up by one (the overlap is only temporary)', async () => {
    const ownerId = await makeUser();
    const ids = await makeTracks(4);
    const playlistId = await makePlaylist(ownerId);
    for (const [index, trackId] of ids.entries()) {
      await pool.query(insertEntry, [playlistId, trackId, index]);
    }
    await pool.query(
      'UPDATE "playlistTracks" SET "position" = "position" + 1 WHERE "playlistId" = $1',
      [playlistId],
    );
    expect(await positionsOf(playlistId)).toEqual([1, 2, 3, 4]);
  });

  it('lets one statement swap two songs', async () => {
    const ownerId = await makeUser();
    const [first, second] = await makeTracks(2);
    const playlistId = await makePlaylist(ownerId);
    await pool.query(insertEntry, [playlistId, first, 0]);
    await pool.query(insertEntry, [playlistId, second, 1]);
    await pool.query(
      `UPDATE "playlistTracks" SET "position" = 1 - "position" WHERE "playlistId" = $1`,
      [playlistId],
    );
    const { rows } = await pool.query<{ trackId: string }>(
      'SELECT "trackId" FROM "playlistTracks" WHERE "playlistId" = $1 ORDER BY "position"',
      [playlistId],
    );
    expect(rows.map((row) => row.trackId)).toEqual([second, first]);
  });

  it('still refuses an overlap that is left at the end of a move', async () => {
    const ownerId = await makeUser();
    const [first, second] = await makeTracks(2);
    const playlistId = await makePlaylist(ownerId);
    await pool.query(insertEntry, [playlistId, first, 0]);
    await pool.query(insertEntry, [playlistId, second, 1]);
    const code = await transactionFailure([
      [
        'UPDATE "playlistTracks" SET "position" = 0 WHERE "playlistId" = $1 AND "trackId" = $2',
        [playlistId, second],
      ],
    ]);
    expect(code).toBe(uniqueViolation);
    expect(await positionsOf(playlistId)).toEqual([0, 1]);
  });

  it('refuses a song that does not exist', async () => {
    const ownerId = await makeUser();
    const playlistId = await makePlaylist(ownerId);
    expect(
      await failureCode(insertEntry, [
        playlistId,
        '019b2c00-0000-7000-8000-000000000000',
        0,
      ]),
    ).toBe(foreignKeyViolation);
  });
});

describe('deleting things', () => {
  it('deleting a playlist deletes its entries but not the songs', async () => {
    const ownerId = await makeUser();
    const ids = await makeTracks(3);
    const playlistId = await makePlaylist(ownerId);
    for (const [index, trackId] of ids.entries()) {
      await pool.query(insertEntry, [playlistId, trackId, index]);
    }
    await prisma.playlist.delete({ where: { id: playlistId } });
    expect(await prisma.playlistTrack.count()).toBe(0);
    expect(await prisma.track.count()).toBe(3);
  });

  it('deleting a user deletes their whole library and leaves other people alone', async () => {
    const leaver = await makeUser('leaver@example.com');
    const stayer = await makeUser('stayer@example.com');
    const track = await makeTrack();
    for (const userId of [leaver, stayer]) {
      const playlistId = await makePlaylist(userId);
      await pool.query(insertEntry, [playlistId, track, 0]);
      await prisma.userTrackLike.create({ data: { userId, trackId: track } });
      await prisma.userTrackPlay.create({
        data: { userId, trackId: track, lastPlayedAt: new Date() },
      });
    }
    await prisma.user.delete({ where: { id: leaver } });
    expect(await prisma.playlist.count({ where: { ownerId: leaver } })).toBe(0);
    expect(
      await prisma.userTrackLike.count({ where: { userId: leaver } }),
    ).toBe(0);
    expect(
      await prisma.userTrackPlay.count({ where: { userId: leaver } }),
    ).toBe(0);
    expect(await prisma.playlist.count({ where: { ownerId: stayer } })).toBe(1);
    expect(await prisma.playlistTrack.count()).toBe(1);
    expect(
      await prisma.userTrackLike.count({ where: { userId: stayer } }),
    ).toBe(1);
    expect(
      await prisma.userTrackPlay.count({ where: { userId: stayer } }),
    ).toBe(1);
  });

  it.each([
    ['in a playlist', 'playlist'],
    ['liked', 'like'],
    ['in someone’s recently played', 'play'],
  ])('refuses to delete a song that is %s', async (_label, kind) => {
    const userId = await makeUser();
    const track = await makeTrack();
    if (kind === 'playlist') {
      await pool.query(insertEntry, [await makePlaylist(userId), track, 0]);
    } else if (kind === 'like') {
      await prisma.userTrackLike.create({ data: { userId, trackId: track } });
    } else {
      await prisma.userTrackPlay.create({
        data: { userId, trackId: track, lastPlayedAt: new Date() },
      });
    }
    expect(
      await failureCode('DELETE FROM "tracks" WHERE "id" = $1', [track]),
    ).toBe(foreignKeyViolation);
    expect(await prisma.track.count()).toBe(1);
  });
});

describe('userTrackLikes', () => {
  it('refuses liking the same song twice', async () => {
    const userId = await makeUser();
    const trackId = await makeTrack();
    await prisma.userTrackLike.create({ data: { userId, trackId: trackId } });
    await expect(
      prisma.userTrackLike.create({ data: { userId, trackId: trackId } }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('lets two people like the same song', async () => {
    const first = await makeUser('one@example.com');
    const second = await makeUser('two@example.com');
    const trackId = await makeTrack();
    await prisma.userTrackLike.create({
      data: { userId: first, trackId: trackId },
    });
    await prisma.userTrackLike.create({
      data: { userId: second, trackId: trackId },
    });
    expect(await prisma.userTrackLike.count()).toBe(2);
  });

  it('refuses a like for a user or a song that does not exist', async () => {
    const userId = await makeUser();
    const trackId = await makeTrack();
    const ghost = '019b2c00-0000-7000-8000-000000000000';
    await expect(
      prisma.userTrackLike.create({
        data: { userId: ghost, trackId: trackId },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.userTrackLike.create({ data: { userId, trackId: ghost } }),
    ).rejects.toThrow();
  });

  it('a "like" written as INSERT ... ON CONFLICT DO NOTHING is safe to repeat', async () => {
    const userId = await makeUser();
    const trackId = await makeTrack();
    const like =
      'INSERT INTO "userTrackLikes" ("userId", "trackId") VALUES ($1, $2) ON CONFLICT DO NOTHING';
    await pool.query(like, [userId, trackId]);
    await pool.query(like, [userId, trackId]);
    expect(await prisma.userTrackLike.count()).toBe(1);
  });
});

describe('userTrackPlays', () => {
  const upsert = `INSERT INTO "userTrackPlays" ("userId", "trackId", "lastPlayedAt")
    VALUES ($1, $2, now())
    ON CONFLICT ("userId", "trackId")
    DO UPDATE SET "lastPlayedAt" = now(), "playCount" = "userTrackPlays"."playCount" + 1`;

  it('starts at one play and adds one each time', async () => {
    const userId = await makeUser();
    const trackId = await makeTrack();
    await pool.query(upsert, [userId, trackId]);
    await pool.query(upsert, [userId, trackId]);
    await pool.query(upsert, [userId, trackId]);
    const rows = await prisma.userTrackPlay.findMany({ where: { userId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.playCount).toBe(3);
  });

  it('loses no play when ten start at the same moment', async () => {
    const userId = await makeUser();
    const trackId = await makeTrack();
    await Promise.all(
      Array.from({ length: 10 }, () => pool.query(upsert, [userId, trackId])),
    );
    const row = await prisma.userTrackPlay.findFirstOrThrow({
      where: { userId },
    });
    expect(row.playCount).toBe(10);
  });

  it('refuses a play count below one', async () => {
    const userId = await makeUser();
    const trackId = await makeTrack();
    expect(
      await failureCode(
        'INSERT INTO "userTrackPlays" ("userId", "trackId", "lastPlayedAt", "playCount") VALUES ($1, $2, now(), 0)',
        [userId, trackId],
      ),
    ).toBe(checkViolation);
  });
});

describe('time columns that lists are paged by', () => {
  it('hold milliseconds exactly, so a JavaScript Date round-trips them without loss', async () => {
    const userId = await makeUser();
    const trackId = await makeTrack();
    await pool.query(
      'INSERT INTO "userTrackLikes" ("userId", "trackId") VALUES ($1, $2)',
      [userId, trackId],
    );
    await pool.query(
      'INSERT INTO "userTrackPlays" ("userId", "trackId", "lastPlayedAt") VALUES ($1, $2, now())',
      [userId, trackId],
    );
    const { rows } = await pool.query<{ exact: boolean }>(
      `SELECT ("createdAt" = date_trunc('milliseconds', "createdAt")) AS exact FROM "userTrackLikes"
       UNION ALL
       SELECT ("lastPlayedAt" = date_trunc('milliseconds', "lastPlayedAt")) FROM "userTrackPlays"`,
    );
    expect(rows).toEqual([{ exact: true }, { exact: true }]);
    const like = await prisma.userTrackLike.findFirstOrThrow({
      where: { userId },
    });
    const stored = await pool.query<{ text: string }>(
      `SELECT to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS text FROM "userTrackLikes"`,
    );
    expect(like.createdAt.toISOString()).toBe(stored.rows[0]?.text);
  });
});

describe('indexes the library queries rely on', () => {
  it('has them all', async () => {
    const { rows } = await pool.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public'
       AND tablename IN ('playlists', 'playlistTracks', 'userTrackLikes', 'userTrackPlays')`,
    );
    expect(rows.map((row) => row.indexname).sort()).toEqual([
      'playlistTracks_pkey',
      'playlistTracks_playlistId_position_key',
      'playlists_ownerId_updatedAt_idx',
      'playlists_pkey',
      'userTrackLikes_pkey',
      'userTrackLikes_userId_createdAt_trackId_idx',
      'userTrackPlays_pkey',
      'userTrackPlays_userId_lastPlayedAt_trackId_idx',
    ]);
  });

  it('can read a playlist in order straight from the (playlistId, position) index, with no sorting step', async () => {
    const ownerId = await makeUser();
    const ids = await makeTracks(5);
    const playlistId = await makePlaylist(ownerId);
    for (const [index, trackId] of ids.entries()) {
      await pool.query(insertEntry, [playlistId, trackId, index]);
    }
    // On five rows Postgres would rightly prefer a plain scan, so switch plain scans off for this
    // one query to prove the index is able to serve it.
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL enable_seqscan = off');
      await client.query('SET LOCAL enable_bitmapscan = off');
      const { rows } = await client.query<{ 'QUERY PLAN': string }>(
        `EXPLAIN SELECT "trackId" FROM "playlistTracks" WHERE "playlistId" = $1 ORDER BY "position"`,
        [playlistId],
      );
      const plan = rows.map((row) => row['QUERY PLAN']).join('\n');
      expect(plan).toContain('playlistTracks_playlistId_position_key');
      expect(plan).not.toMatch(/\bSort\b/);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});
