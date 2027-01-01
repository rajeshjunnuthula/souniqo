import { describe, expect, it } from 'vitest';
import {
  endedEventSchema,
  maxListenedMs,
  playbackEventRequestSchema,
  playbackEventResponseSchema,
  playbackOutcomeSchema,
  startedEventSchema,
} from './playback.js';

const eventId = '019b2c00-0000-7000-8000-0000000000aa';
const trackId = '019b2c00-0000-7000-8000-0000000000bb';
const occurredAt = '2026-12-24T10:00:00.123Z';
const started = { eventId, trackId, occurredAt, type: 'started' };
const ended = {
  eventId,
  trackId,
  occurredAt,
  type: 'ended',
  outcome: 'completed',
  listenedMs: 180_000,
};

const accepts = (value: unknown): boolean =>
  playbackEventRequestSchema.safeParse(value).success;

describe('playbackEventRequestSchema', () => {
  it('accepts a started event and an ended event', () => {
    expect(accepts(started)).toBe(true);
    expect(accepts(ended)).toBe(true);
  });

  it('tells the two kinds apart by their type', () => {
    expect(startedEventSchema.safeParse(ended).success).toBe(false);
    expect(endedEventSchema.safeParse(started).success).toBe(false);
    expect(playbackEventRequestSchema.parse(ended)).toEqual(ended);
  });

  it.each(['completed', 'skipped', 'stopped'])(
    'accepts the outcome %s',
    (outcome) => {
      expect(accepts({ ...ended, outcome })).toBe(true);
      expect(playbackOutcomeSchema.safeParse(outcome).success).toBe(true);
    },
  );

  it.each([
    ['an unknown type', { ...started, type: 'progress' }],
    ['no type', { eventId, trackId, occurredAt }],
    [
      'a started event that carries an outcome',
      { ...started, outcome: 'skipped' },
    ],
    [
      'a started event that carries a listened time',
      { ...started, listenedMs: 5 },
    ],
    ['an ended event without an outcome', { ...ended, outcome: undefined }],
    [
      'an ended event without a listened time',
      { ...ended, listenedMs: undefined },
    ],
    ['an outcome that does not exist', { ...ended, outcome: 'paused' }],
    ['a negative listened time', { ...ended, listenedMs: -1 }],
    ['a fractional listened time', { ...ended, listenedMs: 1.5 }],
    ['a listened time as text', { ...ended, listenedMs: '1000' }],
    [
      'a listened time above the ceiling',
      { ...ended, listenedMs: maxListenedMs + 1 },
    ],
    ['an event id that is not a UUID', { ...started, eventId: 'abc' }],
    ['a song id that is not a UUID', { ...started, trackId: '../etc' }],
    ['a time that is not an ISO time', { ...started, occurredAt: 'yesterday' }],
    [
      'a time with an offset instead of UTC',
      { ...started, occurredAt: '2026-12-24T10:00:00+05:30' },
    ],
    ['a time as a number', { ...started, occurredAt: 1_766_570_400_000 }],
    ['an extra field', { ...started, userId: eventId }],
    ['an ended event with an extra field', { ...ended, userId: eventId }],
    ['nothing', undefined],
    ['null', null],
  ])('refuses %s', (_label, value) => {
    expect(accepts(value)).toBe(false);
  });

  it('accepts a listened time of exactly zero and exactly the ceiling', () => {
    expect(accepts({ ...ended, listenedMs: 0 })).toBe(true);
    expect(accepts({ ...ended, listenedMs: maxListenedMs })).toBe(true);
  });
});

describe('playbackEventResponseSchema', () => {
  it('says whether the event was a repeat', () => {
    for (const duplicate of [true, false]) {
      expect(
        playbackEventResponseSchema.parse({
          data: { duplicate },
          meta: { requestId: 'req_1' },
        }).data.duplicate,
      ).toBe(duplicate);
    }
  });

  it('refuses an answer that does not say', () => {
    expect(
      playbackEventResponseSchema.safeParse({
        data: {},
        meta: { requestId: 'r' },
      }).success,
    ).toBe(false);
  });
});
