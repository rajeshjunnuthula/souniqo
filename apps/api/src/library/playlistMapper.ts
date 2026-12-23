import type { PlaylistSummary } from '@souniqo/contracts';
import type { PlaylistSummaryRow } from './playlistsStore.js';

/** A playlist as the browser sees it: every field named, nothing (such as the owner) copied across. */
export function toPlaylistSummary(row: PlaylistSummaryRow): PlaylistSummary {
  return {
    id: row.id,
    name: row.name,
    trackCount: row.trackCount,
    durationMs: row.durationMs,
    coverUrls: row.coverUrls,
    updatedAt: row.updatedAt.toISOString(),
  };
}
