import type { StreamLink, Track } from '@souniqo/contracts';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/apiError';
import {
  defaultPlayerSettings,
  PlayerController,
  type AudioEventName,
  type AudioLike,
} from './playerController';

const minuteMs = 60_000;
const linkLifetimeMs = 10 * minuteMs;

class FakeAudio implements AudioLike {
  src = '';
  currentTime = 0;
  duration = Number.NaN;
  ended = false;
  volume = 1;
  playCalls = 0;
  pauseCalls = 0;
  /** What the next play() does. */
  playOutcome: 'starts' | 'blocked' = 'starts';
  private readonly listeners = new Map<AudioEventName, Set<() => void>>();

  play(): Promise<void> {
    this.playCalls += 1;
    return this.playOutcome === 'blocked'
      ? Promise.reject(new DOMException('Not allowed', 'NotAllowedError'))
      : Promise.resolve();
  }

  pause(): void {
    this.pauseCalls += 1;
  }

  addEventListener(type: AudioEventName, listener: () => void): void {
    const set = this.listeners.get(type) ?? new Set<() => void>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: AudioEventName, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: AudioEventName): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener();
    }
  }

  listenerCount(): number {
    return [...this.listeners.values()].reduce((sum, set) => sum + set.size, 0);
  }
}

interface PendingLink {
  trackId: string;
  signal: AbortSignal;
  resolve: (link: StreamLink) => void;
  reject: (error: unknown) => void;
}

const track = (id: string, durationMs = 200_000): Track => ({
  id,
  title: `Song ${id}`,
  artistName: `Artist ${id}`,
  albumName: null,
  artworkUrl: null,
  durationMs,
  genre: null,
});
const tracks = [track('t1'), track('t2'), track('t3')];

const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

interface RecordedEnd {
  id: string;
  outcome: string;
  listenedMs: number;
}

function setup(
  options: {
    ignoreAbort?: boolean;
    reportThrows?: boolean;
    endThrows?: boolean;
  } = {},
) {
  const audio = new FakeAudio();
  const clock = { now: Date.UTC(2026, 11, 22, 12, 0, 0) };
  const pending: PendingLink[] = [];
  const requested: string[] = [];
  let counter = 0;
  const fetchLink = (
    trackId: string,
    signal: AbortSignal,
  ): Promise<StreamLink> =>
    new Promise((resolve, reject) => {
      requested.push(trackId);
      pending.push({ trackId, signal, resolve, reject });
      if (options.ignoreAbort !== true) {
        signal.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      }
    });
  const started: string[] = [];
  const ended: RecordedEnd[] = [];
  let endCalls = 0;
  const player = new PlayerController({
    audio,
    fetchLink,
    now: () => clock.now,
    onTrackStarted: (song) => {
      started.push(song.id);
      if (options.reportThrows === true) {
        throw new Error('the report failed');
      }
    },
    onListenEnded: (end) => {
      endCalls += 1;
      ended.push({
        id: end.track.id,
        outcome: end.outcome,
        listenedMs: end.listenedMs,
      });
      if (options.endThrows === true) {
        throw new Error('the report failed');
      }
    },
  });
  const linkFor = (trackId: string): StreamLink => {
    counter += 1;
    return {
      url: `https://cdn.example/${trackId}/${counter}`,
      expiresAt: new Date(clock.now + linkLifetimeMs).toISOString(),
    };
  };
  /** Answers the oldest unanswered link request. */
  const answer = async (): Promise<StreamLink> => {
    const next = pending.shift();
    if (next === undefined) {
      throw new Error('no link was requested');
    }
    const link = linkFor(next.trackId);
    next.resolve(link);
    await settle();
    return link;
  };
  const fail = async (error: unknown): Promise<void> => {
    const next = pending.shift();
    if (next === undefined) {
      throw new Error('no link was requested');
    }
    next.reject(error);
    await settle();
  };
  /** Plays tracks[index], answers the link, and lets the audio start. */
  const start = async (index = 0): Promise<StreamLink> => {
    player.playFrom(tracks, index);
    const link = await answer();
    audio.emit('playing');
    return link;
  };
  const status = () => player.getSnapshot().status;
  const message = () => player.getSnapshot().message;
  const current = () => player.getSnapshot().currentTrack?.id;
  return {
    started,
    ended,
    endCalls: () => endCalls,
    audio,
    clock,
    pending,
    requested,
    player,
    answer,
    fail,
    start,
    status,
    message,
    current,
  };
}

const apiError = (
  code: ConstructorParameters<typeof ApiError>[0]['code'],
  extra = {},
) => new ApiError({ status: 0, code, message: 'raw', ...extra });

describe('starting a track', () => {
  it('asks for a link, loads it into the audio and plays', async () => {
    const t = setup();
    t.player.playFrom(tracks, 1);
    expect(t.status()).toBe('loading');
    expect(t.current()).toBe('t2');
    expect(t.requested).toEqual(['t2']);
    const link = await t.answer();
    expect(t.audio.src).toBe(link.url);
    expect(t.audio.playCalls).toBe(1);
    t.audio.emit('playing');
    expect(t.status()).toBe('playing');
  });

  it('stops the old sound at once when another track is chosen, before the new link arrives', async () => {
    const t = setup();
    await t.start(0);
    const before = t.audio.pauseCalls;
    t.player.next();
    expect(t.audio.pauseCalls).toBe(before + 1);
    expect(t.status()).toBe('loading');
  });

  it('pausing while the next track waits for its link leaves nothing playing', async () => {
    const t = setup();
    await t.start(0);
    t.player.next();
    const before = t.audio.pauseCalls;
    t.player.toggle();
    expect(t.audio.pauseCalls).toBe(before + 1);
    expect(t.status()).toBe('paused');
  });

  it('uses the whole list as the queue and says what can come next', async () => {
    const t = setup();
    await t.start(0);
    const snapshot = t.player.getSnapshot();
    expect(snapshot.queue.map((item) => item.id)).toEqual(['t1', 't2', 't3']);
    expect(snapshot.canNext).toBe(true);
    expect(snapshot.canPrevious).toBe(true);
  });

  it('does nothing for an index that is not in the list', () => {
    const t = setup();
    t.player.playFrom(tracks, 9);
    expect(t.status()).toBe('idle');
    expect(t.requested).toEqual([]);
  });

  it('pressing play on the loaded track pauses and resumes it instead of starting over', async () => {
    const t = setup();
    await t.start(0);
    t.player.playFrom(tracks, 0);
    expect(t.status()).toBe('paused');
    expect(t.requested).toEqual(['t1']);
    t.player.playFrom(tracks, 0);
    expect(t.status()).toBe('playing');
    expect(t.requested).toEqual(['t1']);
  });

  it('a quick second choice wins: the first link is cancelled and never used', async () => {
    const t = setup();
    t.player.playFrom(tracks, 0);
    const first = t.pending[0];
    t.player.playFrom(tracks, 2);
    expect(first?.signal.aborted).toBe(true);
    await settle();
    // The first request was rejected by the abort; only the second is waiting.
    expect(t.pending.map((item) => item.trackId)).toEqual(['t1', 't3']);
    t.pending.shift();
    const link = await t.answer();
    expect(t.audio.src).toBe(link.url);
    expect(t.current()).toBe('t3');
    expect(t.audio.playCalls).toBe(1);
  });

  it('ignores a link that arrives after a newer choice, even from a service that ignores cancelling', async () => {
    const t = setup({ ignoreAbort: true });
    t.player.playFrom(tracks, 0);
    const stale = t.pending.shift();
    t.player.playFrom(tracks, 1);
    stale?.resolve({
      url: 'https://cdn.example/stale',
      expiresAt: new Date(t.clock.now + linkLifetimeMs).toISOString(),
    });
    await settle();
    expect(t.audio.src).toBe('');
    expect(t.audio.playCalls).toBe(0);
    expect(t.status()).toBe('loading');
  });

  it('ignores a failure that arrives after a newer choice', async () => {
    const t = setup({ ignoreAbort: true });
    t.player.playFrom(tracks, 0);
    const stale = t.pending.shift();
    t.player.playFrom(tracks, 1);
    stale?.reject(apiError('UPSTREAM_UNAVAILABLE'));
    await settle();
    expect(t.status()).toBe('loading');
    expect(t.message()).toBeUndefined();
    expect(t.current()).toBe('t2');
  });

  it('does not let a late link from an earlier start replace a later one that already plays', async () => {
    const t = setup({ ignoreAbort: true });
    t.player.playFrom(tracks, 0);
    const first = t.pending.shift();
    t.player.playFrom(tracks, 1);
    const second = await t.answer();
    first?.resolve({
      url: 'https://cdn.example/late',
      expiresAt: new Date(t.clock.now + linkLifetimeMs).toISOString(),
    });
    await settle();
    expect(t.audio.src).toBe(second.url);
  });

  it('asks the listener to press play when the browser refuses to start by itself', async () => {
    const t = setup();
    t.audio.playOutcome = 'blocked';
    t.player.playFrom(tracks, 0);
    await t.answer();
    expect(t.status()).toBe('paused');
    expect(t.message()).toBe('Press play to start.');
  });

  it('clears an old problem when a new track starts', async () => {
    const t = setup();
    t.player.playFrom(tracks, 0);
    await t.fail(apiError('UPSTREAM_UNAVAILABLE'));
    expect(t.message()).toMatch(/music service/);
    t.player.playFrom(tracks, 1);
    expect(t.message()).toBeUndefined();
  });
});

describe('position and length', () => {
  it('follows the audio and tells position listeners only', async () => {
    const t = setup();
    await t.start(0);
    const onState = vi.fn();
    const onPosition = vi.fn();
    t.player.subscribe(onState);
    t.player.subscribePosition(onPosition);
    t.audio.currentTime = 12.5;
    t.audio.emit('timeupdate');
    expect(t.player.getPosition().positionSeconds).toBe(12.5);
    expect(onPosition).toHaveBeenCalledTimes(1);
    expect(onState).not.toHaveBeenCalled();
  });

  it('uses the length from the catalog until the audio knows its own', async () => {
    const t = setup();
    await t.start(0);
    expect(t.player.getPosition().durationSeconds).toBe(200);
    t.audio.duration = 201.4;
    t.audio.emit('durationchange');
    expect(t.player.getPosition().durationSeconds).toBe(201.4);
  });

  it('ignores a length that is not a real number', async () => {
    const t = setup();
    await t.start(0);
    t.audio.duration = Number.POSITIVE_INFINITY;
    t.audio.emit('durationchange');
    expect(t.player.getPosition().durationSeconds).toBe(200);
  });
});

describe('pausing and resuming', () => {
  it('pauses the audio and resumes it with the same link while it is still good', async () => {
    const t = setup();
    await t.start(0);
    const before = t.audio.pauseCalls;
    t.player.toggle();
    expect(t.audio.pauseCalls).toBe(before + 1);
    expect(t.status()).toBe('paused');
    t.clock.now += 5 * minuteMs;
    t.player.toggle();
    expect(t.status()).toBe('playing');
    expect(t.audio.playCalls).toBe(2);
    expect(t.requested).toEqual(['t1']);
  });

  it('asks for a new link when resuming after the old one ran out, and carries on from the same second', async () => {
    const t = setup();
    await t.start(0);
    t.audio.currentTime = 95;
    t.audio.emit('timeupdate');
    t.player.toggle();
    t.clock.now += linkLifetimeMs;
    t.player.toggle();
    expect(t.requested).toEqual(['t1', 't1']);
    const link = await t.answer();
    expect(t.audio.src).toBe(link.url);
    t.audio.currentTime = 0;
    t.audio.emit('loadedmetadata');
    expect(t.audio.currentTime).toBe(95);
  });

  it('renews a link that is about to run out, not only one that already did', async () => {
    const t = setup();
    await t.start(0);
    t.player.toggle();
    t.clock.now += linkLifetimeMs - defaultPlayerSettings.refreshMarginMs + 1;
    t.player.toggle();
    expect(t.requested).toEqual(['t1', 't1']);
  });

  it('renews a link exactly when the margin begins', async () => {
    const t = setup();
    await t.start(0);
    t.player.toggle();
    t.clock.now += linkLifetimeMs - defaultPlayerSettings.refreshMarginMs;
    t.player.toggle();
    expect(t.requested).toEqual(['t1', 't1']);
  });

  it('does not renew a link with a safe margin left', async () => {
    const t = setup();
    await t.start(0);
    t.player.toggle();
    t.clock.now += linkLifetimeMs - defaultPlayerSettings.refreshMarginMs - 1;
    t.player.toggle();
    expect(t.requested).toEqual(['t1']);
  });

  it('treats a link whose date cannot be read as already expired', async () => {
    const t = setup();
    t.player.playFrom(tracks, 0);
    t.pending
      .shift()
      ?.resolve({ url: 'https://cdn.example/x', expiresAt: 'not a date' });
    await settle();
    t.audio.emit('playing');
    t.player.toggle();
    t.player.toggle();
    expect(t.requested).toEqual(['t1', 't1']);
  });

  it('pausing while the link is still being fetched stops the wait, and resume asks again', async () => {
    const t = setup();
    t.player.playFrom(tracks, 0);
    const waiting = t.pending[0];
    t.player.toggle();
    expect(waiting?.signal.aborted).toBe(true);
    expect(t.status()).toBe('paused');
    await settle();
    t.pending.length = 0;
    t.player.toggle();
    expect(t.requested).toEqual(['t1', 't1']);
    expect(t.status()).toBe('loading');
  });

  it('pausing while the audio is buffering pauses the audio', async () => {
    const t = setup();
    await t.start(0);
    t.audio.emit('waiting');
    expect(t.status()).toBe('loading');
    const before = t.audio.pauseCalls;
    t.player.toggle();
    expect(t.audio.pauseCalls).toBe(before + 1);
    expect(t.status()).toBe('paused');
    t.audio.emit('playing');
    expect(t.status()).toBe('playing');
  });

  it('follows a pause that did not come from our button (media keys, headphones)', async () => {
    const t = setup();
    await t.start(0);
    t.audio.emit('pause');
    expect(t.status()).toBe('paused');
  });

  it('does nothing when nothing is loaded', () => {
    const t = setup();
    t.player.toggle();
    expect(t.status()).toBe('idle');
    expect(t.audio.playCalls).toBe(0);
  });

  it('says to press play when resuming is refused', async () => {
    const t = setup();
    await t.start(0);
    t.player.toggle();
    t.audio.playOutcome = 'blocked';
    t.player.toggle();
    await settle();
    expect(t.status()).toBe('paused');
    expect(t.message()).toBe('Press play to start.');
  });
});

describe('the end of a track', () => {
  it('moves on to the next track by itself', async () => {
    const t = setup();
    await t.start(0);
    t.audio.emit('ended');
    expect(t.current()).toBe('t2');
    expect(t.requested).toEqual(['t1', 't2']);
  });

  it('does not flash "paused" when the browser sends pause just before ended', async () => {
    const t = setup();
    await t.start(0);
    t.audio.ended = true;
    t.audio.emit('pause');
    expect(t.status()).toBe('playing');
  });

  it('after the last track it stays there, paused at the start, and plays again from the top', async () => {
    const t = setup();
    await t.start(2);
    t.audio.currentTime = 199;
    t.audio.emit('timeupdate');
    t.audio.emit('ended');
    expect(t.status()).toBe('paused');
    expect(t.current()).toBe('t3');
    expect(t.player.getPosition().positionSeconds).toBe(0);
    expect(t.player.getSnapshot().canNext).toBe(false);
    t.player.toggle();
    expect(t.requested).toEqual(['t3', 't3']);
  });
});

describe('next and previous', () => {
  it('next goes forward, and does nothing at the end', async () => {
    const t = setup();
    await t.start(1);
    t.player.next();
    expect(t.current()).toBe('t3');
    await t.answer();
    t.audio.emit('playing');
    t.player.next();
    expect(t.current()).toBe('t3');
    expect(t.requested).toEqual(['t2', 't3']);
  });

  it('previous goes back a track when the song has only just begun', async () => {
    const t = setup();
    await t.start(1);
    t.audio.currentTime = 2;
    t.audio.emit('timeupdate');
    t.player.previous();
    expect(t.current()).toBe('t1');
  });

  it('previous restarts the song when it is well under way', async () => {
    const t = setup();
    await t.start(1);
    t.audio.currentTime = 40;
    t.audio.emit('timeupdate');
    t.player.previous();
    expect(t.current()).toBe('t2');
    expect(t.audio.currentTime).toBe(0);
    expect(t.requested).toEqual(['t2']);
  });

  it('previous on the first track restarts it', async () => {
    const t = setup();
    await t.start(0);
    t.audio.currentTime = 1;
    t.audio.emit('timeupdate');
    t.player.previous();
    expect(t.current()).toBe('t1');
    expect(t.audio.currentTime).toBe(0);
  });

  it('the boundary is exactly three seconds', async () => {
    const t = setup();
    await t.start(1);
    t.audio.currentTime = defaultPlayerSettings.restartAfterSeconds;
    t.audio.emit('timeupdate');
    t.player.previous();
    expect(t.current()).toBe('t1');
  });
});

describe('seeking', () => {
  it('jumps within a link that is still good', async () => {
    const t = setup();
    await t.start(0);
    t.player.seek(60);
    expect(t.audio.currentTime).toBe(60);
    expect(t.player.getPosition().positionSeconds).toBe(60);
    expect(t.requested).toEqual(['t1']);
  });

  it('keeps the jump inside the track', async () => {
    const t = setup();
    await t.start(0);
    t.player.seek(9999);
    expect(t.audio.currentTime).toBe(200);
    t.player.seek(-5);
    expect(t.audio.currentTime).toBe(0);
  });

  it('while playing with an expired link, gets a new link and starts there', async () => {
    const t = setup();
    await t.start(0);
    t.clock.now += linkLifetimeMs;
    t.player.seek(120);
    expect(t.requested).toEqual(['t1', 't1']);
    await t.answer();
    t.audio.emit('loadedmetadata');
    expect(t.audio.currentTime).toBe(120);
  });

  it('while paused with an expired link, stays paused and fetches the link only when resumed', async () => {
    const t = setup();
    await t.start(0);
    t.player.toggle();
    t.clock.now += linkLifetimeMs;
    t.player.seek(120);
    expect(t.requested).toEqual(['t1']);
    expect(t.status()).toBe('paused');
    expect(t.player.getPosition().positionSeconds).toBe(120);
    t.player.toggle();
    expect(t.requested).toEqual(['t1', 't1']);
    await t.answer();
    t.audio.emit('loadedmetadata');
    expect(t.audio.currentTime).toBe(120);
  });

  it('a jump made while the link is still being fetched is not lost', async () => {
    const t = setup();
    t.player.playFrom(tracks, 0);
    t.player.seek(50);
    await settle();
    t.pending.splice(0, t.pending.length - 1);
    await t.answer();
    t.audio.emit('loadedmetadata');
    expect(t.audio.currentTime).toBe(50);
  });

  it('does nothing when nothing is loaded', () => {
    const t = setup();
    t.player.seek(30);
    expect(t.audio.currentTime).toBe(0);
  });
});

describe('when the audio fails midway', () => {
  it('gets one new link and carries on from the same second', async () => {
    const t = setup();
    await t.start(0);
    t.audio.currentTime = 321;
    t.audio.emit('error');
    expect(t.status()).toBe('loading');
    expect(t.requested).toEqual(['t1', 't1']);
    const link = await t.answer();
    expect(t.audio.src).toBe(link.url);
    t.audio.currentTime = 0;
    t.audio.emit('loadedmetadata');
    expect(t.audio.currentTime).toBe(321);
    t.audio.emit('playing');
    expect(t.status()).toBe('playing');
  });

  it('keeps the place it was about to jump to when the audio fails before it has even loaded', async () => {
    const t = setup();
    await t.start(0);
    t.clock.now += linkLifetimeMs;
    t.player.seek(120);
    await t.answer();
    // The new file fails before its length is known, so the browser still reports 0.
    t.audio.currentTime = 0;
    t.audio.emit('error');
    await t.answer();
    t.audio.emit('loadedmetadata');
    expect(t.audio.currentTime).toBe(120);
  });

  it('does not loop: a second failure before it plays again is reported', async () => {
    const t = setup();
    await t.start(0);
    t.audio.emit('error');
    await t.answer();
    t.audio.emit('error');
    expect(t.status()).toBe('error');
    expect(t.message()).toBe('Playback failed. Try again.');
    expect(t.requested).toEqual(['t1', 't1']);
  });

  it('can recover again later, once the track has played after the last recovery', async () => {
    const t = setup();
    await t.start(0);
    t.audio.emit('error');
    await t.answer();
    t.audio.emit('playing');
    t.audio.emit('error');
    expect(t.status()).toBe('loading');
    expect(t.requested).toEqual(['t1', 't1', 't1']);
  });

  it('the listener can retry after a failure', async () => {
    const t = setup();
    await t.start(0);
    t.audio.emit('error');
    await t.answer();
    t.audio.emit('error');
    t.player.toggle();
    expect(t.status()).toBe('loading');
    expect(t.requested).toHaveLength(3);
  });

  it('does not start the music again if the audio fails while paused; the next play gets a new link', async () => {
    const t = setup();
    await t.start(0);
    t.player.toggle();
    t.audio.emit('error');
    expect(t.status()).toBe('paused');
    expect(t.requested).toEqual(['t1']);
    t.player.toggle();
    expect(t.requested).toEqual(['t1', 't1']);
  });

  it('ignores the error browsers raise when the source is cleared', async () => {
    const t = setup();
    await t.start(0);
    t.player.stop();
    t.audio.emit('error');
    expect(t.status()).toBe('idle');
    expect(t.requested).toEqual(['t1']);
  });
});

describe('when the play link cannot be had', () => {
  it('skips a removed track with a notice and plays the next one', async () => {
    const t = setup();
    t.player.playFrom(tracks, 0);
    await t.fail(apiError('TRACK_UNAVAILABLE'));
    expect(t.current()).toBe('t2');
    expect(t.requested).toEqual(['t1', 't2']);
    expect(t.message()).toBe(
      '"Song t1" isn\'t available. Skipped to the next track.',
    );
    await t.answer();
    t.audio.emit('playing');
    expect(t.message()).toBeUndefined();
  });

  it('reports a removed track when it was the last one', async () => {
    const t = setup();
    t.player.playFrom(tracks, 2);
    await t.fail(apiError('TRACK_UNAVAILABLE'));
    expect(t.status()).toBe('error');
    expect(t.message()).toBe("This track isn't available.");
    expect(t.current()).toBe('t3');
  });

  it('stops after several removed tracks in a row instead of hammering the service', async () => {
    const many = Array.from({ length: 8 }, (_unused, index) =>
      track(`m${index}`),
    );
    const t = setup();
    t.player.playFrom(many, 0);
    for (let attempt = 0; attempt < 5; attempt++) {
      if (t.status() === 'error') {
        break;
      }
      await t.fail(apiError('TRACK_UNAVAILABLE'));
    }
    expect(t.status()).toBe('error');
    expect(t.message()).toBe("Several tracks in a row aren't available.");
    expect(t.requested).toHaveLength(
      defaultPlayerSettings.maxConsecutiveSkips + 1,
    );
  });

  it('counts skips again after something plays', async () => {
    const many = Array.from({ length: 8 }, (_unused, index) =>
      track(`m${index}`),
    );
    const t = setup();
    t.player.playFrom(many, 0);
    await t.fail(apiError('TRACK_UNAVAILABLE'));
    await t.fail(apiError('TRACK_UNAVAILABLE'));
    await t.answer();
    t.audio.emit('playing');
    t.audio.emit('ended');
    await t.fail(apiError('TRACK_UNAVAILABLE'));
    await t.fail(apiError('TRACK_UNAVAILABLE'));
    await t.fail(apiError('TRACK_UNAVAILABLE'));
    expect(t.status()).toBe('loading');
  });

  it.each([
    ['UPSTREAM_UNAVAILABLE', /music service/],
    ['NETWORK_ERROR', /Can't reach/],
    ['SERVICE_UNAVAILABLE', /temporarily unavailable/],
  ] as const)(
    'shows the problem for %s and stays on the track',
    async (code, words) => {
      const t = setup();
      t.player.playFrom(tracks, 0);
      await t.fail(apiError(code));
      expect(t.status()).toBe('error');
      expect(t.message()).toMatch(words);
      expect(t.current()).toBe('t1');
      expect(t.requested).toEqual(['t1']);
    },
  );

  it('says how long to wait when rate limited', async () => {
    const t = setup();
    t.player.playFrom(tracks, 0);
    await t.fail(apiError('RATE_LIMITED', { retryAfterSeconds: 30 }));
    expect(t.message()).toBe('Too many requests. Try again in 30 seconds.');
  });

  it('retries the same track when the listener presses play again', async () => {
    const t = setup();
    t.player.playFrom(tracks, 0);
    await t.fail(apiError('UPSTREAM_UNAVAILABLE'));
    t.player.toggle();
    expect(t.status()).toBe('loading');
    expect(t.requested).toEqual(['t1', 't1']);
    await t.answer();
    t.audio.emit('playing');
    expect(t.status()).toBe('playing');
    expect(t.message()).toBeUndefined();
  });

  it('does not report a cancelled request as a failure', async () => {
    const t = setup();
    t.player.playFrom(tracks, 0);
    t.player.stop();
    await settle();
    expect(t.status()).toBe('idle');
    expect(t.message()).toBeUndefined();
  });
});

describe('volume and stopping', () => {
  it('sets the audio volume, kept between 0 and 1', () => {
    const t = setup();
    t.player.setVolume(0.4);
    expect(t.audio.volume).toBe(0.4);
    expect(t.player.getSnapshot().volume).toBe(0.4);
    t.player.setVolume(7);
    expect(t.audio.volume).toBe(1);
    t.player.setVolume(-1);
    expect(t.audio.volume).toBe(0);
  });

  it('stop empties the player, cancels a pending link and silences the audio', async () => {
    const t = setup();
    await t.start(0);
    t.player.playFrom(tracks, 1);
    const waiting = t.pending[0];
    const before = t.audio.pauseCalls;
    t.player.stop();
    expect(waiting?.signal.aborted).toBe(true);
    expect(t.audio.pauseCalls).toBe(before + 1);
    expect(t.audio.src).toBe('');
    const snapshot = t.player.getSnapshot();
    expect(snapshot.status).toBe('idle');
    expect(snapshot.queue).toEqual([]);
    expect(snapshot.currentTrack).toBeUndefined();
    expect(t.player.getPosition()).toEqual({
      positionSeconds: 0,
      durationSeconds: 0,
    });
  });

  it('keeps the volume when it stops', () => {
    const t = setup();
    t.player.setVolume(0.3);
    t.player.stop();
    expect(t.player.getSnapshot().volume).toBe(0.3);
  });
});

describe('subscribing', () => {
  it('tells listeners about changes until they unsubscribe', async () => {
    const t = setup();
    const listener = vi.fn();
    const unsubscribe = t.player.subscribe(listener);
    t.player.playFrom(tracks, 0);
    expect(listener).toHaveBeenCalled();
    listener.mockClear();
    unsubscribe();
    t.player.setVolume(0.5);
    expect(listener).not.toHaveBeenCalled();
  });

  it('hands out the same snapshot until something changes', async () => {
    const t = setup();
    await t.start(0);
    const before = t.player.getSnapshot();
    t.audio.currentTime = 5;
    t.audio.emit('timeupdate');
    expect(t.player.getSnapshot()).toBe(before);
    t.player.setVolume(0.2);
    expect(t.player.getSnapshot()).not.toBe(before);
  });

  it('dispose stops the audio and removes every listener it added', async () => {
    const t = setup();
    await t.start(0);
    expect(t.audio.listenerCount()).toBeGreaterThan(0);
    t.player.dispose();
    expect(t.audio.listenerCount()).toBe(0);
    expect(t.audio.src).toBe('');
  });
});

describe('reporting that a song started playing', () => {
  it('reports the chosen song once, when it really plays (not when it is only loading)', async () => {
    const t = setup();
    t.player.playFrom(tracks, 1);
    expect(t.started).toEqual([]);
    await t.answer();
    expect(t.started).toEqual([]);
    t.audio.emit('playing');
    expect(t.started).toEqual(['t2']);
  });

  it('does not report again when playing carries on after buffering', async () => {
    const t = setup();
    await t.start(0);
    t.audio.emit('waiting');
    t.audio.emit('playing');
    t.audio.emit('waiting');
    t.audio.emit('playing');
    expect(t.started).toEqual(['t1']);
  });

  it('does not report a pause and a resume', async () => {
    const t = setup();
    await t.start(0);
    t.player.toggle();
    t.player.toggle();
    t.audio.emit('playing');
    expect(t.started).toEqual(['t1']);
  });

  it('does not report a resume that needed a new play link, nor a jump that did', async () => {
    const t = setup();
    await t.start(0);
    t.player.toggle();
    t.clock.now += linkLifetimeMs;
    t.player.toggle();
    await t.answer();
    t.audio.emit('playing');
    t.clock.now += linkLifetimeMs;
    t.player.seek(100);
    await t.answer();
    t.audio.emit('playing');
    expect(t.started).toEqual(['t1']);
  });

  it('does not report when the audio fails midway and carries on from a new link', async () => {
    const t = setup();
    await t.start(0);
    t.audio.emit('error');
    await t.answer();
    t.audio.emit('playing');
    expect(t.started).toEqual(['t1']);
  });

  it('reports each song that comes next, one after another', async () => {
    const t = setup();
    await t.start(0);
    t.audio.emit('ended');
    await t.answer();
    t.audio.emit('playing');
    t.player.next();
    await t.answer();
    t.audio.emit('playing');
    expect(t.started).toEqual(['t1', 't2', 't3']);
  });

  it('reports the song "previous" goes back to, but not a restart of the same song', async () => {
    const t = setup();
    await t.start(1);
    t.audio.currentTime = 1;
    t.audio.emit('timeupdate');
    t.player.previous();
    await t.answer();
    t.audio.emit('playing');
    expect(t.started).toEqual(['t2', 't1']);
    t.audio.currentTime = 50;
    t.audio.emit('timeupdate');
    t.player.previous();
    expect(t.started).toEqual(['t2', 't1']);
  });

  it('pressing play on the loaded song (pause and resume) is not a new start', async () => {
    const t = setup();
    await t.start(0);
    t.player.playFrom(tracks, 0);
    t.player.playFrom(tracks, 0);
    t.audio.emit('playing');
    expect(t.started).toEqual(['t1']);
  });

  it('reports a retry once, when the song finally plays after the link failed', async () => {
    const t = setup();
    t.player.playFrom(tracks, 0);
    await t.fail(apiError('UPSTREAM_UNAVAILABLE'));
    expect(t.started).toEqual([]);
    t.player.toggle();
    await t.answer();
    t.audio.emit('playing');
    expect(t.started).toEqual(['t1']);
  });

  it('does not report a song that was skipped because it was taken down, only the one that plays', async () => {
    const t = setup();
    t.player.playFrom(tracks, 0);
    await t.fail(apiError('TRACK_UNAVAILABLE'));
    await t.answer();
    t.audio.emit('playing');
    expect(t.started).toEqual(['t2']);
  });

  it('does not report a song that never plays', async () => {
    const t = setup();
    t.player.playFrom(tracks, 0);
    await t.fail(apiError('UPSTREAM_UNAVAILABLE'));
    t.player.stop();
    expect(t.started).toEqual([]);
  });

  it('does not report a song started and then stopped before it played', async () => {
    const t = setup();
    t.player.playFrom(tracks, 0);
    await t.answer();
    t.player.stop();
    t.audio.emit('playing');
    expect(t.started).toEqual([]);
  });

  it('keeps playing when the report itself fails', async () => {
    const t = setup({ reportThrows: true });
    await t.start(0);
    expect(t.status()).toBe('playing');
    expect(t.started).toEqual(['t1']);
  });
});

describe('measuring how long a song was listened to', () => {
  const sec = 1000;

  it('reports a skip with the time it played, and starts the next song', async () => {
    const t = setup();
    await t.start(0);
    t.clock.now += 30 * sec;
    t.player.next();
    expect(t.ended).toEqual([
      { id: 't1', outcome: 'skipped', listenedMs: 30_000 },
    ]);
    await t.answer();
    t.audio.emit('playing');
    expect(t.started).toEqual(['t1', 't2']);
  });

  it('reports a song that played to its end as completed, then the next one starts', async () => {
    const t = setup();
    await t.start(0);
    t.clock.now += 200 * sec;
    t.audio.emit('pause');
    t.audio.ended = true;
    t.audio.emit('ended');
    expect(t.ended).toEqual([
      { id: 't1', outcome: 'completed', listenedMs: 200_000 },
    ]);
    await t.answer();
    t.audio.emit('playing');
    expect(t.started).toEqual(['t1', 't2']);
  });

  it('reports the end of the last song once, and playing it again is a new listen', async () => {
    const t = setup();
    await t.start(2);
    t.clock.now += 60 * sec;
    t.audio.ended = true;
    t.audio.emit('ended');
    expect(t.ended).toEqual([
      { id: 't3', outcome: 'completed', listenedMs: 60_000 },
    ]);
    t.audio.ended = false;
    t.player.toggle();
    await t.answer();
    t.audio.emit('playing');
    expect(t.started).toEqual(['t3', 't3']);
    t.clock.now += 5 * sec;
    t.player.next();
    t.player.stop();
    expect(t.ended.map((end) => end.listenedMs)).toEqual([60_000, 5_000]);
  });

  it('does not count the time spent paused', async () => {
    const t = setup();
    await t.start(0);
    t.clock.now += 10 * sec;
    t.player.toggle();
    t.audio.emit('pause');
    t.clock.now += 600 * sec;
    t.player.toggle();
    t.audio.emit('playing');
    t.clock.now += 5 * sec;
    t.player.next();
    expect(t.ended).toEqual([
      { id: 't1', outcome: 'skipped', listenedMs: 15_000 },
    ]);
  });

  it('stops counting the moment pause is pressed, before the audio element says it has paused', async () => {
    const t = setup();
    await t.start(0);
    t.clock.now += 10 * sec;
    // The browser reports "pause" a little later, and not at all in this test.
    t.player.toggle();
    t.clock.now += 600 * sec;
    t.player.stop();
    expect(t.ended[0]?.listenedMs).toBe(10_000);
  });

  it('does not count the time spent buffering', async () => {
    const t = setup();
    await t.start(0);
    t.clock.now += 10 * sec;
    t.audio.emit('waiting');
    t.clock.now += 20 * sec;
    t.audio.emit('playing');
    t.clock.now += 5 * sec;
    t.player.next();
    expect(t.ended[0]?.listenedMs).toBe(15_000);
  });

  it('is not changed by seeking: it counts time, not position', async () => {
    const t = setup();
    await t.start(0);
    t.clock.now += 10 * sec;
    t.player.seek(150);
    t.clock.now += 10 * sec;
    t.player.seek(0);
    t.clock.now += 10 * sec;
    t.player.next();
    expect(t.ended[0]?.listenedMs).toBe(30_000);
  });

  it('is one listen across an audio error and the new link that carries on', async () => {
    const t = setup();
    await t.start(0);
    t.clock.now += 10 * sec;
    t.audio.emit('error');
    t.clock.now += 4 * sec;
    await t.answer();
    t.audio.emit('playing');
    t.clock.now += 6 * sec;
    expect(t.ended).toEqual([]);
    t.player.next();
    expect(t.ended).toEqual([
      { id: 't1', outcome: 'skipped', listenedMs: 16_000 },
    ]);
    expect(t.started).toEqual(['t1']);
  });

  it('is one listen across a pause that needed a new play link', async () => {
    const t = setup();
    await t.start(0);
    t.clock.now += 10 * sec;
    t.player.toggle();
    t.audio.emit('pause');
    t.clock.now += linkLifetimeMs;
    t.player.toggle();
    t.clock.now += 3 * sec;
    await t.answer();
    t.audio.emit('playing');
    t.clock.now += 5 * sec;
    t.player.next();
    expect(t.ended[0]?.listenedMs).toBe(15_000);
    expect(t.started).toEqual(['t1']);
  });

  it('does not count the time spent fetching a new play link after a seek', async () => {
    const t = setup();
    // A long song, so the ten minutes below are not cut short by the song's length.
    t.player.playFrom([track('long', 2 * 60 * minuteMs)], 0);
    await t.answer();
    t.audio.emit('playing');
    t.clock.now += 10 * sec + linkLifetimeMs;
    t.player.seek(100);
    // The old sound is stopped while the new link is on its way; that wait is not listening.
    t.clock.now += 25 * sec;
    await t.answer();
    t.audio.emit('playing');
    t.clock.now += 5 * sec;
    t.player.stop();
    expect(t.ended[0]?.listenedMs).toBe(10_000 + linkLifetimeMs + 5_000);
  });

  it('reports a different song chosen from a list as a skip of the one playing', async () => {
    const t = setup();
    await t.start(0);
    t.clock.now += 20 * sec;
    t.player.playFrom(tracks, 2);
    expect(t.ended).toEqual([
      { id: 't1', outcome: 'skipped', listenedMs: 20_000 },
    ]);
  });

  it('does not end the listen when the loaded song is paused or resumed from the list', async () => {
    const t = setup();
    await t.start(0);
    t.clock.now += 8 * sec;
    t.player.playFrom(tracks, 0);
    t.player.playFrom(tracks, 0);
    expect(t.ended).toEqual([]);
  });

  it('reports "previous" going back as a skip, and a restart of the same song as nothing', async () => {
    const t = setup();
    await t.start(1);
    t.clock.now += 2 * sec;
    t.audio.currentTime = 1;
    t.audio.emit('timeupdate');
    t.player.previous();
    expect(t.ended).toEqual([
      { id: 't2', outcome: 'skipped', listenedMs: 2_000 },
    ]);
    await t.answer();
    t.audio.emit('playing');
    t.clock.now += 60 * sec;
    t.audio.currentTime = 50;
    t.audio.emit('timeupdate');
    t.player.previous();
    expect(t.ended).toHaveLength(1);
  });

  it('sends nothing for a song skipped before it began playing', async () => {
    const t = setup();
    t.player.playFrom(tracks, 0);
    t.player.next();
    t.player.next();
    expect(t.ended).toEqual([]);
    await t.answer();
    expect(t.started).toEqual([]);
  });

  it('reports stop() as stopped, with the time so far', async () => {
    const t = setup();
    await t.start(0);
    t.clock.now += 12 * sec;
    t.player.stop();
    expect(t.ended).toEqual([
      { id: 't1', outcome: 'stopped', listenedMs: 12_000 },
    ]);
  });

  it('reports stop() while paused with the time before the pause, and nothing when nothing played', async () => {
    const t = setup();
    t.player.stop();
    expect(t.ended).toEqual([]);
    // Not even a call: nothing is told about a listen that never was.
    expect(t.endCalls()).toBe(0);
    await t.start(0);
    t.clock.now += 9 * sec;
    t.player.toggle();
    t.audio.emit('pause');
    t.clock.now += 100 * sec;
    t.player.stop();
    expect(t.ended).toEqual([
      { id: 't1', outcome: 'stopped', listenedMs: 9_000 },
    ]);
    t.player.stop();
    expect(t.ended).toHaveLength(1);
  });

  it('endCurrentListen reports a stop once and leaves the queue and the audio alone', async () => {
    const t = setup();
    await t.start(0);
    t.clock.now += 7 * sec;
    t.player.endCurrentListen();
    expect(t.ended).toEqual([
      { id: 't1', outcome: 'stopped', listenedMs: 7_000 },
    ]);
    t.player.endCurrentListen();
    expect(t.ended).toHaveLength(1);
    expect(t.player.getSnapshot().queue).toHaveLength(3);
    expect(t.player.getSnapshot().currentTrack?.id).toBe('t1');
  });

  it('reports a song that became unavailable midway as stopped, then plays the next', async () => {
    const t = setup();
    await t.start(0);
    t.clock.now += 10 * sec;
    t.audio.emit('error');
    await t.fail(apiError('TRACK_UNAVAILABLE'));
    expect(t.ended).toEqual([
      { id: 't1', outcome: 'stopped', listenedMs: 10_000 },
    ]);
    expect(t.requested.at(-1)).toBe('t2');
  });

  it('never reports a longer time than the song plus the slack', async () => {
    const t = setup();
    await t.start(0);
    t.clock.now += 30 * minuteMs;
    t.player.next();
    expect(t.ended[0]?.listenedMs).toBe(200_000 + 60_000);
  });

  it('counts a pause that arrives right before the end only once', async () => {
    const t = setup();
    await t.start(0);
    t.clock.now += 100 * sec;
    t.audio.emit('pause');
    t.clock.now += 30 * sec;
    t.audio.emit('ended');
    expect(t.ended[0]?.listenedMs).toBe(100_000);
  });

  it('carries on playing when reporting an end fails', async () => {
    const t = setup({ endThrows: true });
    await t.start(0);
    t.clock.now += 10 * sec;
    t.player.next();
    await t.answer();
    t.audio.emit('playing');
    expect(t.current()).toBe('t2');
    expect(t.status()).toBe('playing');
    expect(t.started).toEqual(['t1', 't2']);
  });
});
