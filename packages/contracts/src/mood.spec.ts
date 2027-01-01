import { describe, expect, it } from 'vitest';
import { moodOfSearch, moodTracksQuerySchema } from './mood.js';

describe('moodOfSearch', () => {
  it.each([
    ['Sad', 'sad'],
    ['  sad   SONGS ', 'sad'],
    ['some heartbreak music', 'sad'],
    ['love', 'romantic'],
    ['Romantic songs', 'romantic'],
    ['happy', 'happy'],
    ['chill vibes', 'calm'],
    ['workout playlist', 'party'],
    ['angry', 'angry'],
    ['sad love songs', 'sad'],
    ['sad, sad songs!', 'sad'],
  ])('%s is a mood', (text, mood) => {
    expect(moodOfSearch(text)).toBe(mood);
  });

  it.each([
    'Sad Girls Luv',
    'I love you',
    'Love Me Like You Do',
    'gloves',
    'songs',
    '',
    '!!!',
    'constructor',
    'प्यार',
  ])('"%s" is not', (text) => {
    expect(moodOfSearch(text)).toBeUndefined();
  });
});

it('accepts only the moods we have', () => {
  expect(moodTracksQuerySchema.safeParse({ mood: 'sad' }).success).toBe(true);
  for (const mood of ['Melancholy', '', undefined]) {
    expect(moodTracksQuerySchema.safeParse({ mood }).success).toBe(false);
  }
});
