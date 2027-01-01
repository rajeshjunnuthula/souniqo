import { aiSearchPhraseCount } from '@souniqo/contracts';

/** Words that say nothing about which music is meant. */
const fillerWords = new Set(
  `a an and any are as at be but by can do find for from give good great have i i'd i'm in is it
  like listen listening me more music my nice not of on or play please slightly similar some
  something song songs sound sounds style than that the them these this those to too track tracks
  tune tunes very want when which while with would you`.split(/\s+/),
);

/**
 * Short searches from a sentence, without an AI. The music service only finds songs that match
 * every word, so a whole sentence finds nothing: neighbouring words, two at a time, do better.
 */
export function wordPairs(text: string): string[] {
  const words = text
    .toLowerCase()
    .replaceAll('’', "'")
    // Letters in any language, with the marks that Telugu or Hindi vowels are written with.
    .split(/[^\p{L}\p{M}\p{N}'&-]+/u)
    .filter((word) => /[\p{L}\p{N}]/u.test(word) && !fillerWords.has(word));
  if (words.length === 1) {
    return words;
  }
  const pairs = words
    .slice(1)
    .map((word, index) => `${words[index] ?? ''} ${word}`);
  return [...new Set(pairs)].slice(0, aiSearchPhraseCount);
}
