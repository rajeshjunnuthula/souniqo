import type { PlaylistSummary } from '@souniqo/contracts';
import type { LibraryApi } from '../api/libraryApi';
import { describeChangeFailure } from './changeFailure';

/** What the sidebar, the Library page and the "add to playlist" menu show. */
export type PlaylistsState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; playlists: readonly PlaylistSummary[] }
  | { status: 'error'; message: string };

export type CreateResult =
  | { kind: 'created'; playlist: PlaylistSummary }
  | { kind: 'failed'; message: string };

export type RenameResult =
  | { kind: 'renamed'; playlist: PlaylistSummary }
  | { kind: 'failed'; message: string };

export type DeleteResult =
  { kind: 'deleted' } | { kind: 'failed'; message: string };

export type AddResult =
  | { kind: 'added'; playlist: PlaylistSummary }
  | { kind: 'alreadyThere'; playlist: PlaylistSummary }
  | { kind: 'failed'; message: string };

type Api = Pick<
  LibraryApi,
  | 'playlists'
  | 'createPlaylist'
  | 'renamePlaylist'
  | 'deletePlaylist'
  | 'addToPlaylist'
>;

/** Most recently changed first, which is how the server sends them. */
function newestFirst(playlists: readonly PlaylistSummary[]): PlaylistSummary[] {
  return [...playlists].sort(
    (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
  );
}

/**
 * The person's playlists, kept in one place so the sidebar, the Library page and the menus agree.
 * No React in here: the page subscribes. Nothing is changed on screen until the server has agreed,
 * except that a playlist the server confirms replaces the old copy of itself straight away.
 */
export class PlaylistsStore {
  private state: PlaylistsState = { status: 'idle' };
  private readonly listeners = new Set<() => void>();
  private generation = 0;

  constructor(private readonly api: Api) {}

  getSnapshot = (): PlaylistsState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Loads the list, unless it is already loaded or loading. A failed load is tried again by the next call. */
  load(): void {
    if (this.state.status === 'loading' || this.state.status === 'ready') {
      return;
    }
    void this.fetchAll();
  }

  /** Asks the server again (after a failure, or when something may have changed elsewhere). */
  reload(): void {
    if (this.state.status !== 'loading') {
      void this.fetchAll();
    }
  }

  async create(name: string): Promise<CreateResult> {
    const generation = this.generation;
    try {
      const playlist = await this.api.createPlaylist(name);
      if (generation === this.generation) {
        this.replaceWith(playlist);
      }
      return { kind: 'created', playlist };
    } catch (error) {
      return { kind: 'failed', message: describeChangeFailure(error) };
    }
  }

  async rename(playlistId: string, name: string): Promise<RenameResult> {
    const generation = this.generation;
    try {
      const playlist = await this.api.renamePlaylist(playlistId, name);
      if (generation === this.generation) {
        this.replaceWith(playlist);
      }
      return { kind: 'renamed', playlist };
    } catch (error) {
      return { kind: 'failed', message: describeChangeFailure(error) };
    }
  }

  async remove(playlistId: string): Promise<DeleteResult> {
    const generation = this.generation;
    try {
      await this.api.deletePlaylist(playlistId);
      if (generation === this.generation) {
        this.drop(playlistId);
      }
      return { kind: 'deleted' };
    } catch (error) {
      return { kind: 'failed', message: describeChangeFailure(error) };
    }
  }

  async addTrack(playlistId: string, trackId: string): Promise<AddResult> {
    const generation = this.generation;
    try {
      const { playlist, added } = await this.api.addToPlaylist(
        playlistId,
        trackId,
      );
      if (generation === this.generation) {
        this.replaceWith(playlist);
      }
      return { kind: added ? 'added' : 'alreadyThere', playlist };
    } catch (error) {
      return { kind: 'failed', message: describeChangeFailure(error) };
    }
  }

  /** A newer copy of a playlist (after the page moved or removed a song): it replaces the old one in the list. */
  update(playlist: PlaylistSummary): void {
    this.replaceWith(playlist);
  }

  /** Forgets everything (when the listener logs out). */
  reset(): void {
    this.generation += 1;
    this.publish({ status: 'idle' });
  }

  private async fetchAll(): Promise<void> {
    const generation = this.generation;
    // A list that is already showing stays on screen while it is refreshed, so nothing flickers.
    if (this.state.status !== 'ready') {
      this.publish({ status: 'loading' });
    }
    try {
      const playlists = await this.api.playlists();
      if (generation === this.generation) {
        this.publish({ status: 'ready', playlists: newestFirst(playlists) });
      }
    } catch (error) {
      // A failed refresh of a list that is showing keeps showing it.
      if (generation === this.generation && this.state.status !== 'ready') {
        this.publish({
          status: 'error',
          message: describeChangeFailure(error),
        });
      }
    }
  }

  private replaceWith(playlist: PlaylistSummary): void {
    if (this.state.status !== 'ready') {
      return;
    }
    const others = this.state.playlists.filter(
      (item) => item.id !== playlist.id,
    );
    this.publish({
      status: 'ready',
      playlists: newestFirst([playlist, ...others]),
    });
  }

  private drop(playlistId: string): void {
    if (this.state.status !== 'ready') {
      return;
    }
    this.publish({
      status: 'ready',
      playlists: this.state.playlists.filter((item) => item.id !== playlistId),
    });
  }

  private publish(state: PlaylistsState): void {
    this.state = state;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
