import type { Track, TrackPage } from '@souniqo/contracts';
import { isAbortError } from '../api/apiError';
import { describeLoadFailure } from './loadFailure';

/** What a list of tracks on a page is doing. One state, so it can never be loading and failed at once. */
export type TrackListState =
  | { status: 'loading' }
  | {
      status: 'ready';
      tracks: readonly Track[];
      /** Where the next page starts, or null at the end. */
      nextCursor: string | null;
      isLoadingMore: boolean;
      /** Why the last "Load more" failed. The tracks already shown stay. */
      moreMessage: string | undefined;
    }
  | { status: 'error'; message: string };

export const loadingState: TrackListState = { status: 'loading' };

/** Fetches one page. `cursor` is undefined for the first page. Must reject with an abort error when `signal` aborts. */
export type LoadPage = (
  cursor: string | undefined,
  signal: AbortSignal,
) => Promise<TrackPage>;

/** `more` added after `existing`, leaving out tracks already there (pages can overlap when the ranking moves). */
export function mergeTracks(
  existing: readonly Track[],
  more: readonly Track[],
): Track[] {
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
export class TrackListLoader {
  private state: TrackListState = loadingState;
  private readonly listeners = new Set<() => void>();
  private pending: AbortController | undefined;
  /** Bumped by every new request and by dispose, so a late answer can tell it is stale. */
  private generation = 0;

  constructor(private readonly loadPage: LoadPage) {}

  getSnapshot = (): TrackListState => this.state;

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

  /** Cancels any request and stops telling listeners anything. */
  dispose(): void {
    this.generation += 1;
    this.pending?.abort();
    this.pending = undefined;
    this.listeners.clear();
  }

  private async fetchPage(
    cursor: string | undefined,
    onPage: (page: TrackPage) => TrackListState,
    onFailure: (message: string) => TrackListState = (message) => ({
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

  private set(state: TrackListState): void {
    this.state = state;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
