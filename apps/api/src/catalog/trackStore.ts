import type { PrismaClient, Track as TrackRow } from '@souniqo/database';
import type { ProviderTrack } from '../musicProviders/musicProvider.js';

export type { TrackRow };

/** Where the catalog keeps the tracks it has shown. */
export interface TrackStore {
  /**
   * Saves what is new and refreshes what changed, and returns the rows (unique, in the order
   * first seen). A track we have never stored and that cannot be played is not saved.
   */
  saveAll(tracks: readonly ProviderTrack[]): Promise<TrackRow[]>;
  findById(id: string): Promise<TrackRow | undefined>;
  /** Replaces a row's details with fresh ones from the provider. */
  refresh(id: string, track: ProviderTrack): Promise<TrackRow>;
  /** Remembers that a track cannot be played, so nobody keeps asking for it. */
  markUnplayable(id: string): Promise<TrackRow>;
}

export function isMetadataStale(
  row: Pick<TrackRow, 'metadataUpdatedAt'>,
  nowMs: number,
  refreshAfterMs: number,
): boolean {
  return nowMs - row.metadataUpdatedAt.getTime() >= refreshAfterMs;
}

type StoreClient = Pick<PrismaClient, 'track' | '$transaction'>;

/** The columns that come from the provider, as plain values that fit both an insert and an update. */
function detailsOf(track: ProviderTrack, updatedAt: Date) {
  return {
    title: track.title,
    artistName: track.artistName,
    albumName: track.albumName,
    artworkUrl: track.artworkUrl,
    durationMs: track.durationMs,
    genre: track.genre,
    isStreamable: track.isStreamable,
    metadataUpdatedAt: updatedAt,
  };
}

function uniqueByProviderId(tracks: readonly ProviderTrack[]): ProviderTrack[] {
  const seen = new Set<string>();
  const unique: ProviderTrack[] = [];
  for (const track of tracks) {
    if (!seen.has(track.providerTrackId)) {
      seen.add(track.providerTrackId);
      unique.push(track);
    }
  }
  return unique;
}

/**
 * Lists saved at the same time overlap. Writing in one agreed order means two of them can wait for
 * each other's rows, but never both at once (a deadlock).
 */
function inWriteOrder(tracks: readonly ProviderTrack[]): ProviderTrack[] {
  return [...tracks].sort((a, b) =>
    a.providerTrackId < b.providerTrackId ? -1 : 1,
  );
}

export class PrismaTrackStore implements TrackStore {
  constructor(
    private readonly prisma: StoreClient,
    private readonly now: () => number,
    private readonly refreshAfterMs: number,
  ) {}

  async saveAll(tracks: readonly ProviderTrack[]): Promise<TrackRow[]> {
    const unique = uniqueByProviderId(tracks);
    const [first] = unique;
    if (first === undefined) {
      return [];
    }
    const provider = first.provider;
    const rows = new Map<string, TrackRow>();
    const readExisting = async (ids: string[]): Promise<void> => {
      const found = await this.prisma.track.findMany({
        where: { provider, providerTrackId: { in: ids } },
      });
      for (const row of found) {
        rows.set(row.providerTrackId, row);
      }
    };

    await readExisting(unique.map((track) => track.providerTrackId));
    const existingIds = new Set(rows.keys());

    const updatedAt = new Date(this.now());
    const toInsert = unique.filter(
      (track) => !rows.has(track.providerTrackId) && track.isStreamable,
    );
    if (toInsert.length > 0) {
      const inserted = await this.prisma.track.createManyAndReturn({
        data: inWriteOrder(toInsert).map((track) => ({
          provider: track.provider,
          providerTrackId: track.providerTrackId,
          ...detailsOf(track, updatedAt),
        })),
        skipDuplicates: true,
      });
      for (const row of inserted) {
        rows.set(row.providerTrackId, row);
      }
      // Someone else may have inserted the same track a moment ago: pick those up too.
      const raced = toInsert
        .map((track) => track.providerTrackId)
        .filter((id) => !rows.has(id));
      if (raced.length > 0) {
        await readExisting(raced);
      }
    }

    const changed = unique.filter((track) => {
      const row = rows.get(track.providerTrackId);
      return (
        row !== undefined &&
        existingIds.has(track.providerTrackId) &&
        (row.isStreamable !== track.isStreamable ||
          isMetadataStale(row, updatedAt.getTime(), this.refreshAfterMs))
      );
    });
    if (changed.length > 0) {
      const updated = await this.prisma.$transaction(
        inWriteOrder(changed).flatMap((track) => {
          const row = rows.get(track.providerTrackId);
          return row === undefined
            ? []
            : [
                this.prisma.track.update({
                  where: { id: row.id },
                  data: detailsOf(track, updatedAt),
                }),
              ];
        }),
      );
      for (const row of updated) {
        rows.set(row.providerTrackId, row);
      }
    }

    return unique.flatMap((track) => {
      const row = rows.get(track.providerTrackId);
      return row === undefined ? [] : [row];
    });
  }

  async findById(id: string): Promise<TrackRow | undefined> {
    const row = await this.prisma.track.findUnique({ where: { id } });
    return row ?? undefined;
  }

  refresh(id: string, track: ProviderTrack): Promise<TrackRow> {
    return this.prisma.track.update({
      where: { id },
      data: detailsOf(track, new Date(this.now())),
    });
  }

  markUnplayable(id: string): Promise<TrackRow> {
    return this.prisma.track.update({
      where: { id },
      data: { isStreamable: false, metadataUpdatedAt: new Date(this.now()) },
    });
  }
}
