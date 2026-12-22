import type { Track } from '@souniqo/contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  bindMediaSession,
  mediaMetadataFor,
  type MediaKeysPlayer,
  type MediaMetadataInit,
  type MediaSessionLike,
} from './mediaSession';
import type { PlayerSnapshot } from './playerController';

const track: Track = {
  id: 't1',
  title: 'Doomsday',
  artistName: 'Fer Bronckers',
  albumName: null,
  artworkUrl: 'https://cdn.example/a.jpg',
  durationMs: 224_000,
  genre: null,
};

type Handler = (details: { seekTime?: number | null }) => void;

class FakeSession implements MediaSessionLike {
  metadata: unknown = null;
  playbackState: 'none' | 'paused' | 'playing' = 'none';
  readonly handlers = new Map<string, Handler | null>();
  setActionHandler(action: string, handler: Handler | null): void {
    this.handlers.set(action, handler);
  }
  call(action: string, details: { seekTime?: number | null } = {}): void {
    this.handlers.get(action)?.(details);
  }
}

function fakePlayer(initial: Partial<PlayerSnapshot> = {}) {
  let snapshot: PlayerSnapshot = {
    queue: [track],
    currentTrack: track,
    status: 'playing',
    message: undefined,
    volume: 1,
    canPrevious: true,
    canNext: true,
    ...initial,
  };
  const listeners = new Set<() => void>();
  const calls = { toggle: 0, next: 0, previous: 0, seek: [] as number[] };
  const player: MediaKeysPlayer = {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    toggle: () => {
      calls.toggle += 1;
    },
    next: () => {
      calls.next += 1;
    },
    previous: () => {
      calls.previous += 1;
    },
    seek: (seconds: number) => {
      calls.seek.push(seconds);
    },
  };
  return {
    player,
    calls,
    listeners,
    change: (changes: Partial<PlayerSnapshot>) => {
      snapshot = { ...snapshot, ...changes };
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

const makeMetadata = (init: MediaMetadataInit): unknown => ({ made: init });

describe('mediaMetadataFor', () => {
  it('describes the track for the lock screen', () => {
    expect(mediaMetadataFor(track)).toEqual({
      title: 'Doomsday',
      artist: 'Fer Bronckers',
      album: '',
      artwork: [{ src: 'https://cdn.example/a.jpg' }],
    });
  });

  it('has no artwork when the track has none', () => {
    expect(mediaMetadataFor({ ...track, artworkUrl: null }).artwork).toEqual(
      [],
    );
  });
});

describe('bindMediaSession', () => {
  it('does nothing in a browser without a media session', () => {
    const { player } = fakePlayer();
    const undo = bindMediaSession(player, undefined, makeMetadata);
    expect(() => {
      undo();
    }).not.toThrow();
  });

  it('shows the current track and state straight away', () => {
    const session = new FakeSession();
    bindMediaSession(fakePlayer().player, session, makeMetadata);
    expect(session.metadata).toEqual({ made: mediaMetadataFor(track) });
    expect(session.playbackState).toBe('playing');
  });

  it('follows the player: paused, a new track, and nothing loaded', () => {
    const session = new FakeSession();
    const fake = fakePlayer();
    bindMediaSession(fake.player, session, makeMetadata);
    fake.change({ status: 'paused' });
    expect(session.playbackState).toBe('paused');
    const second = { ...track, id: 't2', title: 'Next' };
    fake.change({ currentTrack: second });
    expect(session.metadata).toEqual({ made: mediaMetadataFor(second) });
    fake.change({ currentTrack: undefined, status: 'idle' });
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe('none');
  });

  it('only rebuilds the metadata when the track changes', () => {
    const session = new FakeSession();
    const fake = fakePlayer();
    const create = vi.fn(makeMetadata);
    bindMediaSession(fake.player, session, create);
    fake.change({ status: 'paused' });
    fake.change({ status: 'playing' });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('routes the keys to the player', () => {
    const session = new FakeSession();
    const fake = fakePlayer({ status: 'paused' });
    bindMediaSession(fake.player, session, makeMetadata);
    session.call('play');
    session.call('nexttrack');
    session.call('previoustrack');
    session.call('seekto', { seekTime: 42 });
    expect(fake.calls).toEqual({ toggle: 1, next: 1, previous: 1, seek: [42] });
  });

  it('play does not pause a track that is already playing, and pause does not start a paused one', () => {
    const session = new FakeSession();
    const fake = fakePlayer({ status: 'playing' });
    bindMediaSession(fake.player, session, makeMetadata);
    session.call('play');
    expect(fake.calls.toggle).toBe(0);
    session.call('pause');
    expect(fake.calls.toggle).toBe(1);
    fake.change({ status: 'paused' });
    session.call('pause');
    expect(fake.calls.toggle).toBe(1);
  });

  it('play retries after an error, and pause also stops a track that is loading', () => {
    const session = new FakeSession();
    const fake = fakePlayer({ status: 'error' });
    bindMediaSession(fake.player, session, makeMetadata);
    session.call('play');
    expect(fake.calls.toggle).toBe(1);
    fake.change({ status: 'loading' });
    session.call('pause');
    expect(fake.calls.toggle).toBe(2);
  });

  it('ignores a seek request without a time', () => {
    const session = new FakeSession();
    const fake = fakePlayer();
    bindMediaSession(fake.player, session, makeMetadata);
    session.call('seekto', {});
    session.call('seekto', { seekTime: null });
    expect(fake.calls.seek).toEqual([]);
  });

  it('undoing it removes the handlers, clears the display and stops listening', () => {
    const session = new FakeSession();
    const fake = fakePlayer();
    const undo = bindMediaSession(fake.player, session, makeMetadata);
    undo();
    for (const action of [
      'play',
      'pause',
      'previoustrack',
      'nexttrack',
      'seekto',
    ]) {
      expect(session.handlers.get(action)).toBeNull();
    }
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe('none');
    expect(fake.listeners.size).toBe(0);
  });
});
