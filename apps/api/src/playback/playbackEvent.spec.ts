import {
  listenedMsSlackMs,
  playbackEventMaxAgeMs,
  playbackEventMaxFutureMs,
  type PlaybackEventRequest,
} from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import {
  checkEventTime,
  kindOf,
  longestListenMs,
  statDeltaFor,
  type EventKind,
} from './playbackEvent.js';

const now = Date.UTC(2026, 11, 24, 10, 0, 0);
const at = (offsetMs: number): Date => new Date(now + offsetMs);

describe('statDeltaFor', () => {
  const ended = (
    outcome: 'completed' | 'skipped' | 'stopped',
    listenedMs: number,
  ): EventKind => ({ type: 'ended', outcome, listenedMs });

  it('counts a start as one play and nothing else', () => {
    expect(statDeltaFor({ type: 'started' })).toEqual({
      plays: 1,
      completions: 0,
      skips: 0,
      listenedMs: 0,
    });
  });

  it('counts a completed listen as one completion, with its time', () => {
    expect(statDeltaFor(ended('completed', 180_000))).toEqual({
      plays: 0,
      completions: 1,
      skips: 0,
      listenedMs: 180_000,
    });
  });

  it('counts a skipped listen as one skip, with its time', () => {
    expect(statDeltaFor(ended('skipped', 4_000))).toEqual({
      plays: 0,
      completions: 0,
      skips: 1,
      listenedMs: 4_000,
    });
  });

  it('counts a stopped listen as its time only (not a completion, not a skip)', () => {
    expect(statDeltaFor(ended('stopped', 61_000))).toEqual({
      plays: 0,
      completions: 0,
      skips: 0,
      listenedMs: 61_000,
    });
  });

  it('never counts an end as a play, so a start and its end add up to one play', () => {
    const total = [
      statDeltaFor({ type: 'started' }),
      statDeltaFor(ended('completed', 1000)),
    ].reduce((sum, delta) => sum + delta.plays, 0);
    expect(total).toBe(1);
  });
});

describe('kindOf', () => {
  const common = {
    eventId: '019b2c00-0000-7000-8000-0000000000aa',
    trackId: '019b2c00-0000-7000-8000-0000000000bb',
    occurredAt: '2026-12-24T10:00:00.000Z',
  };

  it('keeps nothing but the type for a started event', () => {
    const request: PlaybackEventRequest = { ...common, type: 'started' };
    expect(kindOf(request)).toEqual({ type: 'started' });
  });

  it('keeps the outcome and the listened time for an ended event', () => {
    const request: PlaybackEventRequest = {
      ...common,
      type: 'ended',
      outcome: 'skipped',
      listenedMs: 4321,
    };
    expect(kindOf(request)).toEqual({
      type: 'ended',
      outcome: 'skipped',
      listenedMs: 4321,
    });
  });
});

describe('checkEventTime', () => {
  it.each([
    ['now', 0, 'ok'],
    ['a minute ago', -60_000, 'ok'],
    ['exactly as old as allowed', -playbackEventMaxAgeMs, 'ok'],
    ['one millisecond too old', -playbackEventMaxAgeMs - 1, 'tooOld'],
    ['a year ago', -365 * 24 * 60 * 60 * 1000, 'tooOld'],
    ['a little ahead of our clock', 60_000, 'ok'],
    ['exactly as far ahead as allowed', playbackEventMaxFutureMs, 'ok'],
    ['one millisecond too far ahead', playbackEventMaxFutureMs + 1, 'future'],
    ['a day ahead', 24 * 60 * 60 * 1000, 'future'],
  ] as const)('%s is %s', (_label, offset, expected) => {
    expect(checkEventTime(at(offset), now)).toBe(expected);
  });
});

describe('longestListenMs', () => {
  it('is the length of the song plus the slack', () => {
    expect(longestListenMs(180_000)).toBe(180_000 + listenedMsSlackMs);
    expect(longestListenMs(0)).toBe(listenedMsSlackMs);
  });
});
