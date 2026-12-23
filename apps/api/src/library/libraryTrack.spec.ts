import { libraryTrackSchema } from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import { trackRow, uuid } from './libraryFixtures.js';
import { toLibraryTrack } from './libraryTrack.js';

describe('toLibraryTrack', () => {
  it('shows only the public fields plus isAvailable', () => {
    const shown = toLibraryTrack(trackRow(uuid(1)));
    expect(Object.keys(shown).sort()).toEqual([
      'albumName',
      'artistName',
      'artworkUrl',
      'durationMs',
      'genre',
      'id',
      'isAvailable',
      'title',
    ]);
    expect(libraryTrackSchema.safeParse(shown).success).toBe(true);
  });

  it('never carries the provider or its id', () => {
    const text = JSON.stringify(toLibraryTrack(trackRow(uuid(1))));
    expect(text).not.toContain('audius');
    expect(text).not.toContain('provider-');
    expect(text).not.toContain('isStreamable');
  });

  it('says a song that was taken down is not available', () => {
    expect(
      toLibraryTrack(trackRow(uuid(1), { isStreamable: false })).isAvailable,
    ).toBe(false);
    expect(
      toLibraryTrack(trackRow(uuid(1), { isStreamable: true })).isAvailable,
    ).toBe(true);
  });
});
