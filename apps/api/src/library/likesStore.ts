import type { PrismaClient } from '@souniqo/database';
import type { TrackRow } from '../catalog/trackStore.js';
import type { TimeCursor } from './timeCursor.js';

export interface LikeRow {
  track: TrackRow;
  likedAt: Date;
}

/** What the likes need from the database. */
export interface LikesStore {
  trackExists(trackId: string): Promise<boolean>;
  /** Likes the song. A second like changes nothing (the first time is kept). */
  add(userId: string, trackId: string, at: Date): Promise<void>;
  /** Removes the like; fine if there was none. */
  remove(userId: string, trackId: string): Promise<void>;
  /** Liked songs, newest first, starting after `after`. */
  page(
    userId: string,
    after: TimeCursor | undefined,
    take: number,
  ): Promise<LikeRow[]>;
  /** Which of these songs this person has liked. */
  likedAmong(userId: string, trackIds: readonly string[]): Promise<string[]>;
}

type LikesClient = Pick<PrismaClient, 'track' | 'userTrackLike'>;

/** Every query names the user: there is no way to read or change another person's likes. */
export class PrismaLikesStore implements LikesStore {
  constructor(private readonly prisma: LikesClient) {}

  async trackExists(trackId: string): Promise<boolean> {
    const found = await this.prisma.track.findUnique({
      where: { id: trackId },
      select: { id: true },
    });
    return found !== null;
  }

  async add(userId: string, trackId: string, at: Date): Promise<void> {
    await this.prisma.userTrackLike.createMany({
      data: [{ userId, trackId, createdAt: at }],
      skipDuplicates: true,
    });
  }

  async remove(userId: string, trackId: string): Promise<void> {
    await this.prisma.userTrackLike.deleteMany({ where: { userId, trackId } });
  }

  async page(
    userId: string,
    after: TimeCursor | undefined,
    take: number,
  ): Promise<LikeRow[]> {
    const rows = await this.prisma.userTrackLike.findMany({
      where: {
        userId,
        ...(after === undefined
          ? {}
          : {
              OR: [
                { createdAt: { lt: after.at } },
                { createdAt: after.at, trackId: { lt: after.trackId } },
              ],
            }),
      },
      orderBy: [{ createdAt: 'desc' }, { trackId: 'desc' }],
      take,
      include: { track: true },
    });
    return rows.map((row) => ({ track: row.track, likedAt: row.createdAt }));
  }

  async likedAmong(
    userId: string,
    trackIds: readonly string[],
  ): Promise<string[]> {
    const rows = await this.prisma.userTrackLike.findMany({
      where: { userId, trackId: { in: [...trackIds] } },
      select: { trackId: true },
    });
    return rows.map((row) => row.trackId);
  }
}
