/** What the player is doing right now. One state, so it can never be "playing" and "error" at once. */
export type PlaybackStatus =
  'idle' | 'loading' | 'playing' | 'paused' | 'error';
