'use client';

import type { ReactElement } from 'react';
import { Icon } from '../icons/icon';
import { useLikes, useLikeState } from './libraryProvider';

/** The heart on a song: filled when liked. It changes at once and goes back, with a notice, if the server refuses. */
export function LikeButton({
  trackId,
  title,
}: {
  trackId: string;
  title: string;
}): ReactElement {
  const state = useLikeState(trackId);
  const likes = useLikes();
  const isLiked = state === 'liked';
  return (
    <button
      type="button"
      className={`heart${isLiked ? ' heart--on' : ''}`}
      aria-pressed={isLiked}
      aria-label={isLiked ? `Unlike ${title}` : `Like ${title}`}
      disabled={state === 'unknown'}
      onClick={() => {
        likes.toggle(trackId);
      }}
    >
      <Icon name={isLiked ? 'heartFilled' : 'heart'} />
    </button>
  );
}
