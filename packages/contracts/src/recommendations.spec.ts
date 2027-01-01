import { describe, expect, it } from 'vitest';
import {
  recommendationCount,
  recommendationReasonSchema,
  recommendationsSchema,
  recommendedTrackSchema,
} from './recommendations.js';

const track = {
  id: '019b2c00-0000-7000-8000-0000000000bb',
  title: 'A Song',
  artistName: 'An Artist',
  albumName: null,
  artworkUrl: null,
  durationMs: 200_000,
  genre: 'Jazz',
};
const trending = { ...track, reason: { kind: 'trending' } };

describe('recommendationReasonSchema', () => {
  it.each([
    { kind: 'artist', artistName: 'An Artist' },
    { kind: 'genre', genre: 'Jazz' },
    { kind: 'trending' },
  ])('accepts %j', (reason) => {
    expect(recommendationReasonSchema.parse(reason)).toEqual(reason);
  });

  it.each([
    { kind: 'artist' },
    { kind: 'artist', artistName: '' },
    { kind: 'genre' },
    { kind: 'genre', genre: '' },
    { kind: 'friend' },
  ])('refuses %j', (reason) => {
    expect(recommendationReasonSchema.safeParse(reason).success).toBe(false);
  });
});

describe('recommendationsSchema', () => {
  const withTracks = (count: number) => ({
    basis: 'taste',
    tracks: Array.from({ length: count }, () => trending),
  });

  it('accepts up to the maximum number of songs and no more', () => {
    const accepts = (count: number) =>
      recommendationsSchema.safeParse(withTracks(count)).success;
    expect(
      [0, recommendationCount, recommendationCount + 1].map(accepts),
    ).toEqual([true, true, false]);
  });

  it('needs a known basis', () => {
    expect(
      recommendationsSchema.safeParse({ basis: 'guess', tracks: [] }).success,
    ).toBe(false);
  });

  it('needs a reason on every song, and drops fields nobody asked for', () => {
    expect(recommendedTrackSchema.safeParse(track).success).toBe(false);
    expect(
      recommendedTrackSchema.parse({ ...trending, providerTrackId: 'x' }),
    ).toEqual(trending);
  });
});
