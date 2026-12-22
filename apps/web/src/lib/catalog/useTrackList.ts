'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  loadingState,
  TrackListLoader,
  type LoadPage,
  type TrackListState,
} from './trackListLoader';

const subscribeToNothing = (): (() => void) => () => undefined;

export interface TrackList {
  state: TrackListState;
  loadMore: () => void;
  retry: () => void;
}

/**
 * A list of tracks that loads page by page. `key` names what is being listed (a search, a genre):
 * when it changes, the old list is dropped, its request is cancelled and the new one starts.
 */
export function useTrackList(key: string, loadPage: LoadPage): TrackList {
  // Always the newest loading function, without restarting the list every time the page re-renders.
  const latest = useRef(loadPage);
  useEffect(() => {
    latest.current = loadPage;
  }, [loadPage]);

  const [loader, setLoader] = useState<TrackListLoader | undefined>(undefined);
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
  };
}
