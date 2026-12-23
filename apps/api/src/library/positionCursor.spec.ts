import { describe, expect, it } from 'vitest';
import {
  decodePositionCursor,
  encodePositionCursor,
} from './positionCursor.js';

const encode = (value: unknown): string =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

describe('position cursors', () => {
  it.each([0, 1, 49, 999])('give back position %d', (position) => {
    expect(decodePositionCursor(encodePositionCursor(position))).toBe(position);
  });

  it('are plain URL-safe text', () => {
    expect(encodePositionCursor(49)).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it.each([
    ['not base64 or JSON', '%%%'],
    ['empty', ''],
    ['JSON that is not an object', encode([1])],
    ['a missing position', encode({})],
    ['a position that is text', encode({ p: '1' })],
    ['a fractional position', encode({ p: 1.5 })],
    ['a negative position', encode({ p: -1 })],
    ['a huge position', encode({ p: 1e9 })],
    [
      'a time cursor from the likes list',
      encode({ t: 1, id: '019b2c00-0000-7000-8000-000000000001' }),
    ],
  ])('refuse %s', (_label, text) => {
    expect(decodePositionCursor(text)).toBeUndefined();
  });
});
