import { nameKey } from '../catalog/songKey.js';

/** Says whether an artist is named, as whole words, in one of the searches. */
export function namesArtist(
  searches: readonly string[],
): (artistName: string) => boolean {
  const texts = searches.map((search) => ` ${nameKey(search)} `);
  return (artistName) => {
    const name = ` ${nameKey(artistName)} `;
    return texts.some((text) => text.includes(name));
  };
}
