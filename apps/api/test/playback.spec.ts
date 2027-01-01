import { randomUUID } from 'node:crypto';
import {
  apiErrorResponseSchema,
  listenedMsSlackMs,
  playbackEventMaxAgeMs,
  playbackEventMaxFutureMs,
  playbackEventResponseSchema,
  historyPageResponseSchema,
} from '@souniqo/contracts';
import type { Track } from '@souniqo/database';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { notLoggedInMessage } from '../src/common/apiException.js';
import { rateLimits } from '../src/rateLimit/rateLimits.js';
import type { CookieJar } from './support/cookieJar.js';
import {
  call,
  makeTracks,
  missingUuid,
  signUp,
} from './support/libraryHelpers.js';
import {
  createTestApp,
  resetAuthTables,
  type TestApp,
} from './support/testApp.js';

const eventsPath = '/v1/playback/events';
const historyPath = '/v1/me/history';
const errorOf = (res: { body: unknown }) =>
  apiErrorResponseSchema.parse(res.body).error;
/** The fields a 400 points at, and the words it uses for the first of them. */
const fieldsOf = (res: { body: unknown }): (string | undefined)[] =>
  (errorOf(res).details ?? []).map((detail) => detail.field);
const wordsOf = (res: { body: unknown }): string =>
  errorOf(res).details?.[0]?.message ?? '';

let ctx: TestApp;
let alice: CookieJar;
let bob: CookieJar;
let tracks: Track[];
/** The length of the songs `makeTracks` makes. */
const songLengthMs = 200_000;

type Body = Record<string, unknown>;
const startedBody = (trackId: string, extra: Body = {}): Body => ({
  type: 'started',
  eventId: randomUUID(),
  trackId,
  occurredAt: new Date().toISOString(),
  ...extra,
});
const endedBody = (
  trackId: string,
  outcome: 'completed' | 'skipped' | 'stopped',
  listenedMs: number,
  extra: Body = {},
): Body => ({
  type: 'ended',
  eventId: randomUUID(),
  trackId,
  occurredAt: new Date().toISOString(),
  outcome,
  listenedMs,
  ...extra,
});
const send = (who: CookieJar | undefined, body: Body, app: TestApp = ctx) =>
  call(app, 'post', eventsPath, who, body);

function track(index: number): Track {
  const found = tracks[index];
  if (found === undefined) {
    throw new Error(`no track ${index}`);
  }
  return found;
}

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

/** The counters of a song, one entry per day, with the date as text. */
async function statsOf(trackId: string) {
  const rows = await ctx.prisma.dailyTrackStat.findMany({
    where: { trackId },
    orderBy: { statDate: 'asc' },
  });
  return rows.map((row) => ({
    day: row.statDate.toISOString().slice(0, 10),
    plays: row.playCount,
    completions: row.completionCount,
    skips: row.skipCount,
    listenedMs: Number(row.listenedMs),
  }));
}

const today = (): string => new Date().toISOString().slice(0, 10);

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
  tracks = await makeTracks(ctx.prisma, 3);
});

describe('a visitor who is not logged in', () => {
  it('is refused with 401 and nothing is saved', async () => {
    const res = await send(undefined, startedBody(track(0).id));
    expect(res.status).toBe(401);
    expect(errorOf(res)).toMatchObject({
      code: 'UNAUTHENTICATED',
      message: notLoggedInMessage,
    });
    expect(await ctx.prisma.playbackEvent.count()).toBe(0);
  });
});

describe('a request from another website', () => {
  it('is refused (the Origin check), and nothing is saved', async () => {
    const res = await send(alice, startedBody(track(0).id)).set(
      'Origin',
      'https://evil.example',
    );
    expect(res.status).toBe(403);
    expect(await ctx.prisma.playbackEvent.count()).toBe(0);
  });
});

describe('a started event', () => {
  it('answers 201, saves the event, and counts one play', async () => {
    const song = track(0);
    const at = new Date().toISOString();
    const res = await send(alice, startedBody(song.id, { occurredAt: at }));
    expect(res.status).toBe(201);
    const parsed = playbackEventResponseSchema.parse(res.body);
    expect(parsed.data).toEqual({ duplicate: false });
    expect(parsed.meta.requestId).not.toBe('');

    const events = await ctx.prisma.playbackEvent.findMany();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      userId: await userIdOf('alice@example.com'),
      trackId: song.id,
      type: 'started',
      outcome: null,
      listenedMs: null,
    });
    expect(events[0]?.occurredAt.toISOString()).toBe(at);
    expect(await statsOf(song.id)).toEqual([
      {
        day: at.slice(0, 10),
        plays: 1,
        completions: 0,
        skips: 0,
        listenedMs: 0,
      },
    ]);
  });

  it('feeds "recently played" (the same answer the history page gives)', async () => {
    const song = track(0);
    await send(alice, startedBody(song.id));
    await send(alice, startedBody(song.id));
    const res = await call(ctx, 'get', historyPath, alice);
    const page = historyPageResponseSchema.parse(res.body).data;
    expect(page.tracks.map((row) => [row.id, row.playCount])).toEqual([
      [song.id, 2],
    ]);
  });

  it('keeps the time the player gave, so "last played" is when it happened', async () => {
    const song = track(0);
    const earlier = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    await send(alice, startedBody(song.id, { occurredAt: earlier }));
    const row = await ctx.prisma.userTrackPlay.findFirstOrThrow();
    expect(row.lastPlayedAt.toISOString()).toBe(earlier);
  });

  it('never moves "last played" back when an older event arrives late', async () => {
    const song = track(0);
    const newer = new Date(Date.now() - 60_000).toISOString();
    const older = new Date(Date.now() - 3_600_000).toISOString();
    await send(alice, startedBody(song.id, { occurredAt: newer }));
    await send(alice, startedBody(song.id, { occurredAt: older }));
    const row = await ctx.prisma.userTrackPlay.findFirstOrThrow();
    expect(row.lastPlayedAt.toISOString()).toBe(newer);
    expect(row.playCount).toBe(2);
  });
});

describe('an ended event', () => {
  it('counts a completed listen: one completion and its time, and not another play', async () => {
    const song = track(0);
    await send(alice, startedBody(song.id));
    const res = await send(alice, endedBody(song.id, 'completed', 199_000));
    expect(res.status).toBe(201);
    expect(await statsOf(song.id)).toEqual([
      { day: today(), plays: 1, completions: 1, skips: 0, listenedMs: 199_000 },
    ]);
    const plays = await ctx.prisma.userTrackPlay.findFirstOrThrow();
    expect(plays.playCount).toBe(1);
  });

  it('counts a skip: one skip and its time', async () => {
    const song = track(0);
    await send(alice, startedBody(song.id));
    await send(alice, endedBody(song.id, 'skipped', 3_500));
    expect(await statsOf(song.id)).toEqual([
      { day: today(), plays: 1, completions: 0, skips: 1, listenedMs: 3_500 },
    ]);
  });

  it('counts a stop as time only', async () => {
    const song = track(0);
    await send(alice, startedBody(song.id));
    await send(alice, endedBody(song.id, 'stopped', 61_000));
    expect(await statsOf(song.id)).toEqual([
      { day: today(), plays: 1, completions: 0, skips: 0, listenedMs: 61_000 },
    ]);
  });

  it('saves the outcome and the listened time on the event', async () => {
    const song = track(0);
    await send(alice, endedBody(song.id, 'skipped', 1234));
    const event = await ctx.prisma.playbackEvent.findFirstOrThrow();
    expect(event).toMatchObject({
      type: 'ended',
      outcome: 'skipped',
      listenedMs: 1234,
    });
  });

  it('adds up several listens of one song', async () => {
    const song = track(0);
    for (let n = 0; n < 3; n++) {
      await send(alice, startedBody(song.id));
      await send(alice, endedBody(song.id, 'completed', 100_000));
    }
    expect(await statsOf(song.id)).toEqual([
      { day: today(), plays: 3, completions: 3, skips: 0, listenedMs: 300_000 },
    ]);
  });

  it('adds up skips, and a stop in between does not reset them', async () => {
    const song = track(0);
    await send(alice, endedBody(song.id, 'skipped', 2_000));
    await send(alice, endedBody(song.id, 'stopped', 10_000));
    await send(alice, endedBody(song.id, 'skipped', 3_000));
    await send(bob, endedBody(song.id, 'skipped', 1_000));
    expect(await statsOf(song.id)).toEqual([
      { day: today(), plays: 0, completions: 0, skips: 3, listenedMs: 16_000 },
    ]);
  });

  it('is accepted even if its start never arrived (each event counts on its own)', async () => {
    const song = track(0);
    expect(
      (await send(alice, endedBody(song.id, 'completed', 5_000))).status,
    ).toBe(201);
    expect(await statsOf(song.id)).toEqual([
      { day: today(), plays: 0, completions: 1, skips: 0, listenedMs: 5_000 },
    ]);
  });
});

describe('the same event received more than once', () => {
  it('answers 200 duplicate the second time and counts nothing again', async () => {
    const song = track(0);
    const body = startedBody(song.id);
    const first = await send(alice, body);
    const second = await send(alice, body);
    const third = await send(alice, body);
    expect([first.status, second.status, third.status]).toEqual([
      201, 200, 200,
    ]);
    expect(playbackEventResponseSchema.parse(second.body).data).toEqual({
      duplicate: true,
    });
    expect(await ctx.prisma.playbackEvent.count()).toBe(1);
    expect((await statsOf(song.id))[0]?.plays).toBe(1);
    expect((await ctx.prisma.userTrackPlay.findFirstOrThrow()).playCount).toBe(
      1,
    );
  });

  it('counts an ended event once too', async () => {
    const song = track(0);
    const body = endedBody(song.id, 'completed', 90_000);
    await send(alice, body);
    await send(alice, body);
    expect(await statsOf(song.id)).toEqual([
      { day: today(), plays: 0, completions: 1, skips: 0, listenedMs: 90_000 },
    ]);
  });

  it('counts exactly once when the same event arrives 20 times at the same instant', async () => {
    const song = track(0);
    const body = startedBody(song.id);
    const answers = await Promise.all(
      Array.from({ length: 20 }, () => send(alice, body)),
    );
    expect(answers.filter((res) => res.status === 201)).toHaveLength(1);
    expect(answers.filter((res) => res.status === 200)).toHaveLength(19);
    expect(await ctx.prisma.playbackEvent.count()).toBe(1);
    expect((await statsOf(song.id))[0]?.plays).toBe(1);
    expect((await ctx.prisma.userTrackPlay.findFirstOrThrow()).playCount).toBe(
      1,
    );
  });

  it('loses no count when 20 different events for one song arrive at the same instant', async () => {
    const song = track(0);
    const answers = await Promise.all(
      Array.from({ length: 20 }, () => send(alice, startedBody(song.id))),
    );
    expect(answers.every((res) => res.status === 201)).toBe(true);
    expect((await statsOf(song.id))[0]?.plays).toBe(20);
    expect((await ctx.prisma.userTrackPlay.findFirstOrThrow()).playCount).toBe(
      20,
    );
  });

  it('never lets a later event with the same id change what was saved (events are not edited)', async () => {
    const song = track(0);
    const eventId = randomUUID();
    await send(alice, startedBody(song.id, { eventId }));
    const res = await send(
      alice,
      endedBody(song.id, 'completed', 50_000, { eventId }),
    );
    expect(res.status).toBe(200);
    expect(await ctx.prisma.playbackEvent.count()).toBe(1);
    expect((await ctx.prisma.playbackEvent.findFirstOrThrow()).type).toBe(
      'started',
    );
    expect(await statsOf(song.id)).toEqual([
      { day: today(), plays: 1, completions: 0, skips: 0, listenedMs: 0 },
    ]);
  });
});

describe('two people', () => {
  it('can use the same event id: one cannot block or probe the other', async () => {
    const song = track(0);
    const eventId = randomUUID();
    const first = await send(alice, startedBody(song.id, { eventId }));
    const second = await send(bob, startedBody(song.id, { eventId }));
    expect([first.status, second.status]).toEqual([201, 201]);
    expect(await ctx.prisma.playbackEvent.count()).toBe(2);
  });

  it('only ever change their own "recently played"', async () => {
    const song = track(0);
    await send(alice, startedBody(song.id));
    const bobsPage = historyPageResponseSchema.parse(
      (await call(ctx, 'get', historyPath, bob)).body,
    ).data;
    expect(bobsPage.tracks).toEqual([]);
    const alicesPage = historyPageResponseSchema.parse(
      (await call(ctx, 'get', historyPath, alice)).body,
    ).data;
    expect(alicesPage.tracks).toHaveLength(1);
  });

  it('add up in the daily counters, which belong to the song', async () => {
    const song = track(0);
    await send(alice, startedBody(song.id));
    await send(bob, startedBody(song.id));
    await send(bob, startedBody(song.id));
    expect((await statsOf(song.id))[0]?.plays).toBe(3);
  });

  it('cannot be made to act as someone else by putting a user id in the event', async () => {
    const song = track(0);
    const bobId = await userIdOf('bob@example.com');
    const res = await send(alice, startedBody(song.id, { userId: bobId }));
    expect(res.status).toBe(400);
    expect(await ctx.prisma.playbackEvent.count()).toBe(0);
  });
});

describe('which day an event belongs to', () => {
  it('is the UTC day it happened on, not the day it arrived', async () => {
    const song = track(0);
    const startOfDay = new Date();
    startOfDay.setUTCDate(startOfDay.getUTCDate() - 3);
    startOfDay.setUTCHours(0, 0, 0, 0);
    const lastMoment = new Date(startOfDay.getTime() + 24 * 3_600_000 - 1);
    const nextMoment = new Date(startOfDay.getTime() + 24 * 3_600_000);
    await send(
      alice,
      startedBody(song.id, { occurredAt: lastMoment.toISOString() }),
    );
    await send(
      alice,
      startedBody(song.id, { occurredAt: nextMoment.toISOString() }),
    );
    expect((await statsOf(song.id)).map((row) => [row.day, row.plays])).toEqual(
      [
        [lastMoment.toISOString().slice(0, 10), 1],
        [nextMoment.toISOString().slice(0, 10), 1],
      ],
    );
  });
});

describe('an event that cannot be right', () => {
  const nothingSaved = async (): Promise<void> => {
    expect(await ctx.prisma.playbackEvent.count()).toBe(0);
    expect(await ctx.prisma.dailyTrackStat.count()).toBe(0);
    expect(await ctx.prisma.userTrackPlay.count()).toBe(0);
  };

  it.each([
    ['an unknown type', { type: 'progress' }],
    ['a started event with an outcome', { outcome: 'skipped' }],
    ['a started event with a listened time', { listenedMs: 10 }],
    ['an event id that is not a UUID', { eventId: 'nope' }],
    ['a song id that is not a UUID', { trackId: '../../etc/passwd' }],
    ['a time that is not a time', { occurredAt: 'yesterday' }],
  ])('is refused with 400: %s', async (_label, extra) => {
    const res = await send(alice, startedBody(track(0).id, extra));
    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION_ERROR');
    await nothingSaved();
  });

  it.each([
    ['no outcome', { outcome: undefined }],
    ['an outcome that does not exist', { outcome: 'paused' }],
    ['no listened time', { listenedMs: undefined }],
    ['a negative listened time', { listenedMs: -1 }],
    ['a listened time with decimals', { listenedMs: 1.5 }],
    ['a listened time as text', { listenedMs: '1000' }],
  ])('refuses an ended event with %s', async (_label, extra) => {
    const res = await send(
      alice,
      endedBody(track(0).id, 'completed', 1000, extra),
    );
    expect(res.status).toBe(400);
    await nothingSaved();
  });

  it('refuses a body that is not an event at all', async () => {
    for (const body of [{}, { type: 'started' }]) {
      expect((await send(alice, body)).status).toBe(400);
    }
    await nothingSaved();
  });

  it.each([
    ['too far ahead', playbackEventMaxFutureMs + 60_000, 'future'],
    ['too old', -(playbackEventMaxAgeMs + 60_000), 'old'],
  ])(
    'refuses a time that is %s, and says so on the field',
    async (_label, offset, word) => {
      const res = await send(
        alice,
        startedBody(track(0).id, {
          occurredAt: new Date(Date.now() + offset).toISOString(),
        }),
      );
      expect(res.status).toBe(400);
      expect(fieldsOf(res)).toEqual(['occurredAt']);
      expect(wordsOf(res)).toContain(word);
      await nothingSaved();
    },
  );

  it('accepts a late event from a few days back (the browser was offline)', async () => {
    const res = await send(
      alice,
      startedBody(track(0).id, {
        occurredAt: new Date(Date.now() - 3 * 24 * 3_600_000).toISOString(),
      }),
    );
    expect(res.status).toBe(201);
  });

  it('refuses more listening than the song is long, plus the slack', async () => {
    const tooLong = songLengthMs + listenedMsSlackMs + 1;
    const res = await send(alice, endedBody(track(0).id, 'completed', tooLong));
    expect(res.status).toBe(400);
    expect(fieldsOf(res)).toEqual(['listenedMs']);
    expect(wordsOf(res)).not.toBe('');
    await nothingSaved();
    const exactly = await send(
      alice,
      endedBody(track(0).id, 'completed', songLengthMs + listenedMsSlackMs),
    );
    expect(exactly.status).toBe(201);
  });

  it('answers 404 for a song that does not exist', async () => {
    const res = await send(alice, startedBody(missingUuid));
    expect(res.status).toBe(404);
    expect(errorOf(res).code).toBe('NOT_FOUND');
    await nothingSaved();
  });
});

describe('when counting fails halfway', () => {
  /** Makes every write to the counters fail, the way a broken disk or a bug in them would. */
  const breakCounters = [
    `CREATE OR REPLACE FUNCTION "failStats"() RETURNS trigger AS $$
     BEGIN RAISE EXCEPTION 'the counters are broken'; END $$ LANGUAGE plpgsql`,
    `CREATE TRIGGER "failStatsOnWrite" BEFORE INSERT OR UPDATE ON "dailyTrackStats"
     FOR EACH ROW EXECUTE FUNCTION "failStats"()`,
  ];
  const repairCounters = [
    'DROP TRIGGER IF EXISTS "failStatsOnWrite" ON "dailyTrackStats"',
    'DROP FUNCTION IF EXISTS "failStats"()',
  ];
  const run = async (statements: string[]): Promise<void> => {
    for (const statement of statements) {
      await ctx.prisma.$executeRawUnsafe(statement);
    }
  };

  it('undoes the whole event, and a retry counts it once', async () => {
    const song = track(0);
    const body = startedBody(song.id);
    await run(breakCounters);
    try {
      const failed = await send(alice, body);
      expect(failed.status).toBe(500);
      expect(errorOf(failed).code).toBe('INTERNAL_ERROR');
      // The database's own words never reach the client.
      expect(JSON.stringify(failed.body)).not.toContain('counters are broken');
      // The event row and "recently played" were written before the counters failed: all undone.
      expect(await ctx.prisma.playbackEvent.count()).toBe(0);
      expect(await ctx.prisma.userTrackPlay.count()).toBe(0);
      expect(await ctx.prisma.dailyTrackStat.count()).toBe(0);
    } finally {
      await run(repairCounters);
    }
    const retried = await send(alice, body);
    expect(retried.status).toBe(201);
    expect(await ctx.prisma.playbackEvent.count()).toBe(1);
    expect((await statsOf(song.id))[0]?.plays).toBe(1);
    expect((await ctx.prisma.userTrackPlay.findFirstOrThrow()).playCount).toBe(
      1,
    );
  });

  it('also undoes an ended event, so its time is not lost or counted twice', async () => {
    const song = track(0);
    const body = endedBody(song.id, 'completed', 120_000);
    await run(breakCounters);
    try {
      expect((await send(alice, body)).status).toBe(500);
      expect(await ctx.prisma.playbackEvent.count()).toBe(0);
    } finally {
      await run(repairCounters);
    }
    expect((await send(alice, body)).status).toBe(201);
    expect(await statsOf(song.id)).toEqual([
      { day: today(), plays: 0, completions: 1, skips: 0, listenedMs: 120_000 },
    ]);
  });

  it('leaves no trigger behind', async () => {
    const rows = await ctx.prisma.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM pg_trigger WHERE tgname = 'failStatsOnWrite'`;
    expect(Number(rows[0]?.n)).toBe(0);
  });
});

describe('when Redis is down', () => {
  it('still accepts and counts events (nothing on this path uses Redis)', async () => {
    const down = (): Promise<never> =>
      Promise.reject(new Error('Redis is down'));
    const outage = await createTestApp(
      { RATE_LIMIT_ENABLED: 'true' },
      {
        redis: { ping: down, quit: () => Promise.resolve('OK') },
        keyValueStore: {
          get: down,
          set: down,
          increment: down,
        },
      },
    );
    try {
      await resetAuthTables(outage.prisma);
      const who = await signUp(outage, 'outage@example.com');
      const [song] = await makeTracks(outage.prisma, 1);
      if (song === undefined) {
        throw new Error('no song');
      }
      // The outage is real: the readiness check notices it.
      const ready = await call(outage, 'get', '/health/ready');
      expect(ready.status).toBe(503);
      const started = await send(who, startedBody(song.id), outage);
      const ended = await send(
        who,
        endedBody(song.id, 'completed', 60_000),
        outage,
      );
      expect([started.status, ended.status]).toEqual([201, 201]);
      const rows = await outage.prisma.dailyTrackStat.findMany({
        where: { trackId: song.id },
      });
      expect(rows.map((row) => [row.playCount, row.completionCount])).toEqual([
        [1, 1],
      ]);
    } finally {
      await resetAuthTables(outage.prisma);
      await outage.prisma.track.deleteMany();
      await outage.close();
    }
  });
});

describe('rate limit', () => {
  it('is generous enough for a browser to send a full outbox (200 events) in one minute', () => {
    expect(rateLimits.playbackEvents.limit).toBeGreaterThanOrEqual(200);
  });

  it(`allows ${rateLimits.playbackEvents.limit} events a minute from one address, then answers 429`, async () => {
    const limited = await createTestApp({ RATE_LIMIT_ENABLED: 'true' });
    try {
      await resetAuthTables(limited.prisma);
      const who = await signUp(limited, 'limited@example.com');
      const statuses: number[] = [];
      for (let n = 0; n <= rateLimits.playbackEvents.limit; n++) {
        statuses.push(
          (await send(who, startedBody(missingUuid), limited)).status,
        );
      }
      expect(
        statuses
          .slice(0, rateLimits.playbackEvents.limit)
          .every((status) => status === 404),
      ).toBe(true);
      expect(statuses.at(-1)).toBe(429);
    } finally {
      await resetAuthTables(limited.prisma);
      await limited.close();
    }
  }, 60_000);
});
