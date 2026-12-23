import type { LibraryTrack } from '@souniqo/contracts';
import { toPublicTrack } from '../catalog/catalogMappers.js';
import type { TrackRow } from '../catalog/trackStore.js';

/** A stored song as the library shows it: the public song (an allow-list) plus whether it can still be played. */
export function toLibraryTrack(row: TrackRow): LibraryTrack {
  return { ...toPublicTrack(row), isAvailable: row.isStreamable };
}
