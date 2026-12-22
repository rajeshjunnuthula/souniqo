import { describe, expect, it } from 'vitest';
import { generateRefreshToken, hashRefreshToken } from './refreshTokens.js';

describe('refresh tokens', () => {
  it('are 256 bits of URL-safe randomness', () => {
    const token = generateRefreshToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('are unique', () => {
    const tokens = new Set(Array.from({ length: 1000 }, generateRefreshToken));
    expect(tokens.size).toBe(1000);
  });

  it('are stored as a 64-character SHA-256 hex digest, never as the token itself', () => {
    const token = generateRefreshToken();
    const hash = hashRefreshToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(token);
  });

  it('hash the same way every time, and differently for different tokens', () => {
    expect(hashRefreshToken('abc')).toBe(hashRefreshToken('abc'));
    expect(hashRefreshToken('abc')).not.toBe(hashRefreshToken('abd'));
    // Known SHA-256 of "abc": guards against a silent change of algorithm.
    expect(hashRefreshToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});
