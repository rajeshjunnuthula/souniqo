import { createHash, randomBytes } from 'node:crypto';

/** A random 256-bit token. It is shown to the browser once; only its hash is ever stored. */
export function generateRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

/** SHA-256 is enough here: the input is 256 bits of randomness, not a guessable password. */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
