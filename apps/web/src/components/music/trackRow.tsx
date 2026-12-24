import type { Track } from '@souniqo/contracts';
import type { ReactElement, ReactNode } from 'react';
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
  /** False for a song that was taken down: greyed out, and not playable. Default true. */
  isAvailable?: boolean;
  /** A heart button (library pages and search). */
  heart?: ReactNode;
  /** The "…" menu. */
  menu?: ReactNode;
  /** Words for the grey column in place of the genre (for example "2 hours ago"). */
  extra?: string | undefined;
}

/** One line of a track list: number or play button, cover, title and artist, length. */
export function TrackRow({
  track,
  position,
  isCurrent,
  isPlaying,
  onPlay,
  isAvailable = true,
  heart,
  menu,
  extra,
}: TrackRowProps): ReactElement {
  const label = `Play ${track.title} by ${track.artistName}`;
  const hasActions = heart !== undefined || menu !== undefined;
  const classes = [
    'track-row',
    isCurrent ? 'track-row--current' : '',
    hasActions ? 'track-row--actions' : '',
    isAvailable ? '' : 'track-row--unavailable',
  ]
    .filter((name) => name !== '')
    .join(' ');
  return (
    <li className={classes}>
      <button
        type="button"
        className="track-row__play"
        aria-label={label}
        disabled={!isAvailable}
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
        <span className="track-row__artist">
          {isAvailable ? track.artistName : 'Unavailable'}
        </span>
      </span>
      <span className="track-row__genre">{extra ?? track.genre ?? ''}</span>
      {hasActions ? <span className="track-row__heart">{heart}</span> : null}
      <span className="track-row__duration">
        {formatClockFromMs(track.durationMs)}
      </span>
      {hasActions ? <span className="track-row__more">{menu}</span> : null}
    </li>
  );
}
