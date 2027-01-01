import { playbackEventRequestSchema } from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import { randomUuid, type RandomSource } from './uuid';

const fromBytes = (fill: (index: number) => number): RandomSource => ({
  getRandomValues: (bytes) => {
    bytes.forEach((_byte, index) => {
      bytes[index] = fill(index);
    });
    return bytes;
  },
});

describe('randomUuid', () => {
  it('uses the browser’s own when it has one', () => {
    expect(
      randomUuid({
        randomUUID: () => 'from-the-browser',
        getRandomValues: () => {
          throw new Error('should not be called');
        },
      }),
    ).toBe('from-the-browser');
  });

  it('builds a version 4 UUID from random bytes when it does not', () => {
    const id = randomUuid(fromBytes(() => 0xff));
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    // The version and variant bits are forced even when the random bytes are all ones or all zeros.
    expect(randomUuid(fromBytes(() => 0))).toBe(
      '00000000-0000-4000-8000-000000000000',
    );
    expect(id).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
  });

  it('gives different ids for different bytes', () => {
    expect(randomUuid(fromBytes((i) => i))).not.toBe(
      randomUuid(fromBytes((i) => i + 1)),
    );
  });

  it('makes ids the API accepts', () => {
    const id = randomUuid(fromBytes((i) => (i * 37) % 256));
    expect(
      playbackEventRequestSchema.safeParse({
        type: 'started',
        eventId: id,
        trackId: id,
        occurredAt: '2026-12-24T10:00:00.000Z',
      }).success,
    ).toBe(true);
  });
});
