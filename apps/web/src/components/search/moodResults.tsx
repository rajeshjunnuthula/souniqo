'use client';

import type { Track } from '@souniqo/contracts';
import { useCallback, useState, type ReactElement } from 'react';
import { defaultApiClient } from '@/lib/api/defaultClient';
import { aiSearchNotice } from '@/lib/catalog/aiSearchNotice';
import type { LoadPage } from '@/lib/catalog/trackListLoader';
import { useTrackList } from '@/lib/catalog/useTrackList';
import { TrackListView } from '../catalog/trackListView';
import { SongRow } from '../library/songRow';

/** Songs for a sentence, under a line that says how they were found. */
export function MoodResults({ text }: { text: string }): ReactElement {
  const [notice, setNotice] = useState('');
  const loadPage = useCallback<LoadPage<Track>>(
    async (_cursor, signal) => {
      const result = await defaultApiClient.aiSearch(text, { signal });
      if (!signal.aborted) {
        setNotice(aiSearchNotice(result));
      }
      return { tracks: result.tracks, nextCursor: null };
    },
    [text],
  );
  const list = useTrackList(`mood:${text}`, loadPage);
  const { state } = list;
  // With no songs, the notice already says so.
  const isEmpty = state.status === 'ready' && state.tracks.length === 0;
  return (
    <>
      <p className="search-notice" role="status">
        {state.status === 'ready' ? notice : null}
      </p>
      {isEmpty ? null : (
        <TrackListView
          list={list}
          label={`Songs for ${text}`}
          emptyMessage=""
          renderRow={(song, index, playback) => (
            <SongRow
              key={song.id}
              song={song}
              index={index}
              playback={playback}
            />
          )}
        />
      )}
    </>
  );
}
