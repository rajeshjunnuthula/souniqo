import { z } from 'zod';
import { envelopeOf } from './envelope.js';

// ---- limits (one place, so the API, the website and the tests agree)

/** An event may be sent late (the browser was offline), but not older than this. */
export const playbackEventMaxAgeMs = 7 * 24 * 60 * 60 * 1000;
/** A little room for a listener's clock running ahead of ours. */
export const playbackEventMaxFutureMs = 5 * 60 * 1000;
/** A listen cannot be longer than the song, plus this much for rounding and buffering. */
export const listenedMsSlackMs = 60 * 1000;
/** A sanity ceiling in the shape check; the real limit is the song's own length (see above). */
export const maxListenedMs = 24 * 60 * 60 * 1000;

// ---- shapes

export const playbackOutcomeSchema = z.enum([
  'completed',
  'skipped',
  'stopped',
]);
export type PlaybackOutcome = z.infer<typeof playbackOutcomeSchema>;

/** What every event says. `eventId` is made by the player, so sending an event twice is harmless. */
const eventFields = {
  eventId: z.uuid(),
  trackId: z.uuid(),
  /** When it happened on the listener's device, as an ISO time in UTC (`2026-12-24T10:00:00.000Z`). */
  occurredAt: z.iso.datetime(),
};

/** A song started playing. */
export const startedEventSchema = z.strictObject({
  ...eventFields,
  type: z.literal('started'),
});
export type StartedEvent = z.infer<typeof startedEventSchema>;

/** A listen of a song ended, and for how many milliseconds it was really playing. */
export const endedEventSchema = z.strictObject({
  ...eventFields,
  type: z.literal('ended'),
  outcome: playbackOutcomeSchema,
  listenedMs: z.number().int().min(0).max(maxListenedMs),
});
export type EndedEvent = z.infer<typeof endedEventSchema>;

/** `POST /v1/playback/events`. Extra or missing fields are refused, so an event cannot be half of each kind. */
export const playbackEventRequestSchema = z.discriminatedUnion('type', [
  startedEventSchema,
  endedEventSchema,
]);
export type PlaybackEventRequest = z.infer<typeof playbackEventRequestSchema>;

/** `duplicate` is true when this event had already been received (nothing was counted again). */
export const playbackEventResponseSchema = envelopeOf(
  z.object({ duplicate: z.boolean() }),
);
export type PlaybackEventResponse = z.infer<typeof playbackEventResponseSchema>;
