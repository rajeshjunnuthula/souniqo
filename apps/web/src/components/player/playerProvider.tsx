'use client';

import type { Track } from '@souniqo/contracts';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { ApiClient } from '@/lib/api/apiClient';
import { defaultApiClient } from '@/lib/api/defaultClient';
import { PlaybackReporter } from '@/lib/playback/playbackReporter';
import { randomUuid } from '@/lib/playback/uuid';
import { bindMediaSession } from '@/lib/player/mediaSession';
import {
  idlePosition,
  idleSnapshot,
  PlayerController,
  type PlayerSnapshot,
  type PositionSnapshot,
} from '@/lib/player/playerController';
import {
  browserStorage,
  readVolume,
  saveVolume,
} from '@/lib/player/volumeStorage';
import { useAuth } from '../auth/authProvider';

/** What a page can ask the player to do. Safe to call before the player is ready (nothing happens). */
export interface PlayerActions {
  playFrom: (tracks: readonly Track[], index: number) => void;
  toggle: () => void;
  next: () => void;
  previous: () => void;
  seek: (seconds: number) => void;
  setVolume: (volume: number) => void;
}

const noop = (): void => undefined;
const noActions: PlayerActions = {
  playFrom: noop,
  toggle: noop,
  next: noop,
  previous: noop,
  seek: noop,
  setVolume: noop,
};
const noUnsubscribe = (): void => undefined;
const subscribeToNothing = (): (() => void) => noUnsubscribe;

const PlayerContext = createContext<PlayerController | undefined>(undefined);

/** The player and the reporter that tells the API what it plays; made and thrown away together. */
interface Parts {
  player: PlayerController;
  reporter: PlaybackReporter;
}

export interface PlayerProviderProps {
  /** The API client to use; tests pass a fake. */
  client?: ApiClient;
  children: ReactNode;
}

/**
 * Owns the one `<audio>` element and the player behind it, so music keeps playing while the
 * listener moves between pages. Stops and forgets everything when the listener logs out.
 */
export function PlayerProvider({
  client = defaultApiClient,
  children,
}: PlayerProviderProps): ReactElement {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [parts, setParts] = useState<Parts | undefined>(undefined);
  const controller = parts?.player;
  const { state: auth } = useAuth();

  useEffect(() => {
    const audio = audioRef.current;
    if (audio === null) {
      return undefined;
    }
    // Telling the API what was played is fire-and-forget: it must never get in the music's way. The
    // reporter keeps events in the browser until they are accepted, so nothing is lost offline.
    const reporter = new PlaybackReporter({
      send: (event) => client.sendPlaybackEvent(event),
      storage: browserStorage(),
      now: () => Date.now(),
      newId: () => randomUuid(window.crypto),
      setTimer: (run, delayMs) => {
        const timer = window.setTimeout(run, delayMs);
        return () => {
          window.clearTimeout(timer);
        };
      },
    });
    const player = new PlayerController({
      audio,
      fetchLink: (trackId, signal) => client.streamLink(trackId, { signal }),
      now: () => Date.now(),
      onTrackStarted: (song) => {
        reporter.trackStarted(song);
      },
      onListenEnded: (end) => {
        reporter.listenEnded(end);
      },
    });
    // The page is going away: what was heard so far goes on record (in the outbox, to be sent now
    // if the browser lets it, or the next time the site is opened).
    const onPageHide = (): void => {
      player.endCurrentListen();
    };
    const onOnline = (): void => {
      reporter.flush();
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('online', onOnline);
    const storage = browserStorage();
    player.setVolume(readVolume(storage));
    let savedVolume = player.getSnapshot().volume;
    const stopSaving = player.subscribe(() => {
      const { volume } = player.getSnapshot();
      if (volume !== savedVolume) {
        savedVolume = volume;
        saveVolume(storage, volume);
      }
    });
    const unbindKeys = bindMediaSession(
      player,
      'mediaSession' in navigator ? navigator.mediaSession : undefined,
      (init) => new MediaMetadata(init),
    );
    setParts({ player, reporter });
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('online', onOnline);
      unbindKeys();
      stopSaving();
      // Disposing the player records the end of any listen first, then the reporter stops.
      player.dispose();
      reporter.dispose();
      setParts(undefined);
    };
  }, [client]);

  const userId = auth.status === 'authenticated' ? auth.user.id : undefined;
  useEffect(() => {
    if (parts === undefined) {
      return;
    }
    if (auth.status === 'anonymous') {
      // Stop first: that records the end of the listen as the person who was listening.
      parts.player.stop();
      parts.reporter.setUser(undefined);
    } else if (userId !== undefined) {
      parts.reporter.setUser(userId);
    }
  }, [auth.status, userId, parts]);

  return (
    <PlayerContext.Provider value={controller}>
      {children}
      {/* No controls: the page has its own. It only plays sound. */}
      <audio ref={audioRef} preload="none" />
    </PlayerContext.Provider>
  );
}

/** What the player is doing: the queue, the loaded track, play/pause state. Changes rarely. */
export function usePlayerState(): PlayerSnapshot {
  const controller = useContext(PlayerContext);
  return useSyncExternalStore(
    controller?.subscribe ?? subscribeToNothing,
    controller?.getSnapshot ?? (() => idleSnapshot),
    () => idleSnapshot,
  );
}

/** Where the track is. Changes about four times a second: use it only where the time is shown. */
export function usePlayerPosition(): PositionSnapshot {
  const controller = useContext(PlayerContext);
  return useSyncExternalStore(
    controller?.subscribePosition ?? subscribeToNothing,
    controller?.getPosition ?? (() => idlePosition),
    () => idlePosition,
  );
}

export function usePlayerActions(): PlayerActions {
  const controller = useContext(PlayerContext);
  return useMemo(
    () =>
      controller === undefined
        ? noActions
        : {
            playFrom: (tracks, index) => {
              controller.playFrom(tracks, index);
            },
            toggle: () => {
              controller.toggle();
            },
            next: () => {
              controller.next();
            },
            previous: () => {
              controller.previous();
            },
            seek: (seconds) => {
              controller.seek(seconds);
            },
            setVolume: (volume) => {
              controller.setVolume(volume);
            },
          },
    [controller],
  );
}
