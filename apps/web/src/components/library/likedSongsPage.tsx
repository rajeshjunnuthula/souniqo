'use client';

import { useCallback, useEffect, type ReactElement } from 'react';
import { defaultApiClient } from '@/lib/api/defaultClient';
import { useTrackList } from '@/lib/catalog/useTrackList';
import { formatSongCount } from '@/lib/library/formatTime';
import { TrackListView } from '../catalog/trackListView';
import { Icon } from '../icons/icon';
import { LibraryHeader } from './libraryHeader';
import { useLikes } from './libraryProvider';
import { PlayShuffleButtons } from './playShuffleButtons';
import { SongRow } from './songRow';

/** Every song the person has liked, newest first. */
export function LikedSongsPage(): ReactElement {
  const likes = useLikes();
  const loadPage = useCallback(
    (cursor: string | undefined, signal: AbortSignal) =>
      defaultApiClient.likedTracks({ cursor }, { signal }),
    [],
  );
  const list = useTrackList('liked', loadPage);
  const songs = list.state.status === 'ready' ? list.state.tracks : [];
  const hasMore =
    list.state.status === 'ready' && list.state.nextCursor !== null;
  const idKey = songs.map((song) => song.id).join(',');

  // Everything on this page is liked: no need to ask the server about each heart.
  useEffect(() => {
    likes.learn(idKey === '' ? [] : idKey.split(','), true);
  }, [likes, idKey]);

  return (
    <>
      <LibraryHeader
        cover={
          <span className="mosaic mosaic--xl mosaic--solid">
            <Icon name="heartFilled" />
          </span>
        }
        kind="Playlist"
        name="Liked Songs"
        meta={
          list.state.status === 'ready'
            ? `${formatSongCount(songs.length)}${hasMore ? ' so far' : ''}`
            : ' '
        }
        actions={<PlayShuffleButtons songs={songs} />}
      />
      <TrackListView
        list={list}
        label="Liked songs"
        emptyMessage="Songs you like appear here. Press the heart on any song."
        renderRow={(song, index, playback) => (
          <SongRow
            key={song.id}
            song={song}
            index={index}
            playback={playback}
          />
        )}
      />
    </>
  );
}
