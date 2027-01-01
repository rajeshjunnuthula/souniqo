import {
  playbackEventMaxAgeMs,
  type PlaybackEventRequest,
} from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import type { StorageLike } from '../player/volumeStorage';
import {
  Outbox,
  outboxMaxEntries,
  outboxStorageKey,
  parseOutbox,
  tidy,
  type OutboxEntry,
} from './outbox';

const now = Date.UTC(2026, 11, 24, 10, 0, 0);
const uuid = (n: number): string =>
  `019b2c00-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const event = (n: number, ageMs = 0): PlaybackEventRequest => ({
  type: 'started',
  eventId: uuid(n),
  trackId: uuid(1000),
  occurredAt: new Date(now - ageMs).toISOString(),
});
const entry = (n: number, ageMs = 0, userId = 'alice'): OutboxEntry => ({
  userId,
  attempts: 0,
  event: event(n, ageMs),
});

class MemoryStorage implements StorageLike {
  readonly values = new Map<string, string>();
  throwOnRead = false;
  throwOnWrite = false;
  getItem(key: string): string | null {
    if (this.throwOnRead) {
      throw new Error('blocked');
    }
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.throwOnWrite) {
      throw new Error('full');
    }
    this.values.set(key, value);
  }
}

describe('parseOutbox', () => {
  it('reads back what was saved', () => {
    const saved = [entry(1), entry(2, 0, 'bob')];
    expect(parseOutbox(JSON.stringify(saved), now)).toEqual(saved);
  });

  it.each([
    ['nothing saved', null],
    ['text that is not JSON', '{oops'],
    ['JSON that is not a list', '{"a":1}'],
    ['a number', '5'],
    ['null', 'null'],
  ])('gives an empty list for %s', (_label, text) => {
    expect(parseOutbox(text, now)).toEqual([]);
  });

  it('leaves out damaged entries and keeps the good ones', () => {
    const good = entry(1);
    const text = JSON.stringify([
      good,
      null,
      7,
      'x',
      { userId: '', attempts: 0, event: event(2) },
      { userId: 'alice', attempts: -1, event: event(3) },
      { userId: 'alice', attempts: 1.5, event: event(4) },
      { userId: 'alice', attempts: '0', event: event(5) },
      { userId: 7, attempts: 0, event: event(6) },
      { userId: 'alice', attempts: 0, event: { type: 'started' } },
      { userId: 'alice', attempts: 0 },
      { attempts: 0, event: event(7) },
    ]);
    expect(parseOutbox(text, now)).toEqual([good]);
  });

  it('drops events too old for the API to accept, and keeps the ones just inside', () => {
    const text = JSON.stringify([
      entry(1, playbackEventMaxAgeMs + 1),
      entry(2, playbackEventMaxAgeMs),
      entry(3, 60_000),
    ]);
    expect(parseOutbox(text, now).map((item) => item.event.eventId)).toEqual([
      uuid(2),
      uuid(3),
    ]);
  });
});

describe('tidy', () => {
  it('keeps only the newest entries when there are too many', () => {
    const many = Array.from({ length: outboxMaxEntries + 5 }, (_u, n) =>
      entry(n),
    );
    const kept = tidy(many, now);
    expect(kept).toHaveLength(outboxMaxEntries);
    expect(kept[0]?.event.eventId).toBe(uuid(5));
    expect(kept.at(-1)?.event.eventId).toBe(uuid(outboxMaxEntries + 4));
  });

  it('keeps exactly the limit', () => {
    const exact = Array.from({ length: outboxMaxEntries }, (_u, n) => entry(n));
    expect(tidy(exact, now)).toHaveLength(outboxMaxEntries);
  });
});

describe('Outbox', () => {
  it('saves in the browser and reads it back, in order', () => {
    const storage = new MemoryStorage();
    const outbox = new Outbox(storage, () => now);
    outbox.update((entries) => [...entries, entry(1)]);
    outbox.update((entries) => [...entries, entry(2)]);
    expect(
      new Outbox(storage, () => now).load().map((item) => item.event.eventId),
    ).toEqual([uuid(1), uuid(2)]);
    expect(storage.values.has(outboxStorageKey)).toBe(true);
  });

  it('starts from what another tab saved, so two tabs add to one list', () => {
    const storage = new MemoryStorage();
    const tabA = new Outbox(storage, () => now);
    const tabB = new Outbox(storage, () => now);
    tabA.update((entries) => [...entries, entry(1)]);
    tabB.update((entries) => [...entries, entry(2)]);
    tabA.update((entries) => [...entries, entry(3)]);
    expect(tabA.load().map((item) => item.event.eventId)).toEqual([
      uuid(1),
      uuid(2),
      uuid(3),
    ]);
  });

  it('works from memory when the browser will not give us storage at all', () => {
    const outbox = new Outbox(undefined, () => now);
    outbox.update((entries) => [...entries, entry(1)]);
    expect(outbox.load()).toHaveLength(1);
  });

  it('works from memory when reading is blocked', () => {
    const storage = new MemoryStorage();
    const outbox = new Outbox(storage, () => now);
    outbox.update((entries) => [...entries, entry(1)]);
    storage.throwOnRead = true;
    expect(outbox.load()).toHaveLength(1);
    outbox.update((entries) => [...entries, entry(2)]);
    expect(outbox.load()).toHaveLength(2);
  });

  it('keeps the list in memory when saving fails (storage full)', () => {
    const storage = new MemoryStorage();
    storage.throwOnWrite = true;
    const outbox = new Outbox(storage, () => now);
    expect(() =>
      outbox.update((entries) => [...entries, entry(1)]),
    ).not.toThrow();
    expect(outbox.load()).toHaveLength(1);
  });

  it('goes back to saving as soon as the browser lets it, without losing what waited in memory', () => {
    const storage = new MemoryStorage();
    const outbox = new Outbox(storage, () => now);
    storage.throwOnWrite = true;
    outbox.update((entries) => [...entries, entry(1)]);
    outbox.update((entries) => [...entries, entry(2)]);
    storage.throwOnWrite = false;
    outbox.update((entries) => [...entries, entry(3)]);
    expect(
      new Outbox(storage, () => now).load().map((item) => item.event.eventId),
    ).toEqual([uuid(1), uuid(2), uuid(3)]);
    // And it is a normal shared list again: what another tab adds is seen, not overwritten.
    new Outbox(storage, () => now).update((entries) => [...entries, entry(4)]);
    outbox.update((entries) => [...entries, entry(5)]);
    expect(
      new Outbox(storage, () => now).load().map((item) => item.event.eventId),
    ).toEqual([uuid(1), uuid(2), uuid(3), uuid(4), uuid(5)]);
  });

  it('ignores damaged saved text instead of failing', () => {
    const storage = new MemoryStorage();
    storage.values.set(outboxStorageKey, '{garbage');
    const outbox = new Outbox(storage, () => now);
    expect(outbox.load()).toEqual([]);
    outbox.update((entries) => [...entries, entry(1)]);
    expect(outbox.load()).toHaveLength(1);
  });

  it('applies the age and size limits every time it saves', () => {
    const outbox = new Outbox(new MemoryStorage(), () => now);
    outbox.update(() => [
      entry(1, playbackEventMaxAgeMs + 1),
      ...Array.from({ length: outboxMaxEntries + 3 }, (_u, n) => entry(n + 10)),
    ]);
    const saved = outbox.load();
    expect(saved).toHaveLength(outboxMaxEntries);
    expect(saved.some((item) => item.event.eventId === uuid(1))).toBe(false);
  });
});
