import { z } from 'zod';
import { searchTextSchema, trackSchema } from './catalog.js';
import { envelopeOf } from './envelope.js';
import { musicMoodSchema } from './mood.js';

export const aiSearchTextMaxLength = 200;
export const aiSearchTrackCount = 20;
/** The most searches one sentence is turned into. */
export const aiSearchPhraseCount = 3;
export const aiSearchPhraseMaxLength = 60;

/** What someone is in the mood for, in their own words. */
export const aiSearchRequestSchema = z.object({
  text: searchTextSchema(aiSearchTextMaxLength),
});
export type AiSearchRequest = z.infer<typeof aiSearchRequestSchema>;

/**
 * Why the songs come from a normal search instead. `personalLimit` and `appLimit`: used up for
 * today. `unavailable`: the AI is off, slow or failing. `notMusic`: it found nothing to search for.
 */
export const aiSearchFallbackReasonSchema = z.enum([
  'personalLimit',
  'appLimit',
  'unavailable',
  'notMusic',
]);
export type AiSearchFallbackReason = z.infer<
  typeof aiSearchFallbackReasonSchema
>;

const aiSearchTracksSchema = z.array(trackSchema).max(aiSearchTrackCount);

/** The songs always come from the music catalogue; the AI only chooses what to search for. */
export const aiSearchResultSchema = z.discriminatedUnion('source', [
  z.object({
    source: z.literal('ai'),
    /** What was searched for, so the website can show it. */
    searches: z
      .array(z.string().min(1).max(aiSearchPhraseMaxLength))
      .min(1)
      .max(aiSearchPhraseCount),
    /** Popular songs of this mood are mixed in, whatever their titles say. */
    mood: musicMoodSchema.nullable(),
    tracks: aiSearchTracksSchema,
  }),
  z.object({
    source: z.literal('normalSearch'),
    reason: aiSearchFallbackReasonSchema,
    tracks: aiSearchTracksSchema,
  }),
]);
export type AiSearchResult = z.infer<typeof aiSearchResultSchema>;

export const aiSearchResponseSchema = envelopeOf(aiSearchResultSchema);
export type AiSearchResponse = z.infer<typeof aiSearchResponseSchema>;
