import { searchQueryMaxLength } from '@souniqo/contracts';

/** What the address bar's `q` amounts to. */
export type SearchText =
  { kind: 'empty' } | { kind: 'tooLong' } | { kind: 'valid'; text: string };

/** Same cleaning the API does (trim, one space between words), so the page never sends what the API would refuse. */
export function parseSearchText(
  raw: string | null | undefined,
  maxLength = searchQueryMaxLength,
): SearchText {
  const text = (raw ?? '').trim().replace(/\s+/g, ' ');
  if (text === '') {
    return { kind: 'empty' };
  }
  return Array.from(text).length > maxLength
    ? { kind: 'tooLong' }
    : { kind: 'valid', text };
}
