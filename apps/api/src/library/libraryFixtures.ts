import type { TrackRow } from '../catalog/trackStore.js';

/** A stored song, with the provider fields that must never reach a browser. */
export function trackRow(
  id: string,
  changes: Partial<TrackRow> = {},
): TrackRow {
  return {
    id,
    provider: 'audius',
    providerTrackId: `provider-${id}`,
    title: `Song ${id}`,
    artistName: `Artist ${id}`,
    albumName: null,
    artworkUrl: `https://cdn.example/${id}.jpg`,
    durationMs: 200_000,
    genre: 'Electronic',
    isStreamable: true,
    metadataUpdatedAt: new Date('2026-12-01T00:00:00Z'),
    createdAt: new Date('2026-12-01T00:00:00Z'),
    ...changes,
  };
}

/** A well-formed UUID that is different for each number. */
export function uuid(n: number): string {
  return `019b2c00-0000-7000-8000-${String(n).padStart(12, '0')}`;
}
