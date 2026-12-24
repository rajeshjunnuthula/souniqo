'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  loadingState,
  TrackListLoader,
  type ListItem,
  type LoadPage,
  type TrackListState,
} from './trackListLoader';

const subscribeToNothing = (): (() => void) => () => undefined;

export interface TrackList<Item extends ListItem> {
  state: TrackListState<Item>;
  loadMore: () => void;
  retry: () => void;
  /** Starts the list again from the first page (for example after a change failed). */
  reload: () => void;
  /** Changes the songs already shown, without asking the server. */
  edit: (change: (tracks: readonly Item[]) => readonly Item[]) => void;
}

/**
 * A list of tracks that loads page by page. `key` names what is being listed (a search, a genre):
 * when it changes, the old list is dropped, its request is cancelled and the new one starts.
 */
export function useTrackList<Item extends ListItem>(
  key: string,
  loadPage: LoadPage<Item>,
): TrackList<Item> {
  // Always the newest loading function, without restarting the list every time the page re-renders.
  const latest = useRef(loadPage);
  useEffect(() => {
    latest.current = loadPage;
  }, [loadPage]);

  const [loader, setLoader] = useState<TrackListLoader<Item> | undefined>(
    undefined,
  );
  useEffect(() => {
    const next = new TrackListLoader((cursor, signal) =>
      latest.current(cursor, signal),
    );
    next.start();
    setLoader(next);
    return () => {
      next.dispose();
      setLoader(undefined);
    };
  }, [key]);

  const state = useSyncExternalStore(
    loader?.subscribe ?? subscribeToNothing,
    loader?.getSnapshot ?? (() => loadingState),
    () => loadingState,
  );
  return {
    state,
    loadMore: () => {
      loader?.loadMore();
    },
    retry: () => {
      loader?.retry();
    },
    reload: () => {
      loader?.start();
    },
    edit: (change) => {
      loader?.edit(change);
    },
  };
}
