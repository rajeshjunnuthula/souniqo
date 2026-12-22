import type { Track } from '@souniqo/contracts';
import type { PlayerController } from './playerController';

export interface MediaMetadataInit {
  title: string;
  artist: string;
  album: string;
  artwork: { src: string }[];
}

/** The few player methods the media keys need. */
export type MediaKeysPlayer = Pick<
  PlayerController,
  'getSnapshot' | 'subscribe' | 'toggle' | 'next' | 'previous' | 'seek'
>;

type MediaAction = 'play' | 'pause' | 'previoustrack' | 'nexttrack' | 'seekto';

/** The part of `navigator.mediaSession` we use, so tests can pass a fake. */
export interface MediaSessionLike {
  metadata: unknown;
  playbackState: 'none' | 'paused' | 'playing';
  setActionHandler(
    action: MediaAction,
    handler: ((details: { seekTime?: number | null }) => void) | null,
  ): void;
}

/** What the operating system shows on the lock screen and in the media keys' overlay. */
export function mediaMetadataFor(track: Track): MediaMetadataInit {
  return {
    title: track.title,
    artist: track.artistName,
    album: track.albumName ?? '',
    artwork: track.artworkUrl === null ? [] : [{ src: track.artworkUrl }],
  };
}

const actions: readonly MediaAction[] = [
  'play',
  'pause',
  'previoustrack',
  'nexttrack',
  'seekto',
];

/**
 * Connects the player to the media keys, headphone buttons and lock screen. Returns the undo.
 * Does nothing in a browser without a media session.
 */
export function bindMediaSession(
  player: MediaKeysPlayer,
  session: MediaSessionLike | undefined,
  createMetadata: (init: MediaMetadataInit) => unknown,
): () => void {
  if (session === undefined) {
    return () => undefined;
  }
  session.setActionHandler('play', () => {
    const { status } = player.getSnapshot();
    if (status === 'paused' || status === 'error') {
      player.toggle();
    }
  });
  session.setActionHandler('pause', () => {
    const { status } = player.getSnapshot();
    if (status === 'playing' || status === 'loading') {
      player.toggle();
    }
  });
  session.setActionHandler('previoustrack', () => {
    player.previous();
  });
  session.setActionHandler('nexttrack', () => {
    player.next();
  });
  session.setActionHandler('seekto', (details) => {
    if (typeof details.seekTime === 'number') {
      player.seek(details.seekTime);
    }
  });

  let shownTrackId: string | undefined;
  const refresh = (): void => {
    const { currentTrack, status } = player.getSnapshot();
    if (currentTrack?.id !== shownTrackId) {
      shownTrackId = currentTrack?.id;
      session.metadata =
        currentTrack === undefined
          ? null
          : createMetadata(mediaMetadataFor(currentTrack));
    }
    if (currentTrack === undefined) {
      session.playbackState = 'none';
    } else {
      session.playbackState = status === 'playing' ? 'playing' : 'paused';
    }
  };
  refresh();
  const unsubscribe = player.subscribe(refresh);

  return () => {
    unsubscribe();
    for (const action of actions) {
      session.setActionHandler(action, null);
    }
    session.metadata = null;
    session.playbackState = 'none';
  };
}
