import {
  listenedMsSlackMs,
  playbackEventMaxAgeMs,
  playbackEventMaxFutureMs,
  type EndedEvent,
  type StartedEvent,
} from '@souniqo/contracts';
import { Prisma } from '@souniqo/database';
import { describe, expect, it } from 'vitest';
import { ApiException } from '../common/apiException.js';
import { uuid } from '../library/libraryFixtures.js';
import type { EventToSave } from './playbackEvent.js';
import { PlaybackService } from './playbackService.js';
import type { PlaybackStore, SaveOutcome } from './playbackStore.js';

const now = Date.UTC(2026, 11, 24, 10, 0, 0);
const songLengthMs = 180_000;

class FakePlaybackStore implements PlaybackStore {
  readonly lengths = new Map<string, number>();
  readonly saved: EventToSave[] = [];
  readonly lookups: string[] = [];
  nextOutcome: SaveOutcome = 'new';
  failWith: Error | undefined;
  failOnly: keyof PlaybackStore | undefined;
  private maybeFail(method: keyof PlaybackStore): void {
    if (
      this.failWith !== undefined &&
      (this.failOnly === undefined || this.failOnly === method)
    ) {
      throw this.failWith;
    }
  }
  trackDuration(trackId: string): Promise<number | undefined> {
    this.maybeFail('trackDuration');
    this.lookups.push(trackId);
    return Promise.resolve(this.lengths.get(trackId));
  }
  save(event: EventToSave): Promise<SaveOutcome> {
    this.maybeFail('save');
    this.saved.push(event);
    return Promise.resolve(this.nextOutcome);
  }
}

function setup() {
  const store = new FakePlaybackStore();
  store.lengths.set(uuid(1), songLengthMs);
  return { store, service: new PlaybackService({ store, clock: () => now }) };
}

const started = (
  extra: Partial<Omit<StartedEvent, 'type'>> = {},
): StartedEvent => ({
  type: 'started',
  eventId: uuid(100),
  trackId: uuid(1),
  occurredAt: new Date(now).toISOString(),
  ...extra,
});

const ended = (
  listenedMs: number,
  extra: Partial<Omit<EndedEvent, 'type' | 'listenedMs'>> = {},
): EndedEvent => ({
  type: 'ended',
  eventId: uuid(101),
  trackId: uuid(1),
  occurredAt: new Date(now).toISOString(),
  outcome: 'completed',
  listenedMs,
  ...extra,
});

/** The fields a 400 points at, and the words it uses for the first of them. */
const fieldsOf = (failure: ApiException): (string | undefined)[] =>
  (failure.details ?? []).map((detail) => detail.field);
const wordsOf = (failure: ApiException): string =>
  failure.details?.[0]?.message ?? '';

async function failureOf(work: Promise<unknown>): Promise<ApiException> {
  try {
    await work;
  } catch (error) {
    if (error instanceof ApiException) {
      return error;
    }
    throw error;
  }
  throw new Error('expected the call to fail');
}

describe('recording an event', () => {
  it('saves a started event for the person from the login', async () => {
    const { store, service } = setup();
    const result = await service.record(uuid(900), started());
    expect(result).toEqual({ duplicate: false });
    expect(store.saved).toEqual([
      {
        userId: uuid(900),
        eventId: uuid(100),
        trackId: uuid(1),
        occurredAt: new Date(now),
        kind: { type: 'started' },
      },
    ]);
  });

  it('saves an ended event with its outcome and listened time', async () => {
    const { store, service } = setup();
    await service.record(uuid(900), ended(4000, { outcome: 'skipped' }));
    expect(store.saved[0]?.kind).toEqual({
      type: 'ended',
      outcome: 'skipped',
      listenedMs: 4000,
    });
  });

  it('says duplicate when the store had the event already', async () => {
    const { store, service } = setup();
    store.nextOutcome = 'duplicate';
    expect(await service.record(uuid(900), started())).toEqual({
      duplicate: true,
    });
  });

  it('keeps the time the player gave, not the time it arrived', async () => {
    const { store, service } = setup();
    const earlier = new Date(now - 3 * 60 * 60 * 1000);
    await service.record(
      uuid(900),
      started({ occurredAt: earlier.toISOString() }),
    );
    expect(store.saved[0]?.occurredAt).toEqual(earlier);
  });
});

describe('the time of an event', () => {
  it.each([
    ['exactly as old as allowed', -playbackEventMaxAgeMs, true],
    ['a millisecond too old', -playbackEventMaxAgeMs - 1, false],
    ['exactly as far ahead as allowed', playbackEventMaxFutureMs, true],
    ['a millisecond too far ahead', playbackEventMaxFutureMs + 1, false],
  ])('%s', async (_label, offset, accepted) => {
    const { store, service } = setup();
    const request = started({
      occurredAt: new Date(now + offset).toISOString(),
    });
    if (accepted) {
      await service.record(uuid(900), request);
      expect(store.saved).toHaveLength(1);
      return;
    }
    const failure = await failureOf(service.record(uuid(900), request));
    expect(failure.getStatus()).toBe(400);
    expect(failure.code).toBe('VALIDATION_ERROR');
    expect(fieldsOf(failure)).toEqual(['occurredAt']);
    expect(wordsOf(failure)).not.toBe('');
    // A bad time is refused before the database is asked anything.
    expect(store.lookups).toEqual([]);
    expect(store.saved).toEqual([]);
  });

  it('gives different words for too old and too far ahead', async () => {
    const { service } = setup();
    const old = await failureOf(
      service.record(
        uuid(900),
        started({
          occurredAt: new Date(now - playbackEventMaxAgeMs - 1).toISOString(),
        }),
      ),
    );
    const future = await failureOf(
      service.record(
        uuid(900),
        started({
          occurredAt: new Date(
            now + playbackEventMaxFutureMs + 1,
          ).toISOString(),
        }),
      ),
    );
    expect(wordsOf(old)).toMatch(/old/);
    expect(wordsOf(future)).toMatch(/future/);
  });
});

describe('the song', () => {
  it('answers 404 for a song that does not exist, and saves nothing', async () => {
    const { store, service } = setup();
    const failure = await failureOf(
      service.record(uuid(900), started({ trackId: uuid(999) })),
    );
    expect(failure.getStatus()).toBe(404);
    expect(failure.code).toBe('NOT_FOUND');
    expect(store.saved).toEqual([]);
  });
});

describe('how long was listened', () => {
  it.each([
    ['0', 0, true],
    ['the whole song', songLengthMs, true],
    ['the song plus the slack', songLengthMs + listenedMsSlackMs, true],
    [
      'one millisecond more than that',
      songLengthMs + listenedMsSlackMs + 1,
      false,
    ],
    ['twice the song', songLengthMs * 2, false],
  ])('%s', async (_label, listenedMs, accepted) => {
    const { store, service } = setup();
    if (accepted) {
      await service.record(uuid(900), ended(listenedMs));
      expect(store.saved).toHaveLength(1);
      return;
    }
    const failure = await failureOf(
      service.record(uuid(900), ended(listenedMs)),
    );
    expect(failure.getStatus()).toBe(400);
    expect(fieldsOf(failure)).toEqual(['listenedMs']);
    expect(wordsOf(failure)).not.toBe('');
    expect(store.saved).toEqual([]);
  });

  it('is judged against the length of that song, not a fixed number', async () => {
    const { store, service } = setup();
    store.lengths.set(uuid(2), 30_000);
    const request = ended(30_000 + listenedMsSlackMs + 1, { trackId: uuid(2) });
    expect(
      (await failureOf(service.record(uuid(900), request))).getStatus(),
    ).toBe(400);
    await service.record(
      uuid(900),
      ended(songLengthMs, { eventId: uuid(102) }),
    );
    expect(store.saved).toHaveLength(1);
  });
});

describe('when the database cannot be reached', () => {
  const unreachable = () =>
    new Prisma.PrismaClientKnownRequestError('down', {
      code: 'P1001',
      clientVersion: 'test',
    });

  it.each(['trackDuration', 'save'] as const)(
    "a failure of the store's %s call alone answers our own 503",
    async (method) => {
      const { store, service } = setup();
      store.failWith = unreachable();
      store.failOnly = method;
      const failure = await failureOf(service.record(uuid(900), started()));
      expect(failure.getStatus()).toBe(503);
      expect(failure.code).toBe('SERVICE_UNAVAILABLE');
    },
  );

  it('does not hide a real bug as a 503', async () => {
    const { store, service } = setup();
    store.failWith = new Error('a bug');
    await expect(service.record(uuid(900), started())).rejects.toThrow('a bug');
  });
});
