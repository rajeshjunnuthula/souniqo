import { describe, expect, it } from 'vitest';
import { pickVaried } from './pickVaried.js';

const song = (artistName: string, title: string) => ({ artistName, title });
const titles = (
  tracks: ReturnType<typeof song>[],
  count = 20,
  isWanted?: (artistName: string) => boolean,
): string[] => pickVaried(tracks, count, isWanted).map(({ title }) => title);

describe('pickVaried', () => {
  const list = [
    song('A', '1'),
    song(' a ', '2'),
    song('A', '3'),
    song('B', '4'),
  ];

  it('keeps two songs by one artist, however the name is typed', () => {
    expect(titles(list)).toEqual(['1', '2', '4']);
  });

  it('keeps them all for an artist someone asked for', () => {
    expect(titles(list, 20, (name) => name === 'A')).toEqual([
      '1',
      '2',
      '3',
      '4',
    ]);
  });

  it('keeps a song uploaded twice once, and that does not use up the artist', () => {
    expect(titles([song('A', 'x'), song('A', ' X '), song('A', 'y')])).toEqual([
      'x',
      'y',
    ]);
  });

  it('stops at the count', () => {
    expect(titles(list, 1)).toEqual(['1']);
    expect(titles(list, 0)).toEqual([]);
  });
});
