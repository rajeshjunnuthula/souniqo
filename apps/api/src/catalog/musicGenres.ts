import type { TrendingGenre } from '@souniqo/contracts';

/** Things the music service carries that are not music. Typed, so a misspelling does not compile. */
const spokenGenres: readonly TrendingGenre[] = [
  'Audiobooks',
  'Comedy',
  'Podcasts',
  'Spoken Word',
];

/** False only for spoken word. An unlabelled track is given the benefit of the doubt. */
export function isMusic({ genre }: { genre: string | null }): boolean {
  return !spokenGenres.some((spoken) => spoken === genre);
}
