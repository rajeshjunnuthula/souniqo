import {
  aiSearchTextMaxLength,
  searchQueryMaxLength,
} from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import { infoOf, searchModeOf, searchModes } from './searchMode';
import { parseSearchText } from './searchText';

describe('search modes', () => {
  it('reads the address, and treats anything unknown as an ordinary search', () => {
    expect(searchModeOf('mood')).toBe('mood');
    expect(searchModeOf(null)).toBe('words');
    expect(searchModeOf('MOOD; drop')).toBe('words');
  });

  it('gives each mode its own information', () => {
    for (const info of searchModes) {
      expect(infoOf(info.mode)).toBe(info);
    }
  });

  it('allows a sentence to be longer than a search', () => {
    const text = 'a'.repeat(searchQueryMaxLength + 1);
    const kindIn = (mode: 'words' | 'mood', value: string): string =>
      parseSearchText(value, infoOf(mode).maxLength).kind;
    expect(kindIn('words', text)).toBe('tooLong');
    expect(kindIn('mood', text)).toBe('valid');
    expect(kindIn('mood', 'a'.repeat(aiSearchTextMaxLength + 1))).toBe(
      'tooLong',
    );
  });
});
