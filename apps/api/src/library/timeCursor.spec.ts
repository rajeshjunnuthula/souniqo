import { describe, expect, it } from 'vitest';
import { decodeTimeCursor, encodeTimeCursor } from './timeCursor.js';
import { uuid } from './libraryFixtures.js';

const at = new Date('2026-12-23T10:00:00.123Z');

describe('time cursors', () => {
  it('give back exactly the place they were made from, to the millisecond', () => {
    const cursor = decodeTimeCursor(encodeTimeCursor({ at, trackId: uuid(7) }));
    expect(cursor?.at.getTime()).toBe(at.getTime());
    expect(cursor?.trackId).toBe(uuid(7));
  });

  it('are plain URL-safe text', () => {
    expect(encodeTimeCursor({ at, trackId: uuid(1) })).toMatch(
      /^[A-Za-z0-9_-]+$/,
    );
  });

  const encode = (value: unknown): string =>
    Buffer.from(JSON.stringify(value)).toString('base64url');

  it.each([
    ['not base64 or JSON', '%%%'],
    ['empty', ''],
    ['the word cursor', 'cursor'],
    ['JSON that is not an object', encode([1, 2])],
    ['a missing time', encode({ id: uuid(1) })],
    ['a missing id', encode({ t: 1 })],
    ['a time that is text', encode({ t: '1', id: uuid(1) })],
    ['a fractional time', encode({ t: 1.5, id: uuid(1) })],
    ['a negative time', encode({ t: -1, id: uuid(1) })],
    ['a time beyond what a date can hold', encode({ t: 9e15, id: uuid(1) })],
    ['an id that is not a UUID', encode({ t: 1, id: 'YmJWK' })],
    ['an offset cursor from the catalog', encode({ offset: 20 })],
  ])('refuse %s', (_label, text) => {
    expect(decodeTimeCursor(text)).toBeUndefined();
  });
});
