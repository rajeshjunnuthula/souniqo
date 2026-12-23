import { z } from 'zod';

/** The longest time a JavaScript Date can hold. */
const maxTime = 8.64e15;

const cursorSchema = z.object({
  t: z.number().int().min(0).max(maxTime),
  id: z.uuid(),
});

/** A place in a list that is ordered newest first, with the song id breaking ties. */
export interface TimeCursor {
  at: Date;
  trackId: string;
}

/** The place to continue from, wrapped in text so the browser can hand it back without reading it. */
export function encodeTimeCursor(cursor: TimeCursor): string {
  return Buffer.from(
    JSON.stringify({ t: cursor.at.getTime(), id: cursor.trackId }),
  ).toString('base64url');
}

/** The place inside a cursor, or undefined if the text is not one of ours. */
export function decodeTimeCursor(text: string): TimeCursor | undefined {
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
  const parsed = cursorSchema.safeParse(json);
  return parsed.success
    ? { at: new Date(parsed.data.t), trackId: parsed.data.id }
    : undefined;
}
