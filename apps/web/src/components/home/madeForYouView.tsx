import type { RecommendedTrack } from '@souniqo/contracts';
import type { ReactElement } from 'react';
import type { TrackListState } from '@/lib/catalog/trackListLoader';
import { reasonText } from '@/lib/recommendations/shelf';
import { SongShelfView } from '../catalog/songShelfView';
import type { TrackPlayback } from '../catalog/usePlayTrack';

/** The "Made for you" shelf: each song with the reason it was picked. */
export function MadeForYouView({
  state,
  playback,
}: {
  state: TrackListState<RecommendedTrack>;
  playback: TrackPlayback;
}): ReactElement | null {
  return (
    <SongShelfView
      title="Made for you"
      state={state}
      playback={playback}
      noteOf={(track) => reasonText(track.reason)}
    />
  );
}
