import type { RecommendedTrack } from '@souniqo/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { TrackListState } from '@/lib/catalog/trackListLoader';
import { MadeForYouView } from './madeForYouView';

const jazz: RecommendedTrack = {
  id: '019b2c00-0000-7000-8000-0000000000aa',
  title: 'Solace',
  artistName: 'Thomas',
  albumName: null,
  artworkUrl: null,
  durationMs: 200_000,
  genre: 'Jazz',
  reason: { kind: 'genre', genre: 'Jazz' },
};
const byAna: RecommendedTrack = {
  ...jazz,
  id: '019b2c00-0000-7000-8000-0000000000bb',
  title: 'Luna',
  artistName: 'Ana',
  reason: { kind: 'artist', artistName: 'Ana' },
};
const ready = (
  tracks: RecommendedTrack[],
): TrackListState<RecommendedTrack> => ({
  status: 'ready',
  tracks,
  nextCursor: null,
  isLoadingMore: false,
  moreMessage: undefined,
});

const view = (state: TrackListState<RecommendedTrack>): string =>
  renderToStaticMarkup(
    <MadeForYouView
      state={state}
      playback={{
        isCurrent: (track) => track.id === byAna.id,
        isPlaying: true,
        play: vi.fn(),
      }}
    />,
  );

describe('MadeForYouView', () => {
  it('shows the songs in order, each with its reason', () => {
    const html = view(ready([jazz, byAna]));
    expect(html).toContain('Made for you');
    const order = [
      'Solace',
      'Because you like Jazz',
      'Luna',
      'An artist you like',
    ].map((text) => html.indexOf(`>${text}<`));
    expect(Math.min(...order)).toBeGreaterThan(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('marks only the song that is playing', () => {
    const html = view(ready([jazz, byAna]));
    expect(html).toContain('aria-label="Play Solace by Thomas"');
    expect(html).toContain('aria-label="Playing Luna by Ana"');
  });

  it('keeps the space with grey shapes while loading', () => {
    const html = view({ status: 'loading' });
    expect(html).toContain('Made for you');
    expect(html).toContain('aria-busy="true"');
  });

  it.each<[string, TrackListState<RecommendedTrack>]>([
    ['there is nothing to show', ready([])],
    ['it failed', { status: 'error', message: 'Broken.' }],
  ])('is not there at all when %s', (_when, state) => {
    expect(view(state)).toBe('');
  });
});
