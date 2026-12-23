import { libraryPageSize } from '@souniqo/contracts';
import { invalidCursor } from '../catalog/catalogErrors.js';
import { decodeTimeCursor, type TimeCursor } from './timeCursor.js';

/** The place a `?cursor=` points at, nothing when there is none; a cursor that is not ours is a 400. */
export function startOf(cursor: string | undefined): TimeCursor | undefined {
  if (cursor === undefined) {
    return undefined;
  }
  const decoded = decodeTimeCursor(cursor);
  if (decoded === undefined) {
    throw invalidCursor();
  }
  return decoded;
}

/** How many rows to ask the database for: one more than a page, to learn whether there is a next page. */
export const rowsToFetch = libraryPageSize + 1;

/** The same two numbers, named for lists that page by position instead of by time. */
export const shownPageSize = libraryPageSize;
export const pageSizePlusOne = rowsToFetch;

/** Cuts the extra row off, and says where the next page starts (or null at the end). */
export function pageOf<Row>(
  rows: readonly Row[],
  cursorOf: (row: Row) => string,
): { rows: Row[]; nextCursor: string | null } {
  const shown = rows.slice(0, libraryPageSize);
  const last = shown.at(-1);
  return {
    rows: shown,
    nextCursor:
      rows.length > libraryPageSize && last !== undefined
        ? cursorOf(last)
        : null,
  };
}
