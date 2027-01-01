/** The pieces of the browser's `crypto` that making an id needs. */
export interface RandomSource {
  randomUUID?: () => string;
  getRandomValues: (bytes: Uint8Array) => Uint8Array;
}

const hex = (byte: number): string => byte.toString(16).padStart(2, '0');

/**
 * A random (version 4) UUID. `randomUUID` only exists on secure pages (https and localhost), so on
 * a plain-http address, such as the computer's address on the home network, the id is built from
 * random bytes instead.
 */
export function randomUuid(source: RandomSource): string {
  if (typeof source.randomUUID === 'function') {
    return source.randomUUID();
  }
  const bytes = source.getRandomValues(new Uint8Array(16));
  // Version 4 in the top four bits of byte 6, and the standard variant in the top two bits of byte 8.
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const parts = [...bytes].map(hex);
  return [
    parts.slice(0, 4).join(''),
    parts.slice(4, 6).join(''),
    parts.slice(6, 8).join(''),
    parts.slice(8, 10).join(''),
    parts.slice(10, 16).join(''),
  ].join('-');
}
