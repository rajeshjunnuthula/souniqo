import type { Track } from '@souniqo/contracts';
import { pickVaried } from '../catalog/pickVaried.js';

/** One from each list in turn, best first, with variety (see `pickVaried`), up to `count`. */
export function mixTracks(
  lists: readonly (readonly Track[])[],
  count: number,
  isWanted?: (artistName: string) => boolean,
): Track[] {
  const longest = Math.max(0, ...lists.map((list) => list.length));
  const inTurn = Array.from({ length: longest }, (_unused, position) =>
    lists.flatMap((list) => list.slice(position, position + 1)),
  ).flat();
  return pickVaried(inTurn, count, isWanted);
}
