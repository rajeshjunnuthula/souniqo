import type { PrismaClient } from '@souniqo/database';
import { recommendationSettings } from './recommendationSettings.js';
import type { TasteSignal } from './taste.js';

/** What recommendations need from the database. Everything is scoped to one person. */
export interface RecommendationStore {
  /** What the person did lately, from their likes, playlists and playback events. */
  signals(userId: string, eventsSince: Date): Promise<TasteSignal[]>;
  /** Of these songs, the ones not to recommend: theirs already, just played, or unplayable. */
  excludedAmong(
    userId: string,
    trackIds: readonly string[],
    playedSince: Date,
  ): Promise<Set<string>>;
}

type StoreClient = Pick<
  PrismaClient,
  | 'userTrackLike'
  | 'playlistTrack'
  | 'playbackEvent'
  | 'userTrackPlay'
  | 'track'
>;

const songFields = { select: { artistName: true, genre: true } } as const;

export class PrismaRecommendationStore implements RecommendationStore {
  constructor(private readonly prisma: StoreClient) {}

  async signals(userId: string, eventsSince: Date): Promise<TasteSignal[]> {
    const { maxEvents, maxLibraryRows, earlySkipMs } = recommendationSettings;
    const [likes, playlistSongs, events] = await Promise.all([
      this.prisma.userTrackLike.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: maxLibraryRows,
        select: { trackId: true, createdAt: true, track: songFields },
      }),
      this.prisma.playlistTrack.findMany({
        where: { playlist: { ownerId: userId } },
        orderBy: { createdAt: 'desc' },
        take: maxLibraryRows,
        select: { trackId: true, createdAt: true, track: songFields },
      }),
      this.prisma.playbackEvent.findMany({
        where: {
          userId,
          occurredAt: { gte: eventsSince },
          OR: [
            { type: 'started' },
            { outcome: 'completed' },
            { outcome: 'skipped', listenedMs: { lt: earlySkipMs } },
          ],
        },
        orderBy: { occurredAt: 'desc' },
        take: maxEvents,
        select: {
          trackId: true,
          occurredAt: true,
          type: true,
          outcome: true,
          track: songFields,
        },
      }),
    ]);
    return [
      ...likes.map((row): TasteSignal => ({
        kind: 'liked',
        at: row.createdAt,
        trackId: row.trackId,
        ...row.track,
      })),
      ...playlistSongs.map((row): TasteSignal => ({
        kind: 'inPlaylist',
        at: row.createdAt,
        trackId: row.trackId,
        ...row.track,
      })),
      ...events.map((row): TasteSignal => ({
        kind: eventKind(row),
        at: row.occurredAt,
        trackId: row.trackId,
        ...row.track,
      })),
    ];
  }

  async excludedAmong(
    userId: string,
    trackIds: readonly string[],
    playedSince: Date,
  ): Promise<Set<string>> {
    const trackId = { in: [...trackIds] };
    const [liked, inPlaylists, played, unplayable] = await Promise.all([
      this.prisma.userTrackLike.findMany({
        where: { userId, trackId },
        select: { trackId: true },
      }),
      this.prisma.playlistTrack.findMany({
        where: { trackId, playlist: { ownerId: userId } },
        select: { trackId: true },
      }),
      this.prisma.userTrackPlay.findMany({
        where: { userId, trackId, lastPlayedAt: { gte: playedSince } },
        select: { trackId: true },
      }),
      this.prisma.track.findMany({
        where: { id: trackId, isStreamable: false },
        select: { id: true },
      }),
    ]);
    return new Set([
      ...[...liked, ...inPlaylists, ...played].map((row) => row.trackId),
      ...unplayable.map((row) => row.id),
    ]);
  }
}

/** The query only returns starts, completions and early skips. */
function eventKind(row: {
  type: 'started' | 'ended';
  outcome: string | null;
}): 'started' | 'completed' | 'skippedEarly' {
  if (row.type === 'started') {
    return 'started';
  }
  return row.outcome === 'completed' ? 'completed' : 'skippedEarly';
}
