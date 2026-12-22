'use client';

import type { ReactElement } from 'react';
import { PlayerBarView } from './playerBarView';
import {
  usePlayerActions,
  usePlayerPosition,
  usePlayerState,
} from './playerProvider';

/** The player bar, connected to the real player. */
export function PlayerBar(): ReactElement {
  const state = usePlayerState();
  const position = usePlayerPosition();
  const actions = usePlayerActions();
  return (
    <PlayerBarView
      track={state.currentTrack}
      status={state.status}
      positionSeconds={position.positionSeconds}
      durationSeconds={position.durationSeconds}
      volume={state.volume}
      canPrevious={state.canPrevious}
      canNext={state.canNext}
      message={state.message}
      onTogglePlay={actions.toggle}
      onPrevious={actions.previous}
      onNext={actions.next}
      onSeek={actions.seek}
      onVolume={actions.setVolume}
    />
  );
}
