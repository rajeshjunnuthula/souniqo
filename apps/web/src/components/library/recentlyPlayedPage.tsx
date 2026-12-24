'use client';

import { useCallback, type ReactElement } from 'react';
import { defaultApiClient } from '@/lib/api/defaultClient';
import { useTrackList } from '@/lib/catalog/useTrackList';
import { formatPlayCount, formatTimeAgo } from '@/lib/library/formatTime';
import { TrackListView } from '../catalog/trackListView';
import { SongRow } from './songRow';

/** What the person played lately, each song once, most recent first. */
export function RecentlyPlayedPage(): ReactElement {
  const loadPage = useCallback(
    (cursor: string | undefined, signal: AbortSignal) =>
      defaultApiClient.recentlyPlayed({ cursor }, { signal }),
    [],
  );
  const list = useTrackList('recent', loadPage);
  const now = new Date();
  return (
    <>
      <h1 className="page-title">Recently Played</h1>
      <TrackListView
        list={list}
        label="Recently played"
        emptyMessage="Nothing played yet. Songs you listen to appear here."
        renderRow={(song, index, playback) => {
          const plays = formatPlayCount(song.playCount);
          const when = formatTimeAgo(new Date(song.lastPlayedAt), now);
          return (
            <SongRow
              key={song.id}
              song={song}
              index={index}
              playback={playback}
              extra={plays === undefined ? when : `${when} · ${plays}`}
            />
          );
        }}
      />
    </>
  );
}
