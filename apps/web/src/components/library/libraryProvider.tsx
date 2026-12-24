'use client';

import { toast } from '@heroui/react';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { ApiClient } from '@/lib/api/apiClient';
import { defaultApiClient } from '@/lib/api/defaultClient';
import { LikeStates, type LikeState } from '@/lib/library/likeStates';
import {
  PlaylistsStore,
  type PlaylistsState,
} from '@/lib/library/playlistsStore';
import { useAuth } from '../auth/authProvider';

interface Library {
  likes: LikeStates;
  playlists: PlaylistsStore;
}

const LibraryContext = createContext<Library | undefined>(undefined);

export interface LibraryProviderProps {
  /** The API client to use; tests pass a fake. */
  client?: ApiClient;
  children: ReactNode;
}

/**
 * Keeps what the person has liked and their playlists in one place, so every heart and every menu on
 * every page agrees. Loads the playlists once logged in, and forgets everything on logout.
 */
export function LibraryProvider({
  client = defaultApiClient,
  children,
}: LibraryProviderProps): ReactElement {
  const library = useMemo<Library>(
    () => ({
      likes: new LikeStates({
        api: client,
        problem: (message) => {
          toast.danger(message);
        },
      }),
      playlists: new PlaylistsStore(client),
    }),
    [client],
  );
  const { state } = useAuth();

  useEffect(() => {
    if (state.status === 'authenticated') {
      library.playlists.load();
    } else if (state.status === 'anonymous') {
      library.likes.reset();
      library.playlists.reset();
    }
  }, [state.status, library]);

  return (
    <LibraryContext.Provider value={library}>
      {children}
    </LibraryContext.Provider>
  );
}

function useLibrary(): Library {
  const library = useContext(LibraryContext);
  if (library === undefined) {
    throw new Error('The library hooks must be used inside <LibraryProvider>');
  }
  return library;
}

/** Whether one song is liked (or not known yet). Only re-renders when that song's state changes. */
export function useLikeState(trackId: string): LikeState {
  const { likes } = useLibrary();
  return useSyncExternalStore(
    likes.subscribe,
    () => likes.stateOf(trackId),
    () => 'unknown',
  );
}

/** Makes sure the hearts for these songs get asked about (once, however often the list re-renders). */
export function useEnsureLikes(trackIds: readonly string[]): void {
  const { likes } = useLibrary();
  const key = trackIds.join(',');
  useEffect(() => {
    likes.ensure(key === '' ? [] : key.split(','));
  }, [likes, key]);
}

export function useLikes(): LikeStates {
  return useLibrary().likes;
}

export function usePlaylistsState(): PlaylistsState {
  const { playlists } = useLibrary();
  return useSyncExternalStore(
    playlists.subscribe,
    playlists.getSnapshot,
    (): PlaylistsState => ({ status: 'idle' }),
  );
}

export function usePlaylists(): PlaylistsStore {
  return useLibrary().playlists;
}
