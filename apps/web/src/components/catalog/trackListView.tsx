'use client';

import { Button } from '@heroui/react';
import type { ReactElement, ReactNode } from 'react';
import type { TrackList } from '@/lib/catalog/useTrackList';
import type { ListItem } from '@/lib/catalog/trackListLoader';
import { useEnsureLikes } from '../library/libraryProvider';
import { ListMessage, RowSkeletons } from './listStatus';
import { usePlayTrack } from './usePlayTrack';
import type { Track } from '@souniqo/contracts';

export interface TrackListViewProps<Item extends ListItem & Track> {
  list: TrackList<Item>;
  /** What to say when the list is empty. */
  emptyMessage: string;
  /** Names the list for screen readers. */
  label: string;
  renderRow: (
    item: Item,
    index: number,
    playback: ReturnType<typeof usePlayTrack>,
  ) => ReactNode;
}

/**
 * A list of songs with all of its states: loading shapes, a reason and "Try again" when it fails,
 * an empty message, the rows, and "Load more". Shared by search, Liked Songs, Recently Played and playlists.
 */
export function TrackListView<Item extends ListItem & Track>({
  list,
  emptyMessage,
  label,
  renderRow,
}: TrackListViewProps<Item>): ReactElement {
  const { state, loadMore, retry } = list;
  const songs = state.status === 'ready' ? state.tracks : [];
  const playback = usePlayTrack(songs);
  useEnsureLikes(songs.map((song) => song.id));

  switch (state.status) {
    case 'loading':
      return <RowSkeletons />;
    case 'error':
      return (
        <ListMessage
          isProblem
          message={state.message}
          actionLabel="Try again"
          onAction={retry}
        />
      );
    case 'ready':
      if (state.tracks.length === 0) {
        return <ListMessage isProblem={false} message={emptyMessage} />;
      }
      return (
        <>
          <ul className="track-list" aria-label={label}>
            {state.tracks.map((song, index) =>
              renderRow(song, index, playback),
            )}
          </ul>
          {state.moreMessage === undefined ? null : (
            <p className="list-message__text" role="alert">
              {state.moreMessage}
            </p>
          )}
          {state.nextCursor === null ? null : (
            <div className="load-more">
              <Button
                variant="secondary"
                isPending={state.isLoadingMore}
                onPress={loadMore}
              >
                {state.moreMessage === undefined ? 'Load more' : 'Try again'}
              </Button>
            </div>
          )}
        </>
      );
  }
}
