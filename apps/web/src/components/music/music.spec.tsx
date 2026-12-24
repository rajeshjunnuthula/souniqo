import type { Track } from '@souniqo/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Artwork } from './artwork';
import { TrackCard } from './trackCard';
import { TrackRow } from './trackRow';

const track: Track = {
  id: '019b2c00-0000-7000-8000-0000000000aa',
  title: 'Lofi <b>Mix</b>',
  artistName: 'Someone & Co',
  albumName: null,
  artworkUrl: 'https://cdn.example/a.jpg',
  durationMs: 215_000,
  genre: 'Electronic',
};

const row = (overrides: Partial<Parameters<typeof TrackRow>[0]> = {}): string =>
  renderToStaticMarkup(
    <ul>
      <TrackRow
        track={track}
        position={3}
        isCurrent={false}
        isPlaying={false}
        onPlay={vi.fn()}
        {...overrides}
      />
    </ul>,
  );

describe('Artwork', () => {
  it('shows the picture, lazily, without sending the page address along', () => {
    const html = renderToStaticMarkup(
      <Artwork url="https://cdn.example/a.jpg" />,
    );
    expect(html).toContain('src="https://cdn.example/a.jpg"');
    expect(html).toContain('loading="lazy"');
    expect(html).toMatch(/referrerpolicy="no-referrer"/i);
    expect(html).toContain('alt=""');
  });

  it('draws only the placeholder when there is no picture', () => {
    expect(renderToStaticMarkup(<Artwork url={null} />)).not.toContain('<img');
  });
});

describe('TrackRow', () => {
  it('shows the position, title, artist, genre and length', () => {
    const html = row();
    expect(html).toContain('>3<');
    expect(html).toContain('Someone &amp; Co');
    expect(html).toContain('Electronic');
    expect(html).toContain('3:35');
  });

  it('gives the play button a full description', () => {
    expect(row()).toContain(
      'aria-label="Play Lofi &lt;b&gt;Mix&lt;/b&gt; by Someone &amp; Co"',
    );
  });

  it('never turns a title into markup', () => {
    const html = row();
    expect(html).not.toContain('<b>Mix</b>');
    expect(html).toContain('Lofi &lt;b&gt;Mix&lt;/b&gt;');
  });

  it('leaves the genre empty when there is none', () => {
    expect(row({ track: { ...track, genre: null } })).toContain(
      '<span class="track-row__genre"></span>',
    );
  });

  it('marks the loaded track and swaps the number for moving bars while it plays', () => {
    const playing = row({ isCurrent: true, isPlaying: true });
    expect(playing).toContain('track-row--current');
    expect(playing).toContain('playback-indicator--moving');
    expect(playing).not.toContain('>3<');
    const paused = row({ isCurrent: true, isPlaying: false });
    expect(paused).toContain('playback-indicator');
    expect(paused).not.toContain('playback-indicator--moving');
  });

  it('does not mark other tracks as current', () => {
    expect(row()).not.toContain('track-row--current');
  });
});

describe('TrackRow in the library', () => {
  it('adds a heart and a menu, and the layout that has room for them', () => {
    const html = row({
      heart: <button>HEART</button>,
      menu: <button>MENU</button>,
    });
    expect(html).toContain('track-row--actions');
    expect(html).toContain('<button>HEART</button>');
    expect(html).toContain('<button>MENU</button>');
  });

  it('has no extra columns without them (search before the library, and tests)', () => {
    const html = row();
    expect(html).not.toContain('track-row--actions');
    expect(html).not.toContain('track-row__heart');
    expect(html).not.toContain('track-row__more');
  });

  it('puts other words in the grey column instead of the genre', () => {
    const html = row({ extra: '2 hours ago · 5 plays' });
    expect(html).toContain('2 hours ago · 5 plays');
    expect(html).not.toContain('Electronic');
  });

  it('greys out a song that was taken down, says so, and cannot be played', () => {
    const html = row({ isAvailable: false });
    expect(html).toContain('track-row--unavailable');
    expect(html).toContain('Unavailable');
    expect(html).toContain(
      '<span class="track-row__artist">Unavailable</span>',
    );
    expect(html).not.toContain('track-row__artist">Someone');
    expect(html).toMatch(/<button[^>]*class="track-row__play"[^>]*disabled=""/);
  });

  it('a song that is available can be played', () => {
    expect(row()).not.toMatch(/track-row__play"[^>]*disabled/);
  });
});

describe('TrackCard', () => {
  const card = (isCurrent: boolean, isPlaying: boolean): string =>
    renderToStaticMarkup(
      <ul>
        <TrackCard
          track={track}
          isCurrent={isCurrent}
          isPlaying={isPlaying}
          onPlay={vi.fn()}
        />
      </ul>,
    );

  it('describes the button by what pressing it does', () => {
    expect(card(false, false)).toContain('aria-label="Play Lofi');
    expect(card(true, false)).toContain('aria-label="Play Lofi');
    expect(card(true, true)).toContain('aria-label="Playing Lofi');
  });

  it('marks the loaded track', () => {
    expect(card(true, false)).toContain('track-card--current');
    expect(card(false, false)).not.toContain('track-card--current');
  });
});
