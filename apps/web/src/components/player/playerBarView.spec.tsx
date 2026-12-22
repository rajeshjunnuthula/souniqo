import type { Track } from '@souniqo/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  PlayerBarView,
  withinTrack,
  type PlayerBarViewProps,
} from './playerBarView';

const track: Track = {
  id: '019b2c00-0000-7000-8000-0000000000aa',
  title: 'Doomsday',
  artistName: 'Fer Bronckers',
  albumName: null,
  artworkUrl: null,
  durationMs: 224_000,
  genre: null,
};

const base: PlayerBarViewProps = {
  track,
  status: 'paused',
  positionSeconds: 74,
  durationSeconds: 224,
  volume: 0.7,
  canPrevious: true,
  canNext: true,
  message: undefined,
  onTogglePlay: vi.fn(),
  onPrevious: vi.fn(),
  onNext: vi.fn(),
  onSeek: vi.fn(),
  onVolume: vi.fn(),
};

const render = (changes: Partial<PlayerBarViewProps> = {}): string =>
  renderToStaticMarkup(<PlayerBarView {...base} {...changes} />);

/** The opening tag of the button with this label. */
function buttonTag(html: string, label: string): string {
  const match = new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`).exec(
    html,
  );
  if (match === null) {
    throw new Error(`no button labelled ${label}`);
  }
  return match[0];
}

describe('PlayerBarView', () => {
  it('shows the track, the artist and both times', () => {
    const html = render();
    expect(html).toContain('Doomsday');
    expect(html).toContain('Fer Bronckers');
    expect(html).toContain('1:14');
    expect(html).toContain('3:44');
  });

  it('offers Pause while playing and Play otherwise', () => {
    expect(render({ status: 'playing' })).toContain('aria-label="Pause"');
    expect(render({ status: 'paused' })).toContain('aria-label="Play"');
  });

  it('labels every control', () => {
    const html = render();
    for (const label of ['Previous track', 'Next track', 'Play']) {
      expect(html).toContain(`aria-label="${label}"`);
    }
    expect(html).toContain('aria-label="Seek"');
    expect(html).toContain('aria-label="Volume"');
  });

  it('says nothing is playing, and switches the controls off, when there is no track', () => {
    const html = render({
      track: undefined,
      status: 'idle',
      positionSeconds: 0,
      durationSeconds: 0,
      canPrevious: false,
      canNext: false,
    });
    expect(html).toContain('Not playing');
    expect(html).toContain('Choose a song to start');
    expect(buttonTag(html, 'Play')).toMatch(/disabled/);
    expect(buttonTag(html, 'Previous track')).toMatch(/disabled/);
    expect(buttonTag(html, 'Next track')).toMatch(/disabled/);
  });

  it('turns previous and next off separately', () => {
    const html = render({ canPrevious: false });
    expect(buttonTag(html, 'Previous track')).toMatch(/disabled/);
    expect(buttonTag(html, 'Next track')).not.toMatch(/disabled/);
  });

  it('shows a problem instead of the artist, as an alert', () => {
    const html = render({
      status: 'error',
      message: "Couldn't play this track.",
    });
    expect(html).toContain('role="alert"');
    expect(html).toContain('Couldn&#x27;t play this track.');
    expect(html).not.toContain('>Fer Bronckers<');
  });

  it('has no alert when all is well', () => {
    expect(render()).not.toContain('role="alert"');
  });

  it('marks the play button busy only while a track is loading', () => {
    expect(buttonTag(render({ status: 'loading' }), 'Play')).toContain(
      'data-pending="true"',
    );
    expect(buttonTag(render({ status: 'paused' }), 'Play')).not.toContain(
      'data-pending',
    );
  });

  it('never shows a time beyond the length of the track', () => {
    const html = render({ positionSeconds: 999 });
    expect(html).not.toContain('16:39');
    expect(html.match(/3:44/g)).toHaveLength(2);
  });
});

describe('withinTrack', () => {
  it.each([
    [74, 224, 74],
    [999, 224, 224],
    [-5, 224, 0],
    [0, 224, 0],
    [224, 224, 224],
    [30, 0, 30],
    [-1, 0, 0],
  ])(
    'keeps %d seconds of a %d second track as %d',
    (seconds, length, shown) => {
      expect(withinTrack(seconds, length)).toBe(shown);
    },
  );
});
