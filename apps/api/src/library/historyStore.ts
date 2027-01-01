import type { PrismaClient } from '@souniqo/database';
import type { TrackRow } from '../catalog/trackStore.js';
import type { TimeCursor } from './timeCursor.js';

export interface HistoryRow {
  track: TrackRow;
  lastPlayedAt: Date;
  playCount: number;
}

/** What "recently played" needs from the database. */
export interface HistoryStore {
  /** Songs, most recently played first, starting after `after`. */
  page(
    userId: string,
    after: TimeCursor | undefined,
    take: number,
  ): Promise<HistoryRow[]>;
}

type HistoryClient = Pick<PrismaClient, 'userTrackPlay'>;

export class PrismaHistoryStore implements HistoryStore {
  constructor(private readonly prisma: HistoryClient) {}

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
