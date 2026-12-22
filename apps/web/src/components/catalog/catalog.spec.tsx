import { trendingGenres } from '@souniqo/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { genreFromKey, keyFromGenre } from './genreSelect';
import { CardSkeletons, ListMessage, RowSkeletons } from './listStatus';

describe('genre menu keys', () => {
  it('"All genres" is no genre at all', () => {
    expect(genreFromKey('all')).toBeUndefined();
    expect(keyFromGenre(undefined)).toBe('all');
  });

  it('every real genre round-trips', () => {
    for (const genre of trendingGenres) {
      expect(genreFromKey(keyFromGenre(genre))).toBe(genre);
    }
  });

  it.each([null, '', 'NotAGenre', 'electronic', 7])(
    'does not accept %j as a genre',
    (key) => {
      expect(genreFromKey(key)).toBeUndefined();
    },
  );
});

describe('loading shapes', () => {
  it('shows eight placeholder cards or rows, announced as busy, and never real card markup', () => {
    const cards = renderToStaticMarkup(<CardSkeletons />);
    const rows = renderToStaticMarkup(<RowSkeletons />);
    expect(cards.match(/class="skeleton-card"/g)).toHaveLength(8);
    expect(cards).not.toContain('track-card');
    expect(rows.match(/class="skeleton-row"/g)).toHaveLength(8);
    expect(cards).toContain('aria-busy="true"');
    expect(rows).toContain('aria-busy="true"');
  });
});

describe('ListMessage', () => {
  it('announces a problem at once and shows the button', () => {
    const html = renderToStaticMarkup(
      <ListMessage
        isProblem
        message="The music service isn't responding. Try again."
        actionLabel="Try again"
        onAction={vi.fn()}
      />,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('Try again</button>');
    expect(html).toContain('music service isn&#x27;t responding');
  });

  it('shows a plain notice quietly, and no button', () => {
    const html = renderToStaticMarkup(
      <ListMessage
        isProblem={false}
        message="Nothing is trending here right now."
      />,
    );
    expect(html).toContain('role="status"');
    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain('<button');
  });

  it('needs both a label and an action to show a button', () => {
    expect(
      renderToStaticMarkup(
        <ListMessage isProblem message="x" actionLabel="Retry" />,
      ),
    ).not.toContain('<button');
    expect(
      renderToStaticMarkup(
        <ListMessage isProblem message="x" onAction={vi.fn()} />,
      ),
    ).not.toContain('<button');
  });

  it('never turns the message into markup', () => {
    const html = renderToStaticMarkup(
      <ListMessage isProblem={false} message={'No results for "<b>x</b>"'} />,
    );
    expect(html).not.toContain('<b>x</b>');
  });
});
