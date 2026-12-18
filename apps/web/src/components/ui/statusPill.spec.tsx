import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StatusPill } from './statusPill';

describe('StatusPill', () => {
  it('renders its label as an accessible status', () => {
    const html = renderToStaticMarkup(
      <StatusPill tone="success">API connected</StatusPill>,
    );
    expect(html).toContain('role="status"');
    expect(html).toContain('API connected');
  });

  it('hides the decorative dot from screen readers', () => {
    const html = renderToStaticMarkup(
      <StatusPill tone="danger">API not reachable</StatusPill>,
    );
    expect(html).toContain('aria-hidden="true"');
  });
});
