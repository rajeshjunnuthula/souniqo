import type { PrismaClient } from '@souniqo/database';

/** Anything that can run a raw statement: the database itself, or one transaction of it. */
export type RawExecutor = Pick<PrismaClient, '$executeRaw'>;

/**
 * Notes that a song started playing, in "recently played": one row per person and song, count plus
 * one. One atomic statement, so plays that start at the same moment are all counted. The time only
 * ever moves forward, so an event that arrives late cannot set it back.
 */
export async function recordPlayRow(
  db: RawExecutor,
  userId: string,
  trackId: string,
  at: Date,
): Promise<void> {
  await db.$executeRaw`
    INSERT INTO "userTrackPlays" ("userId", "trackId", "lastPlayedAt")
    VALUES (${userId}::uuid, ${trackId}::uuid, ${at}::timestamptz)
    ON CONFLICT ("userId", "trackId") DO UPDATE SET
      "lastPlayedAt" = GREATEST("userTrackPlays"."lastPlayedAt", EXCLUDED."lastPlayedAt"),
      "playCount" = "userTrackPlays"."playCount" + 1`;
}
