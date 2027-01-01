import type { AiSearchResult, Track } from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import { aiSearchNotice } from './aiSearchNotice';

const song: Track = {
  id: '019b2c00-0000-7000-8000-0000000000aa',
  title: 'A Song',
  artistName: 'An Artist',
  albumName: null,
  artworkUrl: null,
  durationMs: 200_000,
  genre: null,
};
const byAi = (tracks: Track[]): AiSearchResult => ({
  source: 'ai',
  searches: ['calm piano', 'study music'],
  mood: null,
  tracks,
});

describe('aiSearchNotice', () => {
  it('says what the AI searched for', () => {
    expect(aiSearchNotice(byAi([song]))).toBe(
      'Searched for: calm piano · study music',
    );
    expect(aiSearchNotice(byAi([]))).toMatch(
      /^Searched for: calm piano · study music\. No songs found\./,
    );
  });

  it('names the mood whose songs were added, once', () => {
    const sad = (searches: string[]): AiSearchResult => ({
      source: 'ai',
      searches,
      mood: 'sad',
      tracks: [song],
    });
    expect(aiSearchNotice(sad(['missing you']))).toBe(
      'Searched for: missing you · sad songs',
    );
    expect(aiSearchNotice(sad(['sad songs']))).toBe('Searched for: sad songs');
  });

  it.each([
    ['personalLimit', /^You've used all your .*back tomorrow\./],
    ['appLimit', /^SOUNIQO's .*back tomorrow\./],
    ['unavailable', /^AI search isn't available right now\./],
  ] as const)('for %s: why, and what is shown instead', (reason, why) => {
    const notice = (tracks: Track[]): string =>
      aiSearchNotice({ source: 'normalSearch', reason, tracks });
    expect(notice([song])).toMatch(why);
    expect(notice([song])).toContain("Here's what a normal search found.");
    expect(notice([])).toMatch(why);
    expect(notice([])).toContain('A normal search found no songs.');
  });

  it('helps when it was not about music', () => {
    expect(
      aiSearchNotice({
        source: 'normalSearch',
        reason: 'notMusic',
        tracks: [],
      }),
    ).toBe(
      "That didn't sound like music. Try a mood, an activity or an artist.",
    );
  });
});
