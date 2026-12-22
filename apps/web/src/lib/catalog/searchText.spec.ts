import { searchQueryMaxLength } from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import { parseSearchText } from './searchText';

describe('parseSearchText', () => {
  it.each([null, undefined, '', '   ', '\t\n '])(
    'treats %j as empty',
    (raw) => {
      expect(parseSearchText(raw)).toEqual({ kind: 'empty' });
    },
  );

  it('trims and collapses spaces, like the API', () => {
    expect(parseSearchText('  lofi   beats \n')).toEqual({
      kind: 'valid',
      text: 'lofi beats',
    });
  });

  it('accepts exactly the maximum length and refuses one more', () => {
    expect(parseSearchText('a'.repeat(searchQueryMaxLength)).kind).toBe(
      'valid',
    );
    expect(parseSearchText('a'.repeat(searchQueryMaxLength + 1)).kind).toBe(
      'tooLong',
    );
  });

  it('counts characters, not code units (an emoji is one)', () => {
    expect(parseSearchText('🎵'.repeat(searchQueryMaxLength)).kind).toBe(
      'valid',
    );
    expect(parseSearchText('🎵'.repeat(searchQueryMaxLength + 1)).kind).toBe(
      'tooLong',
    );
  });

  it('does not change what is searched for (case and punctuation stay)', () => {
    expect(parseSearchText('Rock & Roll!')).toEqual({
      kind: 'valid',
      text: 'Rock & Roll!',
    });
  });
});
