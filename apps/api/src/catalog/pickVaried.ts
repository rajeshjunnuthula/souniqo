import type { Track } from '@souniqo/contracts';
import { nameKey, songKey } from './songKey.js';

/** One artist's songs should not fill a list that is meant to have variety. */
export const maxTracksPerArtist = 2;

/**
 * The first `count` songs, each once (also when uploaded twice) and only a couple by one artist.
 * `isWanted` lifts that last limit for an artist someone asked for.
 */
export function pickVaried<Item extends Pick<Track, 'artistName' | 'title'>>(
  tracks: readonly Item[],
  count: number,
  isWanted: (artistName: string) => boolean = () => false,
): Item[] {
  const songs = new Set<string>();
  const perArtist = new Map<string, number>();
  const picked: Item[] = [];
  for (const track of tracks) {
    if (picked.length >= count) {
      break;
    }
    const song = songKey(track);
    const artist = nameKey(track.artistName);
    const soFar = perArtist.get(artist) ?? 0;
    const hasRoom = soFar < maxTracksPerArtist || isWanted(track.artistName);
    if (!songs.has(song) && hasRoom) {
      songs.add(song);
      perArtist.set(artist, soFar + 1);
      picked.push(track);
    }
  }
  return picked;
}
