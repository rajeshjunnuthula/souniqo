import type { Track } from '@souniqo/contracts';

/** The same name in another case, Unicode form or spacing is the same name. */
export function nameKey(name: string): string {
  return name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** The same for two uploads of one song, which the music service lists as different tracks. */
export function songKey({
  artistName,
  title,
}: Pick<Track, 'artistName' | 'title'>): string {
  return JSON.stringify([nameKey(artistName), nameKey(title)]);
}
