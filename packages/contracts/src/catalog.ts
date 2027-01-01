import { z } from 'zod';
import { envelopeOf } from './envelope.js';

export const searchQueryMaxLength = 100;
export const trackPageLimitDefault = 20;
export const trackPageLimitMax = 50;
export const cursorMaxLength = 200;

// Longest values we keep from a music provider. Longer text is cut, not rejected.
export const trackTitleMaxLength = 300;
export const artistNameMaxLength = 200;
export const genreMaxLength = 100;

/** The only track shape browsers ever see: an allow-list, with no provider fields. */
export const trackSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1).max(trackTitleMaxLength),
  artistName: z.string().min(1).max(artistNameMaxLength),
  albumName: z.string().nullable(),
  artworkUrl: z.url({ protocol: /^https$/ }).nullable(),
  durationMs: z.number().int().positive(),
  genre: z.string().max(genreMaxLength).nullable(),
});
export type Track = z.infer<typeof trackSchema>;

export const trackPageSchema = z.object({
  tracks: z.array(trackSchema),
  nextCursor: z.string().max(cursorMaxLength).nullable(),
});
export type TrackPage = z.infer<typeof trackPageSchema>;

/** A play link. It expires, so the player asks again when the browser reports an error. */
export const streamLinkSchema = z.object({
  url: z.url({ protocol: /^https$/ }),
  expiresAt: z.iso.datetime(),
});
export type StreamLink = z.infer<typeof streamLinkSchema>;

export const trackPageResponseSchema = envelopeOf(trackPageSchema);
export type TrackPageResponse = z.infer<typeof trackPageResponseSchema>;

export const trackResponseSchema = envelopeOf(z.object({ track: trackSchema }));
export type TrackResponse = z.infer<typeof trackResponseSchema>;

export const streamLinkResponseSchema = envelopeOf(streamLinkSchema);
export type StreamLinkResponse = z.infer<typeof streamLinkResponseSchema>;

/** `:id` in /v1/tracks/:id is one of our own track ids (a UUID), never a provider id. */
export const trackIdParamSchema = z.object({ id: z.uuid() });
export type TrackIdParam = z.infer<typeof trackIdParamSchema>;

const pageLimitSchema = z.coerce
  .number()
  .int()
  .min(1)
  .max(trackPageLimitMax)
  .default(trackPageLimitDefault);

/** Blank or whitespace-only text is refused here: the provider would answer it with results. */
export const searchTextSchema = (maxLength: number) =>
  z
    .string()
    .transform((text) => text.trim().replace(/\s+/g, ' '))
    .pipe(
      z
        .string()
        .min(1, 'Enter something to search for.')
        .max(maxLength, `Use at most ${maxLength} characters.`),
    );

export const searchTracksQuerySchema = z.object({
  q: searchTextSchema(searchQueryMaxLength),
  limit: pageLimitSchema,
  cursor: z.string().min(1).max(cursorMaxLength).optional(),
});
export type SearchTracksQuery = z.infer<typeof searchTracksQuerySchema>;

/** Genre names Audius accepts for trending. Checked against the live API on 22 Dec 2026. */
export const trendingGenres = [
  'Acoustic',
  'Alternative',
  'Ambient',
  'Audiobooks',
  'Blues',
  'Classical',
  'Comedy',
  'Country',
  'Dancehall',
  'Deep House',
  'Devotional',
  'Disco',
  'Downtempo',
  'Drum & Bass',
  'Dubstep',
  'Electro',
  'Electronic',
  'Experimental',
  'Folk',
  'Funk',
  'Future Bass',
  'Glitch Hop',
  'Hardstyle',
  'Hip-Hop/Rap',
  'House',
  'Hyperpop',
  'Jazz',
  'Jersey Club',
  'Jungle',
  'Kids',
  'Latin',
  'Lo-Fi',
  'Metal',
  'Moombahton',
  'Podcasts',
  'Pop',
  'Progressive House',
  'Punk',
  'R&B/Soul',
  'Reggae',
  'Rock',
  'Soundtrack',
  'Spoken Word',
  'Tech House',
  'Techno',
  'Trance',
  'Trap',
  'Tropical House',
  'Vaporwave',
  'World',
] as const;
export const trendingGenreSchema = z.enum(trendingGenres);
export type TrendingGenre = z.infer<typeof trendingGenreSchema>;

export const trendingTracksQuerySchema = z.object({
  genre: trendingGenreSchema.optional(),
  limit: pageLimitSchema,
  cursor: z.string().min(1).max(cursorMaxLength).optional(),
});
export type TrendingTracksQuery = z.infer<typeof trendingTracksQuerySchema>;
