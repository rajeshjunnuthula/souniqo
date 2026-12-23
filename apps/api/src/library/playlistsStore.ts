import type { PrismaClient } from '@souniqo/database';
import type { TrackRow } from '../catalog/trackStore.js';

/** A playlist with the totals its list and header show. */
export interface PlaylistSummaryRow {
  id: string;
  name: string;
  updatedAt: Date;
  trackCount: number;
  durationMs: number;
  /** Covers of its first songs that have one, in playlist order, at most four. */
  coverUrls: string[];
}

export interface PlaylistTrackRow {
  position: number;
  track: TrackRow;
}

export interface PlaylistPage {
  summary: PlaylistSummaryRow;
  rows: PlaylistTrackRow[];
}

export type CreateOutcome =
  { kind: 'limitReached' } | { kind: 'created'; summary: PlaylistSummaryRow };

export type AddOutcome =
  | { kind: 'notFound' }
  | { kind: 'noSuchTrack' }
  | { kind: 'limitReached' }
  | { kind: 'done'; added: boolean; summary: PlaylistSummaryRow };

export type RemoveOutcome =
  { kind: 'notFound' } | { kind: 'done'; summary: PlaylistSummaryRow };

export type MoveOutcome =
  | { kind: 'notFound' }
  | { kind: 'notInPlaylist' }
  | { kind: 'done'; summary: PlaylistSummaryRow };

/**
 * What the playlists need from the database. Every method takes the owner and finds playlists only
 * among that person's own: someone else's playlist is simply "not found".
 */
export interface PlaylistsStore {
  list(ownerId: string): Promise<PlaylistSummaryRow[]>;
  create(ownerId: string, name: string, at: Date): Promise<CreateOutcome>;
  /** One page of songs after `afterPosition`, or undefined if the playlist is not the owner's. */
  page(
    ownerId: string,
    playlistId: string,
    afterPosition: number | undefined,
    take: number,
  ): Promise<PlaylistPage | undefined>;
  rename(
    ownerId: string,
    playlistId: string,
    name: string,
    at: Date,
  ): Promise<PlaylistSummaryRow | undefined>;
  delete(ownerId: string, playlistId: string): Promise<boolean>;
  addTrack(
    ownerId: string,
    playlistId: string,
    trackId: string,
    at: Date,
  ): Promise<AddOutcome>;
  removeTrack(
    ownerId: string,
    playlistId: string,
    trackId: string,
    at: Date,
  ): Promise<RemoveOutcome>;
  moveTrack(
    ownerId: string,
    playlistId: string,
    trackId: string,
    position: number,
    at: Date,
  ): Promise<MoveOutcome>;
}

export interface PlaylistLimits {
  maxPlaylists: number;
  maxTracks: number;
}

type Client = Pick<
  PrismaClient,
  '$transaction' | '$queryRaw' | '$executeRaw' | 'playlist' | 'playlistTrack'
>;
/** The same calls, inside a transaction. */
type Queryable = Pick<
  PrismaClient,
  '$queryRaw' | '$executeRaw' | 'playlist' | 'playlistTrack' | 'track'
>;

interface SummaryRow {
  id: string;
  name: string;
  updatedAt: Date;
  trackCount: number;
  /** A sum can be larger than a 32-bit number, so Postgres sends it as a bigint. */
  durationMs: bigint | number;
  coverUrls: string[];
}

function toSummary(row: SummaryRow): PlaylistSummaryRow {
  return {
    id: row.id,
    name: row.name,
    updatedAt: row.updatedAt,
    trackCount: row.trackCount,
    durationMs: Number(row.durationMs),
    coverUrls: row.coverUrls,
  };
}

/**
 * The summaries of one person's playlists (or of one of them), most recently changed first.
 * The owner is part of the query, so there is no way to ask about someone else's.
 */
async function summaries(
  db: Pick<Queryable, '$queryRaw'>,
  ownerId: string,
  playlistId: string | null,
  coverCount: number,
): Promise<PlaylistSummaryRow[]> {
  const rows = await db.$queryRaw<SummaryRow[]>`
    SELECT p."id", p."name", p."updatedAt",
           totals."trackCount", totals."durationMs", covers."coverUrls"
    FROM "playlists" p
    CROSS JOIN LATERAL (
      SELECT count(*)::int AS "trackCount",
             COALESCE(sum(t."durationMs"), 0)::bigint AS "durationMs"
      FROM "playlistTracks" pt JOIN "tracks" t ON t."id" = pt."trackId"
      WHERE pt."playlistId" = p."id"
    ) totals
    CROSS JOIN LATERAL (
      SELECT COALESCE(array_agg(c."artworkUrl" ORDER BY c."position"), ARRAY[]::text[]) AS "coverUrls"
      FROM (
        SELECT t."artworkUrl", pt."position"
        FROM "playlistTracks" pt JOIN "tracks" t ON t."id" = pt."trackId"
        WHERE pt."playlistId" = p."id" AND t."artworkUrl" IS NOT NULL
        ORDER BY pt."position"
        LIMIT ${coverCount}::int
      ) c
    ) covers
    WHERE p."ownerId" = ${ownerId}::uuid
      AND (${playlistId}::uuid IS NULL OR p."id" = ${playlistId}::uuid)
    ORDER BY p."updatedAt" DESC, p."id" DESC`;
  return rows.map(toSummary);
}

async function oneSummary(
  db: Pick<Queryable, '$queryRaw'>,
  ownerId: string,
  playlistId: string,
  coverCount: number,
): Promise<PlaylistSummaryRow | undefined> {
  const [row] = await summaries(db, ownerId, playlistId, coverCount);
  return row;
}

/**
 * Locks the playlist for the rest of the transaction, if it is this owner's. Changes to the same
 * playlist then queue up one behind the other. Returns false when it is not theirs (or not there).
 */
async function lockPlaylist(
  db: Pick<Queryable, '$queryRaw'>,
  ownerId: string,
  playlistId: string,
): Promise<boolean> {
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "playlists"
    WHERE "id" = ${playlistId}::uuid AND "ownerId" = ${ownerId}::uuid
    FOR UPDATE`;
  return rows.length > 0;
}

export class PrismaPlaylistsStore implements PlaylistsStore {
  constructor(
    private readonly prisma: Client,
    private readonly limits: PlaylistLimits,
    private readonly coverCount: number,
  ) {}

  list(ownerId: string): Promise<PlaylistSummaryRow[]> {
    return summaries(this.prisma, ownerId, null, this.coverCount);
  }

  async create(
    ownerId: string,
    name: string,
    at: Date,
  ): Promise<CreateOutcome> {
    return this.prisma.$transaction(async (tx): Promise<CreateOutcome> => {
      // Creators for the same person queue here, so two at once cannot both take the last slot.
      // (NO KEY UPDATE does not get in the way of logging in, which only reads the user.)
      await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${ownerId}::uuid FOR NO KEY UPDATE`;
      const owned = await tx.playlist.count({ where: { ownerId } });
      if (owned >= this.limits.maxPlaylists) {
        return { kind: 'limitReached' };
      }
      const created = await tx.playlist.create({
        data: { ownerId, name, createdAt: at, updatedAt: at },
        select: { id: true },
      });
      const summary = await oneSummary(
        tx,
        ownerId,
        created.id,
        this.coverCount,
      );
      if (summary === undefined) {
        throw new Error('A playlist that was just created could not be read.');
      }
      return { kind: 'created', summary };
    });
  }

  async page(
    ownerId: string,
    playlistId: string,
    afterPosition: number | undefined,
    take: number,
  ): Promise<PlaylistPage | undefined> {
    const summary = await oneSummary(
      this.prisma,
      ownerId,
      playlistId,
      this.coverCount,
    );
    if (summary === undefined) {
      return undefined;
    }
    const entries = await this.prisma.playlistTrack.findMany({
      where: {
        playlistId,
        ...(afterPosition === undefined
          ? {}
          : { position: { gt: afterPosition } }),
      },
      orderBy: { position: 'asc' },
      take,
      include: { track: true },
    });
    return {
      summary,
      rows: entries.map((entry) => ({
        position: entry.position,
        track: entry.track,
      })),
    };
  }

  async rename(
    ownerId: string,
    playlistId: string,
    name: string,
    at: Date,
  ): Promise<PlaylistSummaryRow | undefined> {
    const changed = await this.prisma.playlist.updateMany({
      where: { id: playlistId, ownerId },
      data: { name, updatedAt: at },
    });
    if (changed.count === 0) {
      return undefined;
    }
    return oneSummary(this.prisma, ownerId, playlistId, this.coverCount);
  }

  async delete(ownerId: string, playlistId: string): Promise<boolean> {
    const removed = await this.prisma.playlist.deleteMany({
      where: { id: playlistId, ownerId },
    });
    return removed.count > 0;
  }

  async addTrack(
    ownerId: string,
    playlistId: string,
    trackId: string,
    at: Date,
  ): Promise<AddOutcome> {
    return this.prisma.$transaction(async (tx): Promise<AddOutcome> => {
      if (!(await lockPlaylist(tx, ownerId, playlistId))) {
        return { kind: 'notFound' };
      }
      const song = await tx.playlistTrack.findUnique({
        where: { playlistId_trackId: { playlistId, trackId } },
        select: { position: true },
      });
      const exists = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "tracks" WHERE "id" = ${trackId}::uuid`;
      if (exists.length === 0) {
        return { kind: 'noSuchTrack' };
      }
      if (song === null) {
        const count = await tx.playlistTrack.count({ where: { playlistId } });
        if (count >= this.limits.maxTracks) {
          return { kind: 'limitReached' };
        }
        // Positions are 0, 1, 2, ... so the next free one is the current count.
        await tx.playlistTrack.create({
          data: { playlistId, trackId, position: count, createdAt: at },
        });
        await tx.playlist.update({
          where: { id: playlistId },
          data: { updatedAt: at },
        });
      }
      const summary = await oneSummary(
        tx,
        ownerId,
        playlistId,
        this.coverCount,
      );
      if (summary === undefined) {
        throw new Error('A locked playlist could not be read.');
      }
      return { kind: 'done', added: song === null, summary };
    });
  }

  async removeTrack(
    ownerId: string,
    playlistId: string,
    trackId: string,
    at: Date,
  ): Promise<RemoveOutcome> {
    return this.prisma.$transaction(async (tx): Promise<RemoveOutcome> => {
      if (!(await lockPlaylist(tx, ownerId, playlistId))) {
        return { kind: 'notFound' };
      }
      const gone = await tx.$queryRaw<{ position: number }[]>`
        DELETE FROM "playlistTracks"
        WHERE "playlistId" = ${playlistId}::uuid AND "trackId" = ${trackId}::uuid
        RETURNING "position"`;
      const removed = gone[0];
      if (removed !== undefined) {
        // Close the gap, so positions stay 0, 1, 2, ... (the position rule is checked at the end).
        await tx.$executeRaw`
          UPDATE "playlistTracks" SET "position" = "position" - 1
          WHERE "playlistId" = ${playlistId}::uuid AND "position" > ${removed.position}::int`;
        await tx.playlist.update({
          where: { id: playlistId },
          data: { updatedAt: at },
        });
      }
      const summary = await oneSummary(
        tx,
        ownerId,
        playlistId,
        this.coverCount,
      );
      if (summary === undefined) {
        throw new Error('A locked playlist could not be read.');
      }
      return { kind: 'done', summary };
    });
  }

  async moveTrack(
    ownerId: string,
    playlistId: string,
    trackId: string,
    position: number,
    at: Date,
  ): Promise<MoveOutcome> {
    return this.prisma.$transaction(async (tx): Promise<MoveOutcome> => {
      if (!(await lockPlaylist(tx, ownerId, playlistId))) {
        return { kind: 'notFound' };
      }
      const current = await tx.playlistTrack.findUnique({
        where: { playlistId_trackId: { playlistId, trackId } },
        select: { position: true },
      });
      if (current === null) {
        return { kind: 'notInPlaylist' };
      }
      const count = await tx.playlistTrack.count({ where: { playlistId } });
      // A place past the end means "the end" (the list may have got shorter since it was shown).
      const target = Math.min(position, count - 1);
      if (target !== current.position) {
        // One statement renumbers just the songs between the two places. For a moment two songs share
        // a number; the position rule is only checked when the transaction ends.
        await tx.$executeRaw`
          UPDATE "playlistTracks" SET "position" = CASE
              WHEN "trackId" = ${trackId}::uuid THEN ${target}::int
              WHEN ${target}::int < ${current.position}::int THEN "position" + 1
              ELSE "position" - 1
            END
          WHERE "playlistId" = ${playlistId}::uuid
            AND "position" BETWEEN LEAST(${target}::int, ${current.position}::int)
              AND GREATEST(${target}::int, ${current.position}::int)`;
        await tx.playlist.update({
          where: { id: playlistId },
          data: { updatedAt: at },
        });
      }
      const summary = await oneSummary(
        tx,
        ownerId,
        playlistId,
        this.coverCount,
      );
      if (summary === undefined) {
        throw new Error('A locked playlist could not be read.');
      }
      return { kind: 'done', summary };
    });
  }
}
