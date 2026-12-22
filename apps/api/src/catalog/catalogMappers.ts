import type { Track } from '@souniqo/contracts';
import type { TrackRow } from './trackStore.js';

/** The only way a stored track becomes something a browser sees: every field named, none copied by spread. */
export function toPublicTrack(row: TrackRow): Track {
  return {
    id: row.id,
    title: row.title,
    artistName: row.artistName,
    albumName: row.albumName,
    artworkUrl: row.artworkUrl,
    durationMs: row.durationMs,
    genre: row.genre,
  };
}
