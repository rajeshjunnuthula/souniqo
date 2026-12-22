import type { ReactElement } from 'react';

/** Three moving bars, like the "now playing" mark in Apple Music. Still when paused or reduced motion is on. */
export function PlaybackIndicator({
  isMoving,
}: {
  isMoving: boolean;
}): ReactElement {
  return (
    <span
      className={`playback-indicator${isMoving ? ' playback-indicator--moving' : ''}`}
      aria-hidden="true"
    >
      <span className="playback-indicator__bar" />
      <span className="playback-indicator__bar" />
      <span className="playback-indicator__bar" />
    </span>
  );
}
