import type { PrismaClient } from '@souniqo/database';
import type { TrackRow } from '../catalog/trackStore.js';
import { recordPlayRow } from './playRow.js';
import type { TimeCursor } from './timeCursor.js';

export interface HistoryRow {
  track: TrackRow;
  lastPlayedAt: Date;
  playCount: number;
}

/** What "recently played" needs from the database. */
export interface HistoryStore {
  trackExists(trackId: string): Promise<boolean>;
  /** Notes that the song started playing: one row per person and song, count plus one. */
  record(userId: string, trackId: string, at: Date): Promise<void>;
  /** Songs, most recently played first, starting after `after`. */
  page(
    userId: string,
    after: TimeCursor | undefined,
    take: number,
  ): Promise<HistoryRow[]>;
}

type HistoryClient = Pick<
  PrismaClient,
  'track' | 'userTrackPlay' | '$executeRaw'
>;

export class PrismaHistoryStore implements HistoryStore {
  constructor(private readonly prisma: HistoryClient) {}

  async trackExists(trackId: string): Promise<boolean> {
    const found = await this.prisma.track.findUnique({
      where: { id: trackId },
      select: { id: true },
    });
    return found !== null;
  }

  async record(userId: string, trackId: string, at: Date): Promise<void> {
    await recordPlayRow(this.prisma, userId, trackId, at);
  }

  async page(
    userId: string,
    after: TimeCursor | undefined,
    take: number,
  ): Promise<HistoryRow[]> {
    const rows = await this.prisma.userTrackPlay.findMany({
      where: {
        userId,
        ...(after === undefined
          ? {}
          : {
              OR: [
                { lastPlayedAt: { lt: after.at } },
                { lastPlayedAt: after.at, trackId: { lt: after.trackId } },
              ],
            }),
      },
      orderBy: [{ lastPlayedAt: 'desc' }, { trackId: 'desc' }],
      take,
      include: { track: true },
    });
    return rows.map((row) => ({
      track: row.track,
      lastPlayedAt: row.lastPlayedAt,
      playCount: row.playCount,
    }));
  }
}
