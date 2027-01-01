import { describe, expect, it } from 'vitest';
import {
  aiSearchRequestSchema,
  aiSearchResultSchema,
  aiSearchTextMaxLength,
} from './aiSearch.js';

describe('aiSearchRequestSchema', () => {
  it('tidies the spaces', () => {
    expect(aiSearchRequestSchema.parse({ text: '  calm \n piano ' })).toEqual({
      text: 'calm piano',
    });
  });

  it('accepts the longest sentence and refuses a longer or blank one', () => {
    const parse = (text: string): boolean =>
      aiSearchRequestSchema.safeParse({ text }).success;
    expect(parse('a'.repeat(aiSearchTextMaxLength))).toBe(true);
    expect(parse('a'.repeat(aiSearchTextMaxLength + 1))).toBe(false);
    expect(parse('   ')).toBe(false);
  });
});

describe('aiSearchResultSchema', () => {
  it.each([
    { source: 'ai', searches: ['calm piano'], mood: null, tracks: [] },
    { source: 'ai', searches: ['calm piano'], mood: 'calm', tracks: [] },
    { source: 'normalSearch', reason: 'personalLimit', tracks: [] },
  ])('accepts %o', (result) => {
    expect(aiSearchResultSchema.parse(result)).toEqual(result);
  });

  it.each([
    { source: 'ai', searches: [], mood: null, tracks: [] },
    { source: 'ai', searches: ['a', 'b', 'c', 'd'], mood: null, tracks: [] },
    { source: 'ai', searches: ['a'], mood: 'Melancholy', tracks: [] },
    { source: 'normalSearch', tracks: [] },
    { source: 'normalSearch', reason: 'other', tracks: [] },
  ])('refuses %o', (result) => {
    expect(aiSearchResultSchema.safeParse(result).success).toBe(false);
  });
});
