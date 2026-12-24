import type { Prisma, PrismaClient } from '@souniqo/database';
import { recordPlayRow } from '../library/playRow.js';
import {
  statDeltaFor,
  type EventToSave,
  type StatDelta,
} from './playbackEvent.js';

/** Whether the event was new, or had been saved before. */
export type SaveOutcome = 'new' | 'duplicate';

/** What playback events need from the database. */
export interface PlaybackStore {
  /** The song's length in milliseconds, or nothing if there is no such song. */
  trackDuration(trackId: string): Promise<number | undefined>;
  /**
   * Saves the event and counts it, all or nothing. An event that was saved before changes nothing
   * (not "recently played", not the daily counters) and answers `duplicate`.
   */
  save(event: EventToSave): Promise<SaveOutcome>;
}

type PlaybackClient = Pick<PrismaClient, 'track' | '$transaction'>;

/**
 * Adds to a song's counters for the UTC day the event happened on. One atomic statement (add,
 * never read then write), so events at the same moment all count.
 */
async function addToDailyStats(
  db: Prisma.TransactionClient,
  trackId: string,
  occurredAt: Date,
  delta: StatDelta,
): Promise<void> {
  await db.$executeRaw`
    INSERT INTO "dailyTrackStats"
      ("trackId", "statDate", "playCount", "completionCount", "skipCount", "listenedMs")
    VALUES (
      ${trackId}::uuid,
      (${occurredAt}::timestamptz AT TIME ZONE 'UTC')::date,
      ${delta.plays}::integer,
      ${delta.completions}::integer,
      ${delta.skips}::integer,
      ${delta.listenedMs}::bigint
    )
    ON CONFLICT ("trackId", "statDate") DO UPDATE SET
      "playCount" = "dailyTrackStats"."playCount" + EXCLUDED."playCount",
      "completionCount" = "dailyTrackStats"."completionCount" + EXCLUDED."completionCount",
      "skipCount" = "dailyTrackStats"."skipCount" + EXCLUDED."skipCount",
      "listenedMs" = "dailyTrackStats"."listenedMs" + EXCLUDED."listenedMs"`;
}

export class PrismaPlaybackStore implements PlaybackStore {
  constructor(private readonly prisma: PlaybackClient) {}

  async trackDuration(trackId: string): Promise<number | undefined> {
    const found = await this.prisma.track.findUnique({
      where: { id: trackId },
      select: { durationMs: true },
    });
    return found?.durationMs;
  }

  save(event: EventToSave): Promise<SaveOutcome> {
    const { userId, eventId, trackId, occurredAt, kind } = event;
    return this.prisma.$transaction(async (tx): Promise<SaveOutcome> => {
      // The event id is the key: a second copy inserts nothing. Two copies at the same instant queue
      // on the key, so exactly one of them goes on to count.
      const inserted = await tx.$executeRaw`
        INSERT INTO "playbackEvents"
          ("userId", "id", "trackId", "type", "outcome", "listenedMs", "occurredAt")
        VALUES (
          ${userId}::uuid,
          ${eventId}::uuid,
          ${trackId}::uuid,
          ${kind.type}::"playbackEventType",
          ${kind.type === 'ended' ? kind.outcome : null}::"playbackOutcome",
          ${kind.type === 'ended' ? kind.listenedMs : null}::integer,
          ${occurredAt}::timestamptz
        )
        ON CONFLICT ("userId", "id") DO NOTHING`;
      if (inserted === 0) {
        return 'duplicate';
      }
      // Always in this order (event, recently played, daily counters), so two events at once can
      // never wait on each other's locks.
      if (kind.type === 'started') {
        await recordPlayRow(tx, userId, trackId, occurredAt);
      }
      await addToDailyStats(tx, trackId, occurredAt, statDeltaFor(kind));
      return 'new';
    });
  }
}
