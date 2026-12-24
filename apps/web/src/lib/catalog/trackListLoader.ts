import { isAbortError } from '../api/apiError';
import { describeLoadFailure } from './loadFailure';

/** What a list of tracks on a page is doing. One state, so it can never be loading and failed at once. */
/** One song in a list: anything with an id (a catalog song, a library song, a recently played song). */
export interface ListItem {
  id: string;
}

export type TrackListState<Item extends ListItem = ListItem> =
  | { status: 'loading' }
  | {
      status: 'ready';
      tracks: readonly Item[];
      /** Where the next page starts, or null at the end. */
      nextCursor: string | null;
      isLoadingMore: boolean;
      /** Why the last "Load more" failed. The tracks already shown stay. */
      moreMessage: string | undefined;
    }
  | { status: 'error'; message: string };

export const loadingState: TrackListState<never> = { status: 'loading' };

/** Fetches one page. `cursor` is undefined for the first page. Must reject with an abort error when `signal` aborts. */
/** One page of a list, whatever the list is. */
export interface Page<Item extends ListItem> {
  tracks: readonly Item[];
  nextCursor: string | null;
}

export type LoadPage<Item extends ListItem = ListItem> = (
  cursor: string | undefined,
  signal: AbortSignal,
) => Promise<Page<Item>>;

/** `more` added after `existing`, leaving out tracks already there (pages can overlap when the ranking moves). */
export function mergeTracks<Item extends ListItem>(
  existing: readonly Item[],
  more: readonly Item[],
): Item[] {
  const seen = new Set(existing.map((track) => track.id));
  const merged = [...existing];
  for (const track of more) {
    if (!seen.has(track.id)) {
      seen.add(track.id);
      merged.push(track);
    }
  }
  return merged;
}

/**
 * Loads a list of tracks a page at a time. No React in here: a hook subscribes to it.
 * Dropping it (dispose) cancels whatever is loading, so a newer search never meets an older answer.
 */
export class TrackListLoader<Item extends ListItem = ListItem> {
  private state: TrackListState<Item> = loadingState;
  private readonly listeners = new Set<() => void>();
  private pending: AbortController | undefined;
  /** Bumped by every new request and by dispose, so a late answer can tell it is stale. */
  private generation = 0;

  constructor(private readonly loadPage: LoadPage<Item>) {}

  getSnapshot = (): TrackListState<Item> => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Loads the first page. */
  start(): void {
    this.set(loadingState);
    void this.fetchPage(undefined, (page) => ({
      status: 'ready',
      tracks: mergeTracks([], page.tracks),
      nextCursor: page.nextCursor,
      isLoadingMore: false,
      moreMessage: undefined,
    }));
  }

  /** Tries the first page again after it failed. */
  retry(): void {
    if (this.state.status === 'error') {
      this.start();
    }
  }

  /** Loads the next page and adds it to the list. */
  loadMore(): void {
    const current = this.state;
    if (
      current.status !== 'ready' ||
      current.nextCursor === null ||
      current.isLoadingMore
    ) {
      return;
    }
    this.set({ ...current, isLoadingMore: true, moreMessage: undefined });
    void this.fetchPage(
      current.nextCursor,
      (page) => ({
        status: 'ready',
        tracks: mergeTracks(current.tracks, page.tracks),
        nextCursor: page.nextCursor,
        isLoadingMore: false,
        moreMessage: undefined,
      }),
      (message) => ({ ...current, isLoadingMore: false, moreMessage: message }),
    );
  }

  /**
   * Changes the songs already shown without asking the server, for an edit the page has just made
   * (a song removed or moved). Does nothing unless the list has loaded.
   */
  edit(change: (tracks: readonly Item[]) => readonly Item[]): void {
    const current = this.state;
    if (current.status === 'ready') {
      this.set({ ...current, tracks: change(current.tracks) });
    }
  }

  /** Cancels any request and stops telling listeners anything. */
  dispose(): void {
    this.generation += 1;
    this.pending?.abort();
    this.pending = undefined;
    this.listeners.clear();
  }

  private async fetchPage(
    cursor: string | undefined,
    onPage: (page: Page<Item>) => TrackListState<Item>,
    onFailure: (message: string) => TrackListState<Item> = (message) => ({
      status: 'error',
      message,
    }),
  ): Promise<void> {
    this.generation += 1;
    const generation = this.generation;
    this.pending?.abort();
    const controller = new AbortController();
    this.pending = controller;
    try {
      const page = await this.loadPage(cursor, controller.signal);
      if (generation === this.generation) {
        this.set(onPage(page));
      }
    } catch (error) {
      if (generation === this.generation && !isAbortError(error)) {
        this.set(onFailure(describeLoadFailure(error)));
      }
    }
  }

  private set(state: TrackListState<Item>): void {
    this.state = state;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
