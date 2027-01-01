import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { SearchModePicker } from './searchModePicker';

describe('SearchModePicker', () => {
  it('offers both ways to search, with the current one chosen', () => {
    const html = renderToStaticMarkup(
      <SearchModePicker mode="mood" onChange={vi.fn()} />,
    );
    const choices = html.split('<label').slice(1);
    expect(choices).toHaveLength(2);
    expect(choices[0]).toContain('Songs and artists');
    expect(choices[0]).not.toContain('checked');
    expect(choices[1]).toContain('Describe a mood');
    expect(choices[1]).toContain('checked');
  });
});
