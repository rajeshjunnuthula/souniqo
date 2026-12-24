'use client';

import { Button } from '@heroui/react';
import type { Track } from '@souniqo/contracts';
import type { ReactElement } from 'react';
import { shuffled } from '@/lib/library/shuffle';
import { Icon } from '../icons/icon';
import { usePlayerActions } from '../player/playerProvider';
import type { Song } from './songRow';

/** The songs that can be played, in order. A song that was taken down would only be skipped. */
export function playableSongs<Item extends Song>(
  songs: readonly Item[],
): Item[] {
  return songs.filter((song) => song.isAvailable ?? true);
}

/** "Play" starts the list from the top; "Shuffle" starts it in a random order. Both do nothing for an empty list. */
export function PlayShuffleButtons({
  songs,
}: {
  songs: readonly Track[] & readonly Song[];
}): ReactElement {
  const actions = usePlayerActions();
  const playable = playableSongs(songs);
  return (
    <>
      <Button
        variant="primary"
        isDisabled={playable.length === 0}
        onPress={() => {
          actions.playFrom(playable, 0);
        }}
      >
        <Icon name="play" />
        Play
      </Button>
      <Button
        variant="secondary"
        isDisabled={playable.length === 0}
        onPress={() => {
          actions.playFrom(shuffled(playable), 0);
        }}
      >
        <Icon name="shuffle" />
        Shuffle
      </Button>
    </>
  );
}
