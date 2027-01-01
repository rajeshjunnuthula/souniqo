import type {
  RecommendationReason,
  RecommendedTrack,
  Track,
} from '@souniqo/contracts';
import {
  recommendationSettings,
  scoreWeights,
} from './recommendationSettings.js';
import { isMusic } from '../catalog/musicGenres.js';
import { nameKey, songKey } from '../catalog/songKey.js';
import type { Taste } from './taste.js';

export interface Candidate {
  track: Track;
  /**
   * Its place in the list it came from: 1 for the top, falling towards 0 at the longest list's end.
   * The same scale for every list, so second place in a short list is still a good place.
   */
  standing: number;
}

interface ScoredCandidate {
  track: RecommendedTrack;
  score: number;
}

/** Every kind of list is treated the same, so a favourite artist's songs compete with trending ones. */
function inListOrder(tracks: readonly Track[]): Candidate[] {
  return tracks.map((track, index) => ({
    track,
    standing: 1 - index / recommendationSettings.candidatesPerSource,
  }));
}

export function candidatesFromTrending(tracks: readonly Track[]): Candidate[] {
  return inListOrder(tracks);
}

/** A search for an artist also finds other people's songs: only the artist's own are kept. */
export function candidatesFromArtistSearch(
  tracks: readonly Track[],
  artistName: string,
): Candidate[] {
  const wanted = nameKey(artistName);
  return inListOrder(
    tracks.filter((track) => nameKey(track.artistName) === wanted),
  );
}

/** One entry per song, keeping the best standing when several lists had it. */
export function mergeCandidates(candidates: readonly Candidate[]): Candidate[] {
  const byId = new Map<string, Candidate>();
  for (const candidate of candidates) {
    const known = byId.get(candidate.track.id);
    if (known === undefined || candidate.standing > known.standing) {
      byId.set(candidate.track.id, candidate);
    }
  }
  return [...byId.values()];
}

function reasonFor(
  track: Track,
  artist: number,
  genre: number,
): RecommendationReason {
  const { minAffinity } = recommendationSettings;
  if (artist >= minAffinity && artist >= genre) {
    return { kind: 'artist', artistName: track.artistName };
  }
  if (genre >= minAffinity && track.genre !== null) {
    return { kind: 'genre', genre: track.genre };
  }
  return { kind: 'trending' };
}

function scored({ track, standing }: Candidate, taste: Taste): ScoredCandidate {
  const artist = taste.artists.get(nameKey(track.artistName)) ?? 0;
  const genre = track.genre === null ? 0 : (taste.genres.get(track.genre) ?? 0);
  return {
    track: { ...track, reason: reasonFor(track, artist, genre) },
    score:
      scoreWeights.artist * artist +
      scoreWeights.genre * genre +
      scoreWeights.standing * standing,
  };
}

/**
 * Best first. Leaves out spoken word, songs the person skipped away from, second uploads of the same song, and
 * more than a couple of songs by one artist. Equal scores are ordered by id, so the same input
 * always gives the same list.
 */
export function rank(
  candidates: readonly Candidate[],
  taste: Taste,
  count: number,
): RecommendedTrack[] {
  const best = mergeCandidates(candidates)
    .filter(
      ({ track }) => isMusic(track) && (taste.tracks.get(track.id) ?? 0) >= 0,
    )
    .map((candidate) => scored(candidate, taste))
    .sort((a, b) => b.score - a.score || (a.track.id < b.track.id ? -1 : 1));

  const picked: RecommendedTrack[] = [];
  const perArtist = new Map<string, number>();
  const titlesSeen = new Set<string>();
  for (const { track } of best) {
    const artist = nameKey(track.artistName);
    const song = songKey(track);
    const fromArtist = perArtist.get(artist) ?? 0;
    if (
      titlesSeen.has(song) ||
      fromArtist >= recommendationSettings.maxTracksPerArtist
    ) {
      continue;
    }
    titlesSeen.add(song);
    perArtist.set(artist, fromArtist + 1);
    picked.push(track);
    if (picked.length === count) {
      break;
    }
  }
  return picked;
}
