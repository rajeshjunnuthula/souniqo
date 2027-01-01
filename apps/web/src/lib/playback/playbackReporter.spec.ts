import {
  playbackEventMaxAgeMs,
  type PlaybackEventRequest,
  type Track,
} from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import { ApiError, type ClientErrorCode } from '../api/apiError';
import type { ListenEnd } from '../player/listenTracker';
import type { StorageLike } from '../player/volumeStorage';
import { defaultRetrySettings } from './failureHandling';
import { outboxMaxEntries, outboxStorageKey, type OutboxEntry } from './outbox';
import { PlaybackReporter } from './playbackReporter';

const uuid = (n: number): string =>
  `019b2c00-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const song = (n = 1): Track => ({
  id: uuid(500 + n),
  title: `Song ${n}`,
  artistName: 'Artist',
  albumName: null,
  artworkUrl: null,
  durationMs: 200_000,
  genre: null,
});

class MemoryStorage implements StorageLike {
  readonly values = new Map<string, string>();
  throwOnRead = false;
  getItem(key: string): string | null {
    if (this.throwOnRead) {
      throw new Error('blocked');
    }
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
  saved(): OutboxEntry[] {
    const text = this.values.get(outboxStorageKey);
    return text === undefined ? [] : (JSON.parse(text) as OutboxEntry[]);
  }
}

const failure = (
  status: number,
  code: ClientErrorCode = 'INTERNAL_ERROR',
  retryAfterSeconds?: number,
) => new ApiError({ status, code, message: 'raw', retryAfterSeconds });

interface InFlight {
  event: PlaybackEventRequest;
  resolve: () => void;
  reject: (error: unknown) => void;
}
interface Timer {
  run: () => void;
  delayMs: number;
  cancelled: boolean;
}

const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

/** `idBase` keeps the ids of two pretend tabs apart, as random ids would be. */
function setup(
  storage: StorageLike | undefined = new MemoryStorage(),
  idBase = 0,
) {
  const clock = { now: Date.UTC(2026, 11, 24, 10, 0, 0) };
  const inFlight: InFlight[] = [];
  const timers: Timer[] = [];
  const sentLog: PlaybackEventRequest[] = [];
  let ids = idBase;
  const reporter = new PlaybackReporter({
    send: (event) =>
      new Promise<unknown>((resolve, reject) => {
        sentLog.push(event);
        inFlight.push({
          event,
          resolve: () => {
            resolve(undefined);
          },
          reject,
        });
      }),
    storage,
    now: () => clock.now,
    newId: () => {
      ids += 1;
      return uuid(ids);
    },
    setTimer: (run, delayMs) => {
      const timer: Timer = { run, delayMs, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
  });
  const answerOk = async (): Promise<void> => {
    inFlight.shift()?.resolve();
    await settle();
  };
  const answerError = async (error: unknown): Promise<void> => {
    inFlight.shift()?.reject(error);
    await settle();
  };
  /** Fires the oldest timer that is still waiting. */
  const fireTimer = async (): Promise<number> => {
    const timer = timers.find((item) => !item.cancelled);
    if (timer === undefined) {
      throw new Error('no timer is waiting');
    }
    timer.cancelled = true;
    timer.run();
    await settle();
    return timer.delayMs;
  };
  const waitingTimers = (): Timer[] => timers.filter((item) => !item.cancelled);
  const ended = (
    n = 1,
    outcome: ListenEnd['outcome'] = 'completed',
    listenedMs = 1_000,
  ): ListenEnd => ({
    track: song(n),
    outcome,
    listenedMs,
  });
  return {
    reporter,
    clock,
    inFlight,
    sentLog,
    timers,
    waitingTimers,
    answerOk,
    answerError,
    fireTimer,
    ended,
    storage,
  };
}

describe('what is sent', () => {
  it('sends a started event with a fresh id, the song and the time it happened', async () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    expect(t.sentLog).toEqual([
      {
        type: 'started',
        eventId: uuid(1),
        trackId: song(1).id,
        occurredAt: '2026-12-24T10:00:00.000Z',
      },
    ]);
  });

  it('sends an ended event with its outcome and listened time', () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.clock.now += 61_500;
    t.reporter.listenEnded(t.ended(2, 'skipped', 4_321));
    expect(t.sentLog).toEqual([
      {
        type: 'ended',
        eventId: uuid(1),
        trackId: song(2).id,
        occurredAt: '2026-12-24T10:01:01.500Z',
        outcome: 'skipped',
        listenedMs: 4_321,
      },
    ]);
  });

  it('gives every event its own id', () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    t.reporter.listenEnded(t.ended());
    t.reporter.trackStarted(song(2));
    const ids =
      t.storage instanceof MemoryStorage
        ? t.storage.saved().map((item) => item.event.eventId)
        : [];
    expect(new Set(ids).size).toBe(3);
  });

  it('never sends or stores an event that fails our own check', () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.reporter.listenEnded(t.ended(1, 'completed', -5));
    t.reporter.listenEnded(t.ended(1, 'completed', Number.NaN));
    t.reporter.listenEnded(t.ended(1, 'completed', 1.5));
    expect(t.sentLog).toEqual([]);
    expect(t.storage instanceof MemoryStorage && t.storage.saved()).toEqual([]);
  });

  it('forgets an event that happens while nobody is logged in', () => {
    const t = setup();
    t.reporter.trackStarted(song(1));
    expect(t.sentLog).toEqual([]);
    expect(t.storage instanceof MemoryStorage && t.storage.saved()).toEqual([]);
    t.reporter.setUser('alice');
    expect(t.sentLog).toEqual([]);
  });
});

describe('sending in order, one at a time', () => {
  it('waits for the first answer before sending the second', async () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    t.reporter.listenEnded(t.ended(1));
    t.reporter.trackStarted(song(2));
    expect(t.sentLog.map((event) => event.type)).toEqual(['started']);
    await t.answerOk();
    expect(t.sentLog.map((event) => event.type)).toEqual(['started', 'ended']);
    await t.answerOk();
    expect(t.sentLog.map((event) => event.eventId)).toEqual([
      uuid(1),
      uuid(2),
      uuid(3),
    ]);
  });

  it('removes an event from the saved list once it is accepted, and only then', async () => {
    const t = setup();
    const storage = t.storage as MemoryStorage;
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    expect(storage.saved()).toHaveLength(1);
    await t.answerOk();
    expect(storage.saved()).toEqual([]);
  });

  it('sends nothing more when everything has been accepted', async () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    await t.answerOk();
    expect(t.inFlight).toEqual([]);
    expect(t.waitingTimers()).toEqual([]);
  });
});

describe('when the server does not take an event', () => {
  it('keeps it, waits 1 s, 2 s, 4 s and so on, and starts again at 1 s after a success', async () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    const delays: number[] = [];
    for (let n = 0; n < 4; n++) {
      await t.answerError(failure(0, 'NETWORK_ERROR'));
      delays.push(await t.fireTimer());
    }
    expect(delays).toEqual([1_000, 2_000, 4_000, 8_000]);
    await t.answerOk();
    t.reporter.trackStarted(song(2));
    await t.answerError(failure(503, 'SERVICE_UNAVAILABLE'));
    expect(t.waitingTimers().map((timer) => timer.delayMs)).toEqual([1_000]);
    expect((t.storage as MemoryStorage).saved()).toHaveLength(1);
  });

  it('never waits more than a minute', async () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    let last = 0;
    for (let n = 0; n < 12; n++) {
      await t.answerError(failure(0, 'NETWORK_ERROR'));
      last = await t.fireTimer();
    }
    expect(last).toBe(defaultRetrySettings.maxDelayMs);
  });

  it('does not send the next event while it is waiting to try the first again', async () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    await t.answerError(failure(0, 'NETWORK_ERROR'));
    t.reporter.trackStarted(song(2));
    expect(t.inFlight).toEqual([]);
    await t.fireTimer();
    expect(t.inFlight.map((item) => item.event.eventId)).toEqual([uuid(1)]);
  });

  it('uses the wait a "too many requests" answer asks for', async () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    await t.answerError(failure(429, 'RATE_LIMITED', 20));
    expect(t.waitingTimers().map((timer) => timer.delayMs)).toEqual([20_000]);
  });

  it.each([
    ['an invalid event (400)', failure(400, 'VALIDATION_ERROR')],
    ['a song that is gone (404)', failure(404, 'NOT_FOUND')],
  ])(
    'forgets an event the server says can never be accepted (%s), and goes on to the next',
    async (_label, error) => {
      const t = setup();
      t.reporter.setUser('alice');
      t.reporter.trackStarted(song(1));
      t.reporter.trackStarted(song(2));
      await t.answerError(error);
      expect(
        (t.storage as MemoryStorage).saved().map((item) => item.event.eventId),
      ).toEqual([uuid(2)]);
      expect(t.sentLog.map((event) => event.eventId)).toEqual([
        uuid(1),
        uuid(2),
      ]);
      expect(t.waitingTimers()).toEqual([]);
    },
  );

  it('lets an event go after the server has choked on it five times, so the ones behind it get through', async () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    t.reporter.trackStarted(song(2));
    for (let n = 0; n < 4; n++) {
      await t.answerError(failure(500));
      expect((t.storage as MemoryStorage).saved()[0]?.attempts).toBe(n + 1);
      await t.fireTimer();
    }
    await t.answerError(failure(500));
    expect(
      (t.storage as MemoryStorage).saved().map((item) => item.event.eventId),
    ).toEqual([uuid(2)]);
    expect(t.inFlight.map((item) => item.event.eventId)).toEqual([uuid(2)]);
  });

  it('does not count a busy server (503) or a lost network as a choke, however long it lasts', async () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    for (let n = 0; n < 12; n++) {
      await t.answerError(
        n % 2 === 0
          ? failure(503, 'SERVICE_UNAVAILABLE')
          : failure(0, 'NETWORK_ERROR'),
      );
      await t.fireTimer();
    }
    expect((t.storage as MemoryStorage).saved()).toHaveLength(1);
    expect((t.storage as MemoryStorage).saved()[0]?.attempts).toBe(0);
  });

  it('keeps an event and stops asking when the server says nobody is logged in', async () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    await t.answerError(failure(401, 'UNAUTHENTICATED'));
    expect(t.waitingTimers()).toEqual([]);
    expect((t.storage as MemoryStorage).saved()).toHaveLength(1);
    t.reporter.trackStarted(song(2));
    expect(t.inFlight).toEqual([]);
  });

  it('tries held events again when asked to (the browser came back, or the page was shown)', async () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    await t.answerError(failure(401, 'UNAUTHENTICATED'));
    t.reporter.flush();
    expect(t.inFlight.map((item) => item.event.eventId)).toEqual([uuid(1)]);
  });

  it('sends at once on flush instead of waiting out a pause', async () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    await t.answerError(failure(0, 'NETWORK_ERROR'));
    expect(t.waitingTimers()).toHaveLength(1);
    t.reporter.flush();
    expect(t.waitingTimers()).toEqual([]);
    expect(t.inFlight).toHaveLength(1);
  });
});

describe('whose events they are', () => {
  it('sends a previous visit’s events when the same person logs in again', async () => {
    const storage = new MemoryStorage();
    const first = setup(storage);
    first.reporter.setUser('alice');
    first.reporter.trackStarted(song(1));
    first.reporter.listenEnded(first.ended(1));
    const second = setup(storage);
    second.reporter.setUser('alice');
    expect(second.sentLog.map((event) => event.type)).toEqual(['started']);
    await second.answerOk();
    expect(second.sentLog.map((event) => event.type)).toEqual([
      'started',
      'ended',
    ]);
  });

  it('never sends one person’s events as another person, and keeps them for their owner', async () => {
    const storage = new MemoryStorage();
    const a = setup(storage);
    a.reporter.setUser('alice');
    a.reporter.trackStarted(song(1));
    const b = setup(storage);
    b.reporter.setUser('bob');
    expect(b.sentLog).toEqual([]);
    b.reporter.trackStarted(song(2));
    expect(b.sentLog.map((event) => event.trackId)).toEqual([song(2).id]);
    await b.answerOk();
    expect(
      storage.saved().map((item) => [item.userId, item.event.trackId]),
    ).toEqual([['alice', song(1).id]]);
    const c = setup(storage);
    c.reporter.setUser('alice');
    expect(c.sentLog.map((event) => event.trackId)).toEqual([song(1).id]);
  });

  it('sends nothing while nobody is logged in, and goes on when somebody does', async () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    await t.answerError(failure(0, 'NETWORK_ERROR'));
    t.reporter.setUser(undefined);
    await t.fireTimer().catch(() => undefined);
    expect(t.inFlight).toEqual([]);
    t.reporter.setUser('alice');
    expect(t.inFlight).toHaveLength(1);
  });

  it('credits an event to the person who was logged in when it happened, even if they log out right after', () => {
    const storage = new MemoryStorage();
    const t = setup(storage);
    t.reporter.setUser('alice');
    t.reporter.listenEnded(t.ended(1, 'stopped', 9_000));
    t.reporter.setUser(undefined);
    expect(storage.saved().map((item) => item.userId)).toEqual(['alice']);
  });

  it('starts fresh when a different person logs in: the pause of the last person is forgotten', async () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    await t.answerError(failure(0, 'NETWORK_ERROR'));
    t.reporter.setUser('bob');
    expect(t.waitingTimers()).toEqual([]);
    t.reporter.trackStarted(song(2));
    expect(t.inFlight.map((item) => item.event.trackId)).toEqual([song(2).id]);
  });

  it('removes the right event when the person changes while one is on its way', async () => {
    const storage = new MemoryStorage();
    const t = setup(storage);
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    t.reporter.setUser('bob');
    t.reporter.trackStarted(song(2));
    await t.answerOk();
    expect(storage.saved().map((item) => item.userId)).toEqual(['bob']);
  });

  it('does nothing when told the same person again', () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    t.reporter.setUser('alice');
    expect(t.sentLog).toHaveLength(1);
  });
});

describe('what is kept in the browser', () => {
  it('survives closing the tab: the next visit finds what was not sent', () => {
    const storage = new MemoryStorage();
    const before = setup(storage);
    before.reporter.setUser('alice');
    before.reporter.trackStarted(song(1));
    before.reporter.listenEnded(before.ended(1, 'stopped', 3_000));
    expect(storage.saved()).toHaveLength(2);
    const after = setup(storage);
    after.reporter.setUser('alice');
    expect(after.sentLog.map((event) => event.eventId)).toEqual([uuid(1)]);
  });

  it(`keeps at most ${outboxMaxEntries} events, letting the oldest go`, async () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    await t.answerError(failure(0, 'NETWORK_ERROR'));
    for (let n = 0; n < outboxMaxEntries + 20; n++) {
      t.reporter.trackStarted(song(2));
    }
    const saved = (t.storage as MemoryStorage).saved();
    expect(saved).toHaveLength(outboxMaxEntries);
    expect(saved.some((item) => item.event.eventId === uuid(1))).toBe(false);
  });

  it('lets go of events too old for the API to accept', () => {
    const storage = new MemoryStorage();
    const first = setup(storage);
    first.reporter.setUser('alice');
    first.reporter.trackStarted(song(1));
    const later = setup(storage);
    later.clock.now += playbackEventMaxAgeMs + 1_000;
    later.reporter.setUser('alice');
    expect(later.sentLog).toEqual([]);
  });

  it('works for this visit when the browser will not let it read or save', async () => {
    const storage = new MemoryStorage();
    storage.throwOnRead = true;
    const t = setup(storage);
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    expect(t.sentLog).toHaveLength(1);
    await t.answerOk();
    t.reporter.trackStarted(song(2));
    expect(t.sentLog).toHaveLength(2);
  });

  it('works when there is no storage at all', async () => {
    const t = setup(undefined);
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    await t.answerError(failure(0, 'NETWORK_ERROR'));
    await t.fireTimer();
    expect(t.sentLog).toHaveLength(2);
  });

  it('does not erase what another tab added', async () => {
    const storage = new MemoryStorage();
    const tabA = setup(storage);
    const tabB = setup(storage, 100);
    tabA.reporter.setUser('alice');
    tabB.reporter.setUser('alice');
    tabA.reporter.trackStarted(song(1));
    tabB.reporter.trackStarted(song(2));
    await tabA.answerOk();
    const left = storage.saved().map((item) => item.event.trackId);
    expect(left).toEqual([song(2).id]);
  });
});

describe('disposing', () => {
  it('stops waiting and sends nothing more', async () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    await t.answerError(failure(0, 'NETWORK_ERROR'));
    t.reporter.dispose();
    expect(t.waitingTimers()).toEqual([]);
    t.reporter.trackStarted(song(2));
    t.reporter.flush();
    expect(t.inFlight).toEqual([]);
  });

  it('ignores the answer of a send that was still on its way', async () => {
    const t = setup();
    t.reporter.setUser('alice');
    t.reporter.trackStarted(song(1));
    t.reporter.dispose();
    await t.answerError(failure(0, 'NETWORK_ERROR'));
    expect(t.waitingTimers()).toEqual([]);
  });
});
