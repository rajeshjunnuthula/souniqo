'use client';

import { Button, Slider } from '@heroui/react';
import type { Track } from '@souniqo/contracts';
import { useState, type ReactElement } from 'react';
import { formatClock } from '@/lib/formatClock';
import type { PlaybackStatus } from '@/lib/player/playbackStatus';
import { Artwork } from '../music/artwork';
import { Icon } from '../icons/icon';

export interface PlayerBarViewProps {
  track: Track | undefined;
  status: PlaybackStatus;
  /** Where the track is now, and how long it is, in seconds. */
  positionSeconds: number;
  durationSeconds: number;
  /** 0 (silent) to 1 (full). */
  volume: number;
  canPrevious: boolean;
  canNext: boolean;
  /** Shown instead of the artist when something went wrong. */
  message: string | undefined;
  onTogglePlay: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onVolume: (volume: number) => void;
}

const volumeSteps = 100;

/** The single value a Slider reports (it can also report a range, which we never use). */
function singleValue(value: number | number[]): number {
  return Array.isArray(value) ? (value[0] ?? 0) : value;
}

/** `seconds` kept inside 0 to the track's length. An unknown length (0) leaves it as it is. */
export function withinTrack(seconds: number, durationSeconds: number): number {
  const atLeastZero = Math.max(0, seconds);
  return durationSeconds > 0
    ? Math.min(atLeastZero, durationSeconds)
    : atLeastZero;
}

function playLabel(status: PlaybackStatus): string {
  return status === 'playing' ? 'Pause' : 'Play';
}

/** What the player shows and which buttons are on. It owns no playback logic: the engine feeds it. */
export function PlayerBarView({
  track,
  status,
  positionSeconds,
  durationSeconds,
  volume,
  canPrevious,
  canNext,
  message,
  onTogglePlay,
  onPrevious,
  onNext,
  onSeek,
  onVolume,
}: PlayerBarViewProps): ReactElement {
  // While the thumb is being dragged it follows the finger, not the music.
  const [dragSeconds, setDragSeconds] = useState<number | undefined>(undefined);
  const hasTrack = track !== undefined;
  const canSeek = hasTrack && durationSeconds > 0;
  // Never show a time past the end of the track (the audio can report a hair more).
  const shownSeconds = withinTrack(
    dragSeconds ?? positionSeconds,
    durationSeconds,
  );

  return (
    <section className="player-bar" aria-label="Player">
      <div className="player-bar__controls">
        <Button
          isIconOnly
          variant="ghost"
          aria-label="Previous track"
          isDisabled={!canPrevious}
          onPress={onPrevious}
        >
          <Icon name="previous" />
        </Button>
        <Button
          isIconOnly
          variant="ghost"
          size="lg"
          aria-label={playLabel(status)}
          isDisabled={!hasTrack}
          isPending={status === 'loading'}
          onPress={onTogglePlay}
        >
          <Icon name={status === 'playing' ? 'pause' : 'play'} />
        </Button>
        <Button
          isIconOnly
          variant="ghost"
          aria-label="Next track"
          isDisabled={!canNext}
          onPress={onNext}
        >
          <Icon name="next" />
        </Button>
      </div>

      <div className="now-playing">
        <span className="now-playing__cover">
          <Artwork url={track?.artworkUrl ?? null} />
        </span>
        <div className="now-playing__body" aria-live="polite">
          <span className="now-playing__title">
            {track?.title ?? 'Not playing'}
          </span>
          <span
            className={`now-playing__artist${message === undefined ? '' : ' now-playing__artist--error'}`}
            role={message === undefined ? undefined : 'alert'}
          >
            {message ?? track?.artistName ?? 'Choose a song to start'}
          </span>
        </div>
        <div className="now-playing__scrubber">
          <span className="now-playing__time">{formatClock(shownSeconds)}</span>
          <Slider
            className="now-playing__slider thin-slider"
            aria-label="Seek"
            minValue={0}
            maxValue={Math.max(durationSeconds, 1)}
            step={1}
            value={Math.min(shownSeconds, Math.max(durationSeconds, 1))}
            isDisabled={!canSeek}
            onChange={(value) => {
              setDragSeconds(singleValue(value));
            }}
            onChangeEnd={(value) => {
              setDragSeconds(undefined);
              onSeek(singleValue(value));
            }}
          >
            <Slider.Track>
              <Slider.Fill />
              <Slider.Thumb />
            </Slider.Track>
          </Slider>
          <span className="now-playing__time">
            {formatClock(durationSeconds)}
          </span>
        </div>
      </div>

      <div className="player-bar__volume">
        <Icon name="volume" />
        <Slider
          className="player-bar__volume-slider thin-slider"
          aria-label="Volume"
          minValue={0}
          maxValue={volumeSteps}
          step={1}
          value={Math.round(volume * volumeSteps)}
          onChange={(value) => {
            onVolume(singleValue(value) / volumeSteps);
          }}
        >
          <Slider.Track>
            <Slider.Fill />
            <Slider.Thumb />
          </Slider.Track>
        </Slider>
      </div>
    </section>
  );
}
