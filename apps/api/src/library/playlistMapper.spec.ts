import { playlistSummarySchema } from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import { toPlaylistSummary } from './playlistMapper.js';
import { uuid } from './libraryFixtures.js';
import type { PlaylistSummaryRow } from './playlistsStore.js';

describe('toPlaylistSummary', () => {
  it('shows the six public fields and nothing else, even if the row carries more', () => {
    const row = {
      id: uuid(1),
      name: 'Mix',
      updatedAt: new Date('2026-12-23T10:00:00.000Z'),
      trackCount: 3,
      durationMs: 600_000,
      coverUrls: ['https://cdn.example/a.jpg'],
      ownerId: uuid(900),
    } satisfies PlaylistSummaryRow & { ownerId: string };
    const shown = toPlaylistSummary(row);
    expect(Object.keys(shown).sort()).toEqual([
      'coverUrls',
      'durationMs',
      'id',
      'name',
      'trackCount',
      'updatedAt',
    ]);
    expect(shown.updatedAt).toBe('2026-12-23T10:00:00.000Z');
    expect(JSON.stringify(shown)).not.toContain(uuid(900));
    expect(playlistSummarySchema.safeParse(shown).success).toBe(true);
  });
});
