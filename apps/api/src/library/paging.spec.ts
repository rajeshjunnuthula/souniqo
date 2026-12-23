import { libraryPageSize } from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import { ApiException } from '../common/apiException.js';
import { pageOf, rowsToFetch, startOf } from './paging.js';
import { encodeTimeCursor } from './timeCursor.js';
import { uuid } from './libraryFixtures.js';

const rows = (count: number): number[] =>
  Array.from({ length: count }, (_u, index) => index);

describe('pageOf', () => {
  it('asks the database for one more than a page', () => {
    expect(rowsToFetch).toBe(libraryPageSize + 1);
  });

  it('has no next page when there are fewer rows than a page, or exactly a page', () => {
    for (const count of [0, 1, libraryPageSize - 1, libraryPageSize]) {
      const page = pageOf(rows(count), (row) => `c${row}`);
      expect(page.rows).toHaveLength(count);
      expect(page.nextCursor).toBeNull();
    }
  });

  it('with one row more than a page, shows a page and points at its last row', () => {
    const page = pageOf(rows(libraryPageSize + 1), (row) => `after-${row}`);
    expect(page.rows).toHaveLength(libraryPageSize);
    expect(page.rows.at(-1)).toBe(libraryPageSize - 1);
    expect(page.nextCursor).toBe(`after-${libraryPageSize - 1}`);
  });
});

describe('startOf', () => {
  it('is nothing when there is no cursor', () => {
    expect(startOf(undefined)).toBeUndefined();
  });

  it('reads a cursor of ours', () => {
    const at = new Date('2026-12-23T10:00:00.000Z');
    const place = startOf(encodeTimeCursor({ at, trackId: uuid(3) }));
    expect(place?.trackId).toBe(uuid(3));
  });

  it('answers 400 for a cursor that is not ours, naming the field', () => {
    try {
      startOf('garbage');
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(ApiException);
      if (error instanceof ApiException) {
        expect(error.getStatus()).toBe(400);
        expect(error.details?.map((detail) => detail.field)).toEqual([
          'cursor',
        ]);
      }
    }
  });
});
