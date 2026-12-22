import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor } from './cursor.js';

describe('cursor', () => {
  it.each([0, 1, 20, 499, 500])('round-trips offset %i', (offset) => {
    expect(decodeCursor(encodeCursor(offset), 500)).toBe(offset);
  });

  it('is plain URL-safe text', () => {
    expect(encodeCursor(40)).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('refuses an offset past the maximum', () => {
    expect(decodeCursor(encodeCursor(501), 500)).toBeUndefined();
    expect(decodeCursor(encodeCursor(1_000_000), 500)).toBeUndefined();
  });

  it.each([
    ['empty text', ''],
    ['text that is not encoded JSON', 'hello'],
    ['JSON that is not an object', Buffer.from('5').toString('base64url')],
    [
      'an object without an offset',
      Buffer.from('{"page":2}').toString('base64url'),
    ],
    ['a negative offset', Buffer.from('{"offset":-1}').toString('base64url')],
    [
      'a fractional offset',
      Buffer.from('{"offset":1.5}').toString('base64url'),
    ],
    ['a text offset', Buffer.from('{"offset":"20"}').toString('base64url')],
    ['a null offset', Buffer.from('{"offset":null}').toString('base64url')],
    ['not base64 at all', '%%%%'],
  ])('refuses %s', (_name, cursor) => {
    expect(decodeCursor(cursor, 500)).toBeUndefined();
  });
});
