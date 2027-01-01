import type { Track } from '@souniqo/contracts';
import { songKey } from '../catalog/songKey.js';

/** One from each list in turn, best first, each song once (also when uploaded twice), up to `count`. */
export function mixTracks(
  lists: readonly (readonly Track[])[],
  count: number,
): Track[] {
  const longest = Math.max(0, ...lists.map((list) => list.length));
  const inTurn = Array.from({ length: longest }, (_unused, position) =>
    lists.flatMap((list) => list.slice(position, position + 1)),
  ).flat();
  const seen = new Set<string>();
  const once = inTurn.filter((track) => {
    const key = songKey(track);
    const isNew = !seen.has(key);
    seen.add(key);
    return isNew;
  });
  return once.slice(0, count);
}
