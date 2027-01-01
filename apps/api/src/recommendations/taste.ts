import { trendingGenreSchema, type TrendingGenre } from '@souniqo/contracts';
import { isMusic } from './musicGenres.js';
import {
  recommendationSettings,
  signalStrength,
  type SignalKind,
} from './recommendationSettings.js';

/** One thing a person did with a song. */
export interface TasteSignal {
  kind: SignalKind;
  at: Date;
  trackId: string;
  artistName: string;
  genre: string | null;
}

/** How much a person likes each artist, genre and song: 1 is their favourite, below 0 is dislike. */
export interface Taste {
  artists: ReadonlyMap<string, number>;
  genres: ReadonlyMap<string, number>;
  tracks: ReadonlyMap<string, number>;
  /** Strongest first, written the way the music service writes them. */
  topArtists: readonly string[];
  topGenres: readonly TrendingGenre[];
}

/** The same name in another case, Unicode form or spacing is the same name. */
export function nameKey(name: string): string {
  return name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function weightOf(signal: TasteSignal, now: number): number {
  const ageMs = Math.max(0, now - signal.at.getTime());
  return (
    signalStrength[signal.kind] *
    0.5 ** (ageMs / recommendationSettings.halfLifeMs)
  );
}

function addTo(totals: Map<string, number>, key: string, weight: number): void {
  totals.set(key, (totals.get(key) ?? 0) + weight);
}

/** Divides by the strongest feeling, so every value lands between -1 and 1. */
function scaled(totals: ReadonlyMap<string, number>): Map<string, number> {
  const strongest = [...totals.values()].reduce(
    (most, value) => Math.max(most, Math.abs(value)),
    0,
  );
  return strongest === 0
    ? new Map<string, number>()
    : new Map([...totals].map(([key, value]) => [key, value / strongest]));
}

/** The keys a person clearly likes, strongest first (then by name, so the answer never wobbles). */
function favourites(affinities: ReadonlyMap<string, number>): string[] {
  return [...affinities]
    .filter(([, value]) => value >= recommendationSettings.minAffinity)
    .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))
    .map(([key]) => key);
}

/** Spoken word is ignored: liking a podcast says nothing about music. */
export function tasteOf(signals: readonly TasteSignal[], now: number): Taste {
  const artistTotals = new Map<string, number>();
  const genreTotals = new Map<string, number>();
  const trackTotals = new Map<string, number>();
  const spelling = new Map<string, string>();
  for (const signal of signals.filter(isMusic)) {
    const weight = weightOf(signal, now);
    const artist = nameKey(signal.artistName);
    spelling.set(artist, signal.artistName);
    addTo(artistTotals, artist, weight);
    addTo(trackTotals, signal.trackId, weight);
    if (signal.genre !== null) {
      addTo(genreTotals, signal.genre, weight);
    }
  }
  const artists = scaled(artistTotals);
  const genres = scaled(genreTotals);
  return {
    artists,
    genres,
    tracks: scaled(trackTotals),
    topArtists: favourites(artists)
      .slice(0, recommendationSettings.topArtists)
      .map((key) => spelling.get(key) ?? key),
    // Only genres the music service has a trending list for.
    topGenres: favourites(genres)
      .flatMap((genre) => {
        const known = trendingGenreSchema.safeParse(genre);
        return known.success ? [known.data] : [];
      })
      .slice(0, recommendationSettings.topGenres),
  };
}
