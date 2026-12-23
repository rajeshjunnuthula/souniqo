import type {
  AddPlaylistTrackResponse,
  LibraryPageQuery,
  PlaylistDetail,
  PlaylistSummary,
} from '@souniqo/contracts';
import { invalidCursor, trackNotFound } from '../catalog/catalogErrors.js';
import { withStorage } from '../common/storage.js';
import { toLibraryTrack } from './libraryTrack.js';
import { pageSizePlusOne, shownPageSize } from './paging.js';
import { toPlaylistSummary } from './playlistMapper.js';
import {
  playlistFull,
  playlistLimitReached,
  playlistNotFound,
  songNotInPlaylist,
} from './playlistErrors.js';
import type { PlaylistsStore } from './playlistsStore.js';
import {
  decodePositionCursor,
  encodePositionCursor,
} from './positionCursor.js';

export interface PlaylistsDeps {
  store: PlaylistsStore;
  /** Milliseconds since 1970. */
  clock: () => number;
}

/** The signed-in person's playlists. Every method takes the user from the login and never from the request. */
export class PlaylistsService {
  constructor(private readonly deps: PlaylistsDeps) {}

  private now(): Date {
    return new Date(this.deps.clock());
  }

  async list(userId: string): Promise<PlaylistSummary[]> {
    const rows = await withStorage(() => this.deps.store.list(userId));
    return rows.map(toPlaylistSummary);
  }

  async create(userId: string, name: string): Promise<PlaylistSummary> {
    const outcome = await withStorage(() =>
      this.deps.store.create(userId, name, this.now()),
    );
    if (outcome.kind === 'limitReached') {
      throw playlistLimitReached();
    }
    return toPlaylistSummary(outcome.summary);
  }

  async detail(
    userId: string,
    playlistId: string,
    query: LibraryPageQuery,
  ): Promise<PlaylistDetail> {
    const after = this.afterPosition(query.cursor);
    const page = await withStorage(() =>
      this.deps.store.page(userId, playlistId, after, pageSizePlusOne),
    );
    if (page === undefined) {
      throw playlistNotFound();
    }
    const shown = page.rows.slice(0, shownPageSize);
    const last = shown.at(-1);
    return {
      playlist: toPlaylistSummary(page.summary),
      tracks: shown.map((row) => toLibraryTrack(row.track)),
      nextCursor:
        page.rows.length > shownPageSize && last !== undefined
          ? encodePositionCursor(last.position)
          : null,
    };
  }

  async rename(
    userId: string,
    playlistId: string,
    name: string,
  ): Promise<PlaylistSummary> {
    const row = await withStorage(() =>
      this.deps.store.rename(userId, playlistId, name, this.now()),
    );
    if (row === undefined) {
      throw playlistNotFound();
    }
    return toPlaylistSummary(row);
  }

  async remove(userId: string, playlistId: string): Promise<void> {
    const removed = await withStorage(() =>
      this.deps.store.delete(userId, playlistId),
    );
    if (!removed) {
      throw playlistNotFound();
    }
  }

  async addTrack(
    userId: string,
    playlistId: string,
    trackId: string,
  ): Promise<AddPlaylistTrackResponse['data']> {
    const outcome = await withStorage(() =>
      this.deps.store.addTrack(userId, playlistId, trackId, this.now()),
    );
    switch (outcome.kind) {
      case 'notFound':
        throw playlistNotFound();
      case 'noSuchTrack':
        throw trackNotFound();
      case 'limitReached':
        throw playlistFull();
      case 'done':
        return {
          playlist: toPlaylistSummary(outcome.summary),
          added: outcome.added,
        };
    }
  }

  async removeTrack(
    userId: string,
    playlistId: string,
    trackId: string,
  ): Promise<PlaylistSummary> {
    const outcome = await withStorage(() =>
      this.deps.store.removeTrack(userId, playlistId, trackId, this.now()),
    );
    if (outcome.kind === 'notFound') {
      throw playlistNotFound();
    }
    return toPlaylistSummary(outcome.summary);
  }

  async moveTrack(
    userId: string,
    playlistId: string,
    trackId: string,
    position: number,
  ): Promise<PlaylistSummary> {
    const outcome = await withStorage(() =>
      this.deps.store.moveTrack(
        userId,
        playlistId,
        trackId,
        position,
        this.now(),
      ),
    );
    switch (outcome.kind) {
      case 'notFound':
        throw playlistNotFound();
      case 'notInPlaylist':
        throw songNotInPlaylist();
      case 'done':
        return toPlaylistSummary(outcome.summary);
    }
  }

  private afterPosition(cursor: string | undefined): number | undefined {
    if (cursor === undefined) {
      return undefined;
    }
    const position = decodePositionCursor(cursor);
    if (position === undefined) {
      throw invalidCursor();
    }
    return position;
  }
}
