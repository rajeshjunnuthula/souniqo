import { describe, expect, it } from 'vitest';
import { namesArtist } from './namesArtist.js';

describe('namesArtist', () => {
  const isNamed = namesArtist(['sad  Nina songs', 'College Music']);

  it.each(['nina', ' NINA ', 'college music'])('finds %s', (name) => {
    expect(isNamed(name)).toBe(true);
  });

  it.each(['Nin', 'Music Nina', 'Someone'])('does not find %s', (name) => {
    expect(isNamed(name)).toBe(false);
  });
});
