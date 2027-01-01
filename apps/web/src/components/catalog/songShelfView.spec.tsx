import type { Track } from '@souniqo/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { SongShelfView } from './songShelfView';

const song: Track = {
  id: '019b2c00-0000-7000-8000-0000000000aa',
  title: 'Solace',
  artistName: 'Thomas',
  albumName: null,
  artworkUrl: null,
  durationMs: 200_000,
  genre: null,
};

it('shows songs under its title, also without a note', () => {
  const html = renderToStaticMarkup(
    <SongShelfView
      title="Sad songs"
      state={{
        status: 'ready',
        tracks: [song],
        nextCursor: null,
        isLoadingMore: false,
        moreMessage: undefined,
      }}
      playback={{ isCurrent: () => false, isPlaying: false, play: vi.fn() }}
    />,
  );
  expect(html).toContain('>Sad songs</h2>');
  expect(html).toContain('aria-label="Play Solace by Thomas"');
});
