import { z } from 'zod';

const cursorSchema = z.object({ p: z.number().int().min(0).max(1_000_000) });

/** "Continue after position p" wrapped in text, so the browser can hand it back without reading it. */
export function encodePositionCursor(position: number): string {
  return Buffer.from(JSON.stringify({ p: position })).toString('base64url');
}

/** The position inside a cursor, or undefined if the text is not one of ours. */
export function decodePositionCursor(text: string): number | undefined {
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
  const parsed = cursorSchema.safeParse(json);
  return parsed.success ? parsed.data.p : undefined;
}
