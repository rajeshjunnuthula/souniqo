import { z } from 'zod';

/** The moods songs can be found by. */
export const musicMoods = [
  'sad',
  'romantic',
  'happy',
  'calm',
  'party',
  'angry',
] as const;
export const musicMoodSchema = z.enum(musicMoods);
export type MusicMood = z.infer<typeof musicMoodSchema>;

/** How many songs a mood answers with. */
export const moodTrackCount = 20;

export const moodTracksQuerySchema = z.object({ mood: musicMoodSchema });
export type MoodTracksQuery = z.infer<typeof moodTracksQuerySchema>;

const wordsOf: Record<MusicMood, readonly string[]> = {
  sad: [
    'sad',
    'sadness',
    'heartbreak',
    'heartbroken',
    'crying',
    'melancholy',
    'melancholic',
  ],
  romantic: ['love', 'romantic', 'romance'],
  happy: ['happy', 'happiness', 'cheerful', 'joyful', 'upbeat'],
  calm: ['calm', 'calming', 'relax', 'relaxing', 'peaceful', 'chill', 'sleep'],
  party: ['party', 'workout', 'gym', 'energetic', 'energy'],
  angry: ['angry', 'anger', 'rage', 'aggressive'],
};

const moodByWord = new Map<string, MusicMood>(
  musicMoods.flatMap((mood) =>
    wordsOf[mood].map((word): [string, MusicMood] => [word, mood]),
  ),
);

/** Words that may stand next to a mood without naming a song. */
const plainWords = new Set([
  'some',
  'song',
  'songs',
  'music',
  'track',
  'tracks',
  'playlist',
  'mood',
  'vibe',
  'vibes',
]);

/**
 * The mood a search is about, when it is about nothing else: "sad" and "Love songs" are moods,
 * "Sad Girls Luv" is a title. With two moods ("sad love songs") the first one counts.
 */
export function moodOfSearch(text: string): MusicMood | undefined {
  const words = text
    .normalize('NFKC')
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}']+/u)
    .filter((word) => word !== '' && !plainWords.has(word));
  const moods = words.map((word) => moodByWord.get(word));
  return moods.includes(undefined) ? undefined : moods[0];
}
