import { z } from 'zod';

const cursorSchema = z.object({ offset: z.number().int().min(0) });

/** A cursor is the next offset wrapped in text, so the paging scheme can change later. */
export function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ offset })).toString('base64url');
}

/** The offset inside a cursor, or undefined if the cursor is not one of ours or is out of range. */
export function decodeCursor(
  cursor: string,
  maxOffset: number,
): number | undefined {
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
  const parsed = cursorSchema.safeParse(json);
  return parsed.success && parsed.data.offset <= maxOffset
    ? parsed.data.offset
    : undefined;
}
