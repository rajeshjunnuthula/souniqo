import type { Track } from '@souniqo/contracts';
import type { ReactElement } from 'react';
import type { TrackListState } from '@/lib/catalog/trackListLoader';
import { TrackCard } from '../music/trackCard';
import { TrackShelf } from '../music/trackShelf';
import { CardSkeletons } from './listStatus';
import type { TrackPlayback } from './usePlayTrack';

/**
 * A row of songs that is an extra on its page: with nothing to show, or when it fails, it is simply
 * not there, and the rest of the page carries on.
 */
export function SongShelfView<Song extends Track>({
  title,
  state,
  playback,
  noteOf,
}: {
  title: string;
  state: TrackListState<Song>;
  playback: TrackPlayback;
  /** A line under a song, such as why it is here. */
  noteOf?: (song: Song) => string;
}): ReactElement | null {
  if (
    state.status === 'error' ||
    (state.status === 'ready' && state.tracks.length === 0)
  ) {
    return null;
  }
  return (
    <TrackShelf title={title}>
      {state.status === 'loading' ? (
        <CardSkeletons />
      ) : (
        <ul className="shelf__scroller">
          {state.tracks.map((track) => (
            <TrackCard
              key={track.id}
              track={track}
              note={noteOf?.(track)}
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
