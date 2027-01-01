import type { Track } from '@souniqo/contracts';
import type { ReactElement } from 'react';
import { Icon } from '../icons/icon';
import { Artwork } from './artwork';

export interface TrackCardProps {
  track: Track;
  /** A short line under the artist, for example why the song was picked. */
  note?: string | undefined;
  isCurrent: boolean;
  isPlaying: boolean;
  onPlay: (track: Track) => void;
}

/** A big cover with the title under it, for the rows on the home page. Pressing the cover plays it. */
export function TrackCard({
  track,
  note,
  isCurrent,
  isPlaying,
  onPlay,
}: TrackCardProps): ReactElement {
  const label = isCurrent && isPlaying ? 'Playing' : 'Play';
  return (
    <li className={`track-card${isCurrent ? ' track-card--current' : ''}`}>
      <button
        type="button"
        className="track-card__play"
        aria-label={`${label} ${track.title} by ${track.artistName}`}
        onClick={() => {
          onPlay(track);
        }}
      >
        <Artwork url={track.artworkUrl} />
        <span className="track-card__badge">
          <Icon name="play" />
        </span>
      </button>
      <span className="track-card__title">{track.title}</span>
      <span className="track-card__artist">{track.artistName}</span>
      {note === undefined ? null : (
        <span className="track-card__note">{note}</span>
      )}
    </li>
  );
}
