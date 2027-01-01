import { z } from 'zod';
import { artistNameMaxLength, genreMaxLength, trackSchema } from './catalog.js';
import { envelopeOf } from './envelope.js';

/** The most songs one set of recommendations holds. */
export const recommendationCount = 20;

/** Why a song was picked. Data, not a sentence: the website chooses the words. */
export const recommendationReasonSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('artist'),
    artistName: z.string().min(1).max(artistNameMaxLength),
  }),
  z.object({
    kind: z.literal('genre'),
    genre: z.string().min(1).max(genreMaxLength),
  }),
  z.object({ kind: z.literal('trending') }),
]);
export type RecommendationReason = z.infer<typeof recommendationReasonSchema>;

export const recommendedTrackSchema = trackSchema.extend({
  reason: recommendationReasonSchema,
});
export type RecommendedTrack = z.infer<typeof recommendedTrackSchema>;

/** `taste`: built from what this person likes and plays. `trending`: we do not know them yet. */
export const recommendationBasisSchema = z.enum(['taste', 'trending']);
export type RecommendationBasis = z.infer<typeof recommendationBasisSchema>;

export const recommendationsSchema = z.object({
  basis: recommendationBasisSchema,
  tracks: z.array(recommendedTrackSchema).max(recommendationCount),
});
export type Recommendations = z.infer<typeof recommendationsSchema>;

export const recommendationsResponseSchema = envelopeOf(recommendationsSchema);
export type RecommendationsResponse = z.infer<
  typeof recommendationsResponseSchema
>;
