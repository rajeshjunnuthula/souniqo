import { z } from 'zod';
import { cursorMaxLength, trackSchema } from './catalog.js';
import { envelopeOf } from './envelope.js';

// ---- limits (one place, so the API, the website and the tests agree)
export const playlistNameMaxLength = 100;
export const maxPlaylistsPerUser = 100;
export const maxTracksPerPlaylist = 1000;
/** Lists in the library come in pages of exactly this many songs. */
export const libraryPageSize = 50;
/** How many songs `GET /v1/me/likes/status` is asked about at once. */
export const likeStatusMaxIds = 50;
/** A playlist's cover is a mosaic of this many song covers. */
export const playlistCoverCount = 4;

const cursorSchema = z.string().min(1).max(cursorMaxLength);

/** Length in characters (an emoji is one), the way the database counts it. */
const lengthInCharacters = (text: string): number => Array.from(text).length;

/** `?cursor=` on every list in the library. */
export const libraryPageQuerySchema = z.object({
  cursor: cursorSchema.optional(),
});
export type LibraryPageQuery = z.infer<typeof libraryPageQuerySchema>;

// ---- playlist names

const bidiOverride = /[‪-‮⁦-⁩]/u;
const controlCharacter = /\p{Cc}/u;

/**
 * Trimmed, with runs of spaces and line breaks made into one space, then checked. Counts characters
 * the way the database does (an emoji is one). Invisible control characters and text-direction
 * overrides are refused: they let a name look like something it is not.
 */
export const playlistNameSchema = z
  .string()
  .transform((name) => name.trim().replace(/\s+/g, ' '))
  .pipe(
    z
      .string()
      .min(1, 'Give the playlist a name.')
      .refine(
        (name) => lengthInCharacters(name) <= playlistNameMaxLength,
        `Use at most ${playlistNameMaxLength} characters.`,
      )
      .refine(
        (name) => !controlCharacter.test(name) && !bidiOverride.test(name),
        'Remove the hidden characters from the name.',
      ),
  );

// ---- shapes

/** A song as the library shows it: the public track, plus whether it can still be played. */
export const libraryTrackSchema = trackSchema.extend({
  isAvailable: z.boolean(),
});
export type LibraryTrack = z.infer<typeof libraryTrackSchema>;

export const libraryTrackPageSchema = z.object({
  tracks: z.array(libraryTrackSchema),
  nextCursor: cursorSchema.nullable(),
});
export type LibraryTrackPage = z.infer<typeof libraryTrackPageSchema>;

export const playlistSummarySchema = z.object({
  id: z.uuid(),
  name: z
    .string()
    .min(1)
    .max(playlistNameMaxLength * 4),
  trackCount: z.number().int().min(0),
  durationMs: z.number().int().min(0),
  /** Up to four song covers for the mosaic. */
  coverUrls: z.array(z.url({ protocol: /^https$/ })).max(playlistCoverCount),
  updatedAt: z.iso.datetime(),
});
export type PlaylistSummary = z.infer<typeof playlistSummarySchema>;

export const playlistDetailSchema = z.object({
  playlist: playlistSummarySchema,
  tracks: z.array(libraryTrackSchema),
  nextCursor: cursorSchema.nullable(),
});
export type PlaylistDetail = z.infer<typeof playlistDetailSchema>;

export const historyTrackSchema = libraryTrackSchema.extend({
  lastPlayedAt: z.iso.datetime(),
  playCount: z.number().int().min(1),
});
export type HistoryTrack = z.infer<typeof historyTrackSchema>;

export const historyPageSchema = z.object({
  tracks: z.array(historyTrackSchema),
  nextCursor: cursorSchema.nullable(),
});
export type HistoryPage = z.infer<typeof historyPageSchema>;

// ---- requests

export const createPlaylistRequestSchema = z.object({
  name: playlistNameSchema,
});
export type CreatePlaylistRequest = z.infer<typeof createPlaylistRequestSchema>;

export const renamePlaylistRequestSchema = createPlaylistRequestSchema;
export type RenamePlaylistRequest = CreatePlaylistRequest;

export const addPlaylistTrackRequestSchema = z.object({ trackId: z.uuid() });
export type AddPlaylistTrackRequest = z.infer<
  typeof addPlaylistTrackRequestSchema
>;

/** Where a song should end up: a place from the top, counting from 0. */
export const movePlaylistTrackRequestSchema = z.object({
  position: z
    .number()
    .int()
    .min(0)
    .max(maxTracksPerPlaylist - 1),
});
export type MovePlaylistTrackRequest = z.infer<
  typeof movePlaylistTrackRequestSchema
>;

export const recordPlayRequestSchema = z.object({ trackId: z.uuid() });
export type RecordPlayRequest = z.infer<typeof recordPlayRequestSchema>;

// ---- addresses

export const playlistIdParamSchema = z.object({ playlistId: z.uuid() });
export type PlaylistIdParam = z.infer<typeof playlistIdParamSchema>;
export const playlistTrackParamsSchema = z.object({
  playlistId: z.uuid(),
  trackId: z.uuid(),
});
export type PlaylistTrackParams = z.infer<typeof playlistTrackParamsSchema>;
export const likedTrackParamSchema = z.object({ trackId: z.uuid() });
export type LikedTrackParam = z.infer<typeof likedTrackParamSchema>;

/** `?trackIds=a,b,c`: between 1 and 50 different song ids. */
export const likeStatusQuerySchema = z.object({
  trackIds: z
    .string()
    .transform((text) => text.split(','))
    .pipe(
      z
        .array(z.uuid())
        .min(1)
        .max(likeStatusMaxIds)
        .refine(
          (ids) => new Set(ids).size === ids.length,
          'List each song once.',
        ),
    ),
});
export type LikeStatusQuery = z.infer<typeof likeStatusQuerySchema>;

export const likeStatusSchema = z.object({
  likedTrackIds: z.array(z.uuid()),
});
export type LikeStatus = z.infer<typeof likeStatusSchema>;

// ---- answers

export const playlistsResponseSchema = envelopeOf(
  z.object({ playlists: z.array(playlistSummarySchema) }),
);
export type PlaylistsResponse = z.infer<typeof playlistsResponseSchema>;

export const playlistResponseSchema = envelopeOf(
  z.object({ playlist: playlistSummarySchema }),
);
export type PlaylistResponse = z.infer<typeof playlistResponseSchema>;

export const playlistDetailResponseSchema = envelopeOf(playlistDetailSchema);
export type PlaylistDetailResponse = z.infer<
  typeof playlistDetailResponseSchema
>;

/** `added` is false when the song was already in the playlist. */
export const addPlaylistTrackResponseSchema = envelopeOf(
  z.object({ playlist: playlistSummarySchema, added: z.boolean() }),
);
export type AddPlaylistTrackResponse = z.infer<
  typeof addPlaylistTrackResponseSchema
>;

export const libraryTrackPageResponseSchema = envelopeOf(
  libraryTrackPageSchema,
);
export type LibraryTrackPageResponse = z.infer<
  typeof libraryTrackPageResponseSchema
>;

export const historyPageResponseSchema = envelopeOf(historyPageSchema);
export type HistoryPageResponse = z.infer<typeof historyPageResponseSchema>;

export const likeStatusResponseSchema = envelopeOf(likeStatusSchema);
export type LikeStatusResponse = z.infer<typeof likeStatusResponseSchema>;
