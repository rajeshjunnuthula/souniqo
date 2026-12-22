import {
  artistNameMaxLength,
  genreMaxLength,
  trackTitleMaxLength,
} from '@souniqo/contracts';
import { MusicProvider } from '@souniqo/database';
import { z } from 'zod';
import type { ProviderTrack } from './musicProvider.js';

const maxProviderTrackIdLength = 64;
const maxArtworkUrlLength = 2048;
const minDurationSeconds = 1;
const maxDurationSeconds = 24 * 60 * 60;
const millisecondsPerSecond = 1000;

/** Best first. Audius offers these three sizes. */
const artworkSizePreference = ['480x480', '150x150', '1000x1000'] as const;

/**
 * Audius sends the three sizes plus other things (a `mirrors` list of backup hosts). Only the sizes
 * are read. If the artwork is not in the shape we expect, the track simply has no artwork: a
 * picture we cannot read must never hide a song we can play.
 */
const artworkSchema = z
  .object({
    '150x150': z.string().nullish(),
    '480x480': z.string().nullish(),
    '1000x1000': z.string().nullish(),
  })
  .nullish()
  .catch(undefined);

/**
 * Only the fields we read. Everything else Audius sends (about 100 more per track, plus a large
 * user object) is dropped here by Zod, so it can never leak further into the app.
 */
const audiusTrackSchema = z.object({
  id: z.string().min(1).max(maxProviderTrackIdLength),
  title: z.string(),
  duration: z.number(),
  genre: z.string().nullish(),
  is_streamable: z.boolean().nullish(),
  is_delete: z.boolean().nullish(),
  is_unlisted: z.boolean().nullish(),
  is_available: z.boolean().nullish(),
  is_stream_gated: z.boolean().nullish(),
  access: z.object({ stream: z.boolean().nullish() }).nullish(),
  artwork: artworkSchema,
  user: z
    .object({
      name: z.string().nullish(),
      handle: z.string().nullish(),
    })
    .nullish(),
});
type AudiusTrack = z.infer<typeof audiusTrackSchema>;

export type DropReason = 'invalidShape' | 'missingArtist' | 'invalidDuration';

export type NormalizeResult =
  | { status: 'ok'; track: ProviderTrack }
  | { status: 'dropped'; reason: DropReason };

export interface NormalizedTracks {
  tracks: ProviderTrack[];
  skippedCount: number;
  skippedByReason: Record<DropReason, number>;
}

function cut(text: string, maxLength: number): string {
  return Array.from(text).slice(0, maxLength).join('');
}

function trimmedOrNull(
  text: string | null | undefined,
  maxLength: number,
): string | null {
  const trimmed = text?.trim() ?? '';
  return trimmed === '' ? null : cut(trimmed, maxLength);
}

/** Only a plain https address is accepted. Anything else becomes "no artwork". */
function httpsAddressOrNull(value: string | null | undefined): string | null {
  const text = value?.trim() ?? '';
  if (text === '' || text.length > maxArtworkUrlLength) {
    return null;
  }
  try {
    const url = new URL(text);
    return url.protocol === 'https:' && url.username === '' ? text : null;
  } catch {
    return null;
  }
}

function pickArtwork(artwork: AudiusTrack['artwork']): string | null {
  const addresses = artworkSizePreference.map((size) =>
    httpsAddressOrNull(artwork?.[size]),
  );
  return addresses.find((address) => address !== null) ?? null;
}

/** Playable only if every flag Audius gives us agrees. A missing "is_streamable" counts as no. */
function isPlayable(raw: AudiusTrack): boolean {
  return (
    raw.is_streamable === true &&
    raw.is_delete !== true &&
    raw.is_unlisted !== true &&
    raw.is_available !== false &&
    raw.is_stream_gated !== true &&
    raw.access?.stream !== false
  );
}

function dropped(reason: DropReason): NormalizeResult {
  return { status: 'dropped', reason };
}

/** The only function that reads Audius track JSON. Pure: same input, same output. */
export function normalizeAudiusTrack(raw: unknown): NormalizeResult {
  const parsed = audiusTrackSchema.safeParse(raw);
  if (!parsed.success) {
    return dropped('invalidShape');
  }
  const audius = parsed.data;

  const title = trimmedOrNull(audius.title, trackTitleMaxLength);
  if (title === null) {
    return dropped('invalidShape');
  }
  const artistName =
    trimmedOrNull(audius.user?.name, artistNameMaxLength) ??
    trimmedOrNull(audius.user?.handle, artistNameMaxLength);
  if (artistName === null) {
    return dropped('missingArtist');
  }
  // Zod has already refused NaN and infinity, so only the range is left to check.
  const durationOk =
    audius.duration >= minDurationSeconds &&
    audius.duration <= maxDurationSeconds;
  if (!durationOk) {
    return dropped('invalidDuration');
  }

  return {
    status: 'ok',
    track: {
      provider: MusicProvider.audius,
      providerTrackId: audius.id,
      title,
      artistName,
      // Audius has no reliable album field (albums are playlists), so we do not guess.
      albumName: null,
      artworkUrl: pickArtwork(audius.artwork),
      durationMs: Math.round(audius.duration * millisecondsPerSecond),
      genre: trimmedOrNull(audius.genre, genreMaxLength),
      isStreamable: isPlayable(audius),
    },
  };
}

function emptyDropCounts(): Record<DropReason, number> {
  return { invalidShape: 0, missingArtist: 0, invalidDuration: 0 };
}

/** Cleans a whole list. A bad item is skipped and counted; it never fails the list. */
export function normalizeAudiusTracks(
  rawItems: readonly unknown[],
): NormalizedTracks {
  const tracks: ProviderTrack[] = [];
  const skippedByReason = emptyDropCounts();
  for (const raw of rawItems) {
    const result = normalizeAudiusTrack(raw);
    if (result.status === 'ok') {
      tracks.push(result.track);
    } else {
      skippedByReason[result.reason] += 1;
    }
  }
  return {
    tracks,
    skippedCount: rawItems.length - tracks.length,
    skippedByReason,
  };
}
