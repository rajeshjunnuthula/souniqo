import { z } from 'zod';

/** Sent with every successful answer; the id also appears in the server logs. */
export const metaSchema = z.object({ requestId: z.string() });

/** The success envelope: `{ data, meta }`. */
export function envelopeOf<Data extends z.ZodType>(data: Data) {
  return z.object({ data, meta: metaSchema });
}
