import type { Track } from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import { mixTracks } from './mixTracks.js';

const songs = (...ids: string[]): Track[] =>
  ids.map((id) => ({
    id,
    title: id,
    artistName: `Artist ${id}`,
    albumName: null,
    artworkUrl: null,
    durationMs: 1000,
    genre: null,
  }));
const mixed = (lists: Track[][], count = 20): string[] =>
  mixTracks(lists, count).map((track) => track.id);

describe('mixTracks', () => {
  it('takes one from each list in turn, also when they differ in length', () => {
    expect(
      mixed([songs('a1', 'a2', 'a3'), songs('b1'), songs('c1', 'c2')]),
    ).toEqual(['a1', 'b1', 'c1', 'a2', 'c2', 'a3']);
  });

  it('keeps a song once, at its best place', () => {
    expect(mixed([songs('a', 'x'), songs('b', 'a')])).toEqual(['a', 'b', 'x']);
  });

  it('shows a song that was uploaded twice only once', () => {
    const [first] = songs('a');
    const again = songs('a').map((track) => ({
      ...track,
      id: 'other',
      title: ' A ',
    }));
    expect(mixTracks([songs('a'), again], 20)).toEqual([first]);
  });

  it('stops at the count, and copes with nothing', () => {
    expect(mixed([songs('a', 'b', 'c')], 2)).toEqual(['a', 'b']);
    expect(mixed([])).toEqual([]);
  });
});
