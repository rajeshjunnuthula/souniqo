'use client';

import type { TrendingGenre } from '@souniqo/contracts';
import { useCallback, useState, type ReactElement } from 'react';
import { defaultApiClient } from '@/lib/api/defaultClient';
import { useTrackList } from '@/lib/catalog/useTrackList';
import { GenreSelect } from '../catalog/genreSelect';
import { CardSkeletons, ListMessage } from '../catalog/listStatus';
import { SearchBox } from '../catalog/searchBox';
import { usePlayTrack } from '../catalog/usePlayTrack';
import { TrackCard } from '../music/trackCard';
import { TrackShelf } from '../music/trackShelf';
import { MadeForYou } from './madeForYou';

const emptyTrendingMessage = 'Nothing is trending here right now.';

/** What a member sees at the home address: a search box, songs picked for them, and what is trending. */
export function Discover(): ReactElement {
  const [genre, setGenre] = useState<TrendingGenre | undefined>(undefined);
  const loadPage = useCallback(
    (cursor: string | undefined, signal: AbortSignal) =>
      defaultApiClient.trendingTracks({ genre, cursor }, { signal }),
    [genre],
  );
  const { state, retry } = useTrackList(`trending:${genre ?? 'all'}`, loadPage);
  const tracks = state.status === 'ready' ? state.tracks : [];
  const playback = usePlayTrack(tracks);

  return (
    <>
      <h1 className="page-title">Home</h1>
      <SearchBox />
      <MadeForYou />
      <TrackShelf
        title="Trending now"
        action={<GenreSelect genre={genre} onChange={setGenre} />}
      >
        {state.status === 'loading' ? <CardSkeletons /> : null}
        {state.status === 'error' ? (
          <ListMessage
            isProblem
            message={state.message}
            actionLabel="Try again"
            onAction={retry}
          />
        ) : null}
        {state.status === 'ready' && state.tracks.length === 0 ? (
          <ListMessage isProblem={false} message={emptyTrendingMessage} />
        ) : null}
        {state.status === 'ready' && state.tracks.length > 0 ? (
          <ul className="shelf__scroller">
            {state.tracks.map((track) => (
              <TrackCard
                key={track.id}
                track={track}
                isCurrent={playback.isCurrent(track)}
                isPlaying={playback.isPlaying}
                onPlay={playback.play}
              />
            ))}
          </ul>
        ) : null}
      </TrackShelf>
    </>
  );
}
