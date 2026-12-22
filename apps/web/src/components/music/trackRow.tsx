import type { Track } from '@souniqo/contracts';
import type { ReactElement } from 'react';
import { formatClockFromMs } from '@/lib/formatClock';
import { Icon } from '../icons/icon';
import { Artwork } from './artwork';
import { PlaybackIndicator } from './playbackIndicator';

export interface TrackRowProps {
  track: Track;
  /** The position shown on the left, starting at 1. */
  position: number;
  /** This is the track the player has loaded (playing or paused). */
  isCurrent: boolean;
  /** The player is making sound right now. */
  isPlaying: boolean;
  onPlay: (track: Track) => void;
}

/** One line of a track list: number or play button, cover, title and artist, length. */
export function TrackRow({
  track,
  position,
  isCurrent,
  isPlaying,
  onPlay,
}: TrackRowProps): ReactElement {
  const label = `Play ${track.title} by ${track.artistName}`;
  return (
    <li className={`track-row${isCurrent ? ' track-row--current' : ''}`}>
      <button
        type="button"
        className="track-row__play"
        aria-label={label}
        onClick={() => {
          onPlay(track);
        }}
      >
        <span className="track-row__position">
          {isCurrent ? <PlaybackIndicator isMoving={isPlaying} /> : position}
        </span>
        <span className="track-row__icon">
          <Icon name="play" />
        </span>
      </button>
      <span className="track-row__cover">
        <Artwork url={track.artworkUrl} />
      </span>
      <span className="track-row__text">
        <span className="track-row__title">{track.title}</span>
        <span className="track-row__artist">{track.artistName}</span>
      </span>
      <span className="track-row__genre">{track.genre ?? ''}</span>
      <span className="track-row__duration">
        {formatClockFromMs(track.durationMs)}
      </span>
    </li>
  );
}
