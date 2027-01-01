import type { RecommendedTrack } from '@souniqo/contracts';
import type { ReactElement } from 'react';
import type { TrackListState } from '@/lib/catalog/trackListLoader';
import { reasonText } from '@/lib/recommendations/shelf';
import { CardSkeletons } from '../catalog/listStatus';
import type { TrackPlayback } from '../catalog/usePlayTrack';
import { TrackCard } from '../music/trackCard';
import { TrackShelf } from '../music/trackShelf';

/**
 * The "Made for you" shelf. It is an extra: with nothing to show, or when it fails, it is simply
 * not there, and the rest of Home carries on.
 */
export function MadeForYouView({
  state,
  playback,
}: {
  state: TrackListState<RecommendedTrack>;
  playback: TrackPlayback;
}): ReactElement | null {
  if (
    state.status === 'error' ||
    (state.status === 'ready' && state.tracks.length === 0)
  ) {
    return null;
  }
  return (
    <TrackShelf title="Made for you">
      {state.status === 'loading' ? (
        <CardSkeletons />
      ) : (
        <ul className="shelf__scroller">
          {state.tracks.map((track) => (
            <TrackCard
              key={track.id}
              track={track}
              note={reasonText(track.reason)}
              isCurrent={playback.isCurrent(track)}
              isPlaying={playback.isPlaying}
              onPlay={playback.play}
            />
          ))}
        </ul>
      )}
    </TrackShelf>
  );
}
