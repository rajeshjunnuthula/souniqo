'use client';

import type { Track } from '@souniqo/contracts';
import { usePlayerActions, usePlayerState } from '../player/playerProvider';

export interface TrackPlayback {
  isCurrent: (track: Track) => boolean;
  /** Sound is coming out right now. */
  isPlaying: boolean;
  /** Plays the track, with the rest of `tracks` as the queue. */
  play: (track: Track) => void;
}

/** Connects a list of tracks on a page to the player: which one is loaded, and how to start one. */
export function usePlayTrack(tracks: readonly Track[]): TrackPlayback {
  const { currentTrack, status } = usePlayerState();
  const actions = usePlayerActions();
  return {
    isCurrent: (track) => currentTrack?.id === track.id,
    isPlaying: status === 'playing',
    play: (track) => {
      actions.playFrom(
        tracks,
        tracks.findIndex((item) => item.id === track.id),
      );
    },
  };
}
