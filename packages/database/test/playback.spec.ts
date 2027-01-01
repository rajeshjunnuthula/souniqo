import { randomUUID } from 'node:crypto';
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
const invalidEnumValue = '22P02';

beforeAll(() => {
  // These tests delete rows, so they must never run on the development database.
  expect(new URL(connectionString).pathname).toBe(`/${testDatabaseName}`);
});

beforeEach(async () => {
  // Deleting users removes their events; deleting songs removes their counters.
  await prisma.user.deleteMany();
  await prisma.track.deleteMany();
});

afterAll(async () => {
  await prisma.$disconnect();
  await pool.end();
});

async function makeUser(email = 'listener@example.com'): Promise<string> {
  const user = await prisma.user.create({
    data: {
      emailNormalized: email,
      passwordHash: 'argon2id-hash-placeholder',
      displayName: 'Test User',
    },
  });
  return user.id;
}

async function makeTrack(providerTrackId = 't0'): Promise<string> {
  const track = await prisma.track.create({
    data: {
      provider: MusicProvider.audius,
      providerTrackId,
      title: 'A Song',
      artistName: 'An Artist',
      durationMs: 180_000,
      isStreamable: true,
      metadataUpdatedAt: new Date(),
    },
  });
  return track.id;
}

/** The code of the Postgres error a statement raises, or `undefined` if it worked. */
async function failureCode(
  sql: string,
  values: unknown[],
): Promise<string | undefined> {
  try {
    await pool.query(sql, values);
    return undefined;
  } catch (error) {
    if (error instanceof Error && 'code' in error) {
      return String(error.code);
    }
    throw error;
  }
}

const insertEvent = `INSERT INTO "playbackEvents"
  ("userId", "id", "trackId", "type", "outcome", "listenedMs", "occurredAt")
  VALUES ($1, $2, $3, $4, $5, $6, $7)`;

const startedAt = new Date('2026-12-24T10:00:00.000Z');

describe('playbackEvents', () => {
  it('saves a started event and an ended event, with milliseconds exactly', async () => {
    const userId = await makeUser();
    const trackId = await makeTrack();
    const moment = new Date('2026-12-24T10:00:00.123Z');
    await pool.query(insertEvent, [
      userId,
      randomUUID(),
      trackId,
      'started',
      null,
      null,
      moment,
    ]);
    await pool.query(insertEvent, [
      userId,
      randomUUID(),
      trackId,
      'ended',
      'completed',
      179_500,
      moment,
    ]);
    const rows = await prisma.playbackEvent.findMany({
      where: { userId },
      orderBy: { type: 'asc' },
    });
    expect(rows.map((row) => row.type)).toEqual(['started', 'ended']);
    expect(rows.map((row) => row.occurredAt.getTime())).toEqual([
      moment.getTime(),
      moment.getTime(),
    ]);
    expect(rows[1]?.outcome).toBe('completed');
    expect(rows[1]?.listenedMs).toBe(179_500);
    // We stamp when we got it.
    expect(rows[0]?.receivedAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
  });

  it.each([
    ['a started event with an outcome', 'started', 'skipped', null],
    ['a started event with a listened time', 'started', null, 0],
    ['an ended event without an outcome', 'ended', null, 1000],
    ['an ended event without a listened time', 'ended', 'completed', null],
    ['an ended event with a negative listened time', 'ended', 'skipped', -1],
  ])('refuses %s', async (_label, type, outcome, listenedMs) => {
    const userId = await makeUser();
    const trackId = await makeTrack();
    expect(
      await failureCode(insertEvent, [
        userId,
        randomUUID(),
        trackId,
        type,
        outcome,
        listenedMs,
        startedAt,
      ]),
    ).toBe(checkViolation);
  });

  it.each(['completed', 'skipped', 'stopped'])(
    'accepts an ended event with the outcome %s',
    async (outcome) => {
      const userId = await makeUser();
      const trackId = await makeTrack();
      expect(
        await failureCode(insertEvent, [
          userId,
          randomUUID(),
          trackId,
          'ended',
          outcome,
          1000,
          startedAt,
        ]),
      ).toBeUndefined();
    },
  );

  it('accepts an ended event that listened for no time at all', async () => {
    const userId = await makeUser();
    const trackId = await makeTrack();
    expect(
      await failureCode(insertEvent, [
        userId,
        randomUUID(),
        trackId,
        'ended',
        'skipped',
        0,
        startedAt,
      ]),
    ).toBeUndefined();
  });

  it('refuses a type or an outcome that does not exist', async () => {
    const userId = await makeUser();
    const trackId = await makeTrack();
    expect(
      await failureCode(insertEvent, [
        userId,
        randomUUID(),
        trackId,
        'progress',
        null,
        null,
        startedAt,
      ]),
    ).toBe(invalidEnumValue);
    expect(
      await failureCode(insertEvent, [
        userId,
        randomUUID(),
        trackId,
        'ended',
        'paused',
        5,
        startedAt,
      ]),
    ).toBe(invalidEnumValue);
  });

  it('refuses the same event id twice for one person', async () => {
    const userId = await makeUser();
    const trackId = await makeTrack();
    const id = randomUUID();
    const args = [userId, id, trackId, 'started', null, null, startedAt];
    expect(await failureCode(insertEvent, args)).toBeUndefined();
    expect(await failureCode(insertEvent, args)).toBe(uniqueViolation);
  });

  it('lets two people use the same event id (one cannot block or probe the other)', async () => {
    const first = await makeUser('one@example.com');
    const second = await makeUser('two@example.com');
    const trackId = await makeTrack();
    const id = randomUUID();
    for (const userId of [first, second]) {
      expect(
        await failureCode(insertEvent, [
          userId,
          id,
          trackId,
          'started',
          null,
          null,
          startedAt,
        ]),
      ).toBeUndefined();
    }
    expect(await prisma.playbackEvent.count()).toBe(2);
  });

  it('refuses an event for a user or a song that does not exist', async () => {
    const userId = await makeUser();
    const trackId = await makeTrack();
    const row = (user: string, track: string): unknown[] => [
      user,
      randomUUID(),
      track,
      'started',
      null,
      null,
      startedAt,
    ];
    expect(await failureCode(insertEvent, row(randomUUID(), trackId))).toBe(
      foreignKeyViolation,
    );
    expect(await failureCode(insertEvent, row(userId, randomUUID()))).toBe(
      foreignKeyViolation,
    );
  });

  it('keeps a song that has events (a song cannot be deleted from under the listening history)', async () => {
    const userId = await makeUser();
    const trackId = await makeTrack();
    await pool.query(insertEvent, [
      userId,
      randomUUID(),
      trackId,
      'started',
      null,
      null,
      startedAt,
    ]);
    expect(
      await failureCode('DELETE FROM "tracks" WHERE "id" = $1', [trackId]),
    ).toBe(foreignKeyViolation);
  });

  it('is deleted with its user, and only that user’s events', async () => {
    const leaving = await makeUser('leaving@example.com');
    const staying = await makeUser('staying@example.com');
    const trackId = await makeTrack();
    for (const userId of [leaving, staying]) {
      await pool.query(insertEvent, [
        userId,
        randomUUID(),
        trackId,
        'started',
        null,
        null,
        startedAt,
      ]);
    }
    await prisma.user.delete({ where: { id: leaving } });
    const rows = await prisma.playbackEvent.findMany();
    expect(rows.map((row) => row.userId)).toEqual([staying]);
  });
});

describe('saving an event and counting it, in one transaction', () => {
  // The shape the API uses: the counters only change when the event was new.
  async function receive(
    userId: string,
    eventId: string,
    trackId: string,
    failAfterInsert = false,
  ): Promise<'new' | 'duplicate'> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const inserted = await client.query(
        `${insertEvent} ON CONFLICT ("userId", "id") DO NOTHING RETURNING "id"`,
        [userId, eventId, trackId, 'started', null, null, startedAt],
      );
      if (inserted.rowCount === 0) {
        await client.query('COMMIT');
        return 'duplicate';
      }
      if (failAfterInsert) {
        throw new Error('the counter update failed');
      }
      await client.query(
        `INSERT INTO "dailyTrackStats" ("trackId", "statDate", "playCount")
         VALUES ($1, $2::date, 1)
         ON CONFLICT ("trackId", "statDate")
         DO UPDATE SET "playCount" = "dailyTrackStats"."playCount" + 1`,
        [trackId, '2026-12-24'],
      );
      await client.query('COMMIT');
      return 'new';
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  it('counts an event once, however many times it is received', async () => {
    const userId = await makeUser();
    const trackId = await makeTrack();
    const eventId = randomUUID();
    expect(await receive(userId, eventId, trackId)).toBe('new');
    expect(await receive(userId, eventId, trackId)).toBe('duplicate');
    expect(await receive(userId, eventId, trackId)).toBe('duplicate');
    const stat = await prisma.dailyTrackStat.findFirstOrThrow({
      where: { trackId },
    });
    expect(stat.playCount).toBe(1);
  });

  it('counts exactly once when the same event arrives twenty times at the same instant', async () => {
    const userId = await makeUser();
    const trackId = await makeTrack();
    const eventId = randomUUID();
    const answers = await Promise.all(
      Array.from({ length: 20 }, () => receive(userId, eventId, trackId)),
    );
    expect(answers.filter((answer) => answer === 'new')).toHaveLength(1);
    expect(await prisma.playbackEvent.count()).toBe(1);
    const stat = await prisma.dailyTrackStat.findFirstOrThrow({
      where: { trackId },
    });
    expect(stat.playCount).toBe(1);
  });

  it('loses no count when twenty different events for one song arrive at the same instant', async () => {
    const userId = await makeUser();
    const trackId = await makeTrack();
    await Promise.all(
      Array.from({ length: 20 }, () => receive(userId, randomUUID(), trackId)),
    );
    const stat = await prisma.dailyTrackStat.findFirstOrThrow({
      where: { trackId },
    });
    expect(stat.playCount).toBe(20);
    expect(await prisma.playbackEvent.count()).toBe(20);
  });

  it('undoes the event too when the counter update fails, so a retry counts it once', async () => {
    const userId = await makeUser();
    const trackId = await makeTrack();
    const eventId = randomUUID();
    await expect(receive(userId, eventId, trackId, true)).rejects.toThrow(
      'the counter update failed',
    );
    expect(await prisma.playbackEvent.count()).toBe(0);
    expect(await prisma.dailyTrackStat.count()).toBe(0);
    expect(await receive(userId, eventId, trackId)).toBe('new');
    const stat = await prisma.dailyTrackStat.findFirstOrThrow({
      where: { trackId },
    });
    expect(stat.playCount).toBe(1);
  });
});

describe('dailyTrackStats', () => {
  const add = `INSERT INTO "dailyTrackStats"
    ("trackId", "statDate", "playCount", "completionCount", "skipCount", "listenedMs")
    VALUES ($1, $2::date, 1, 1, 1, $3)
    ON CONFLICT ("trackId", "statDate") DO UPDATE SET
      "playCount" = "dailyTrackStats"."playCount" + 1,
      "completionCount" = "dailyTrackStats"."completionCount" + 1,
      "skipCount" = "dailyTrackStats"."skipCount" + 1,
      "listenedMs" = "dailyTrackStats"."listenedMs" + $3`;

  it('starts every counter at zero', async () => {
    const trackId = await makeTrack();
    await pool.query(
      `INSERT INTO "dailyTrackStats" ("trackId", "statDate") VALUES ($1, '2026-12-24')`,
      [trackId],
    );
    const row = await prisma.dailyTrackStat.findFirstOrThrow();
    expect([
      row.playCount,
      row.completionCount,
      row.skipCount,
      row.listenedMs,
    ]).toEqual([0, 0, 0, 0n]);
  });

  it('keeps one row per song per day, and adds to it', async () => {
    const trackId = await makeTrack();
    await pool.query(add, [trackId, '2026-12-24', 1000]);
    await pool.query(add, [trackId, '2026-12-24', 2500]);
    const rows = await prisma.dailyTrackStat.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      playCount: 2,
      completionCount: 2,
      skipCount: 2,
      listenedMs: 3500n,
    });
  });

  it('keeps different days and different songs apart', async () => {
    const first = await makeTrack('a');
    const second = await makeTrack('b');
    await pool.query(add, [first, '2026-12-24', 1]);
    await pool.query(add, [first, '2026-12-25', 1]);
    await pool.query(add, [second, '2026-12-24', 1]);
    expect(await prisma.dailyTrackStat.count()).toBe(3);
  });

  it('stores the date only, with no time of day or time zone to drift', async () => {
    const trackId = await makeTrack();
    await pool.query(add, [trackId, '2026-12-24', 1]);
    const { rows } = await pool.query<{ day: string; kind: string }>(
      `SELECT "statDate"::text AS day, pg_typeof("statDate")::text AS kind FROM "dailyTrackStats"`,
    );
    expect(rows).toEqual([{ day: '2026-12-24', kind: 'date' }]);
  });

  it('holds more than 2 billion milliseconds of listening in a day', async () => {
    const trackId = await makeTrack();
    await pool.query(add, [trackId, '2026-12-24', 3_000_000_000]);
    const row = await prisma.dailyTrackStat.findFirstOrThrow();
    expect(row.listenedMs).toBe(3_000_000_000n);
  });

  it('loses no update when thirty are added at the same moment', async () => {
    const trackId = await makeTrack();
    await Promise.all(
      Array.from({ length: 30 }, () =>
        pool.query(add, [trackId, '2026-12-24', 10]),
      ),
    );
    const row = await prisma.dailyTrackStat.findFirstOrThrow();
    expect(row.playCount).toBe(30);
    expect(row.listenedMs).toBe(300n);
  });

  it.each(['playCount', 'completionCount', 'skipCount', 'listenedMs'])(
    'refuses a negative %s',
    async (column) => {
      const trackId = await makeTrack();
      await pool.query(
        `INSERT INTO "dailyTrackStats" ("trackId", "statDate") VALUES ($1, '2026-12-24')`,
        [trackId],
      );
      expect(
        await failureCode(
          `UPDATE "dailyTrackStats" SET "${column}" = -1 WHERE "trackId" = $1`,
          [trackId],
        ),
      ).toBe(checkViolation);
    },
  );

  it('refuses counters for a song that does not exist', async () => {
    expect(await failureCode(add, [randomUUID(), '2026-12-24', 1])).toBe(
      foreignKeyViolation,
    );
  });

  it('is deleted with its song (the counters can be rebuilt from the events)', async () => {
    const trackId = await makeTrack();
    await pool.query(add, [trackId, '2026-12-24', 1]);
    await prisma.track.delete({ where: { id: trackId } });
    expect(await prisma.dailyTrackStat.count()).toBe(0);
  });
});

describe('indexes the playback queries rely on', () => {
  it('has them all', async () => {
    const { rows } = await pool.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public'
       AND tablename IN ('playbackEvents', 'dailyTrackStats')`,
    );
    expect(rows.map((row) => row.indexname).sort()).toEqual([
      'dailyTrackStats_pkey',
      'dailyTrackStats_statDate_playCount_idx',
      'playbackEvents_pkey',
      'playbackEvents_userId_occurredAt_idx',
    ]);
  });

  it.each([
    ['playbackEvents_pkey', ['userId', 'id']],
    ['dailyTrackStats_pkey', ['trackId', 'statDate']],
  ])('%s is on exactly these columns, in this order', async (name, columns) => {
    const { rows } = await pool.query<{ columns: string[] }>(
      `SELECT array_agg(a.attname::text ORDER BY k.ord) AS columns
       FROM pg_constraint c
       JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord) ON true
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
       WHERE c.conname = $1`,
      [name],
    );
    expect(rows).toEqual([{ columns }]);
  });

  it.each([
    ['playbackEvents_userId_occurredAt_idx', ['userId', 'occurredAt DESC']],
    ['dailyTrackStats_statDate_playCount_idx', ['statDate', 'playCount DESC']],
  ])('%s sorts the way the queries read', async (name, expected) => {
    const { rows } = await pool.query<{ definition: string }>(
      `SELECT indexdef AS definition FROM pg_indexes WHERE indexname = $1`,
      [name],
    );
    const columns = /\((.*)\)/
      .exec(rows[0]?.definition ?? '')?.[1]
      ?.split(',')
      .map((part) => part.trim().replaceAll('"', ''));
    expect(columns).toEqual(expected);
  });
});

describe('earlier rules still stand after this migration', () => {
  it('playlist positions are still unique per playlist (the migration must not drop that rule)', async () => {
    const { rows } = await pool.query<{ deferrable: boolean }>(
      `SELECT condeferrable AS deferrable FROM pg_constraint
       WHERE conname = 'playlistTracks_playlistId_position_key'`,
    );
    expect(rows).toEqual([{ deferrable: true }]);
  });
});
