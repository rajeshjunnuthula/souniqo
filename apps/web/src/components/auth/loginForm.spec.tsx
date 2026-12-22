import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { SubmitState } from './formState';
import { LoginFormView } from './loginForm';

function render(state: SubmitState): string {
  return renderToStaticMarkup(
    <LoginFormView state={state} onSubmit={vi.fn()} />,
  );
}

// Static render: checks what browsers and password managers depend on, state by state.
// Real interaction (typing, submitting, redirects) is verified in a real browser.
describe('LoginFormView', () => {
  describe('idle', () => {
    const html = render({ status: 'idle' });

    it('labels both fields', () => {
      expect(html).toContain('Email');
      expect(html).toContain('Password');
    });

    it('lets password managers and browsers autofill', () => {
      // Browsers treat attribute names as case-insensitive; React Aria renders `autoComplete`.
      expect(html).toMatch(/autocomplete="email"/i);
      expect(html).toMatch(/autocomplete="current-password"/i);
    });

    it('marks both fields as required', () => {
      expect(html.match(/<input[^>]*\brequired=""/g)).toHaveLength(2);
    });

    it('hides the password until the user asks to show it', () => {
      expect(html).toContain('type="password"');
      expect(html).toContain('aria-label="Show password"');
    });

    it('has a submit button and no alert', () => {
      expect(html).toMatch(/<button[^>]*type="submit"[^>]*>[\s\S]*Log in/);
      expect(html).not.toContain('role="alert"');
    });
  });

  it('locks the button and says what is happening while pending', () => {
    const html = render({ status: 'pending' });
    expect(html).toContain('Logging in…');
    expect(html).toMatch(/<button[^>]*aria-disabled="true"/);
  });

  it('announces a failure to screen readers', () => {
    const html = render({
      status: 'failed',
      failure: { alert: 'Email or password is incorrect.', fieldErrors: {} },
    });
    expect(html).toMatch(/role="alert"/);
    expect(html).toContain('Email or password is incorrect.');
  });

  it('shows a server-side field error next to its field', () => {
    const html = render({
      status: 'failed',
      failure: {
        alert: undefined,
        fieldErrors: { email: 'Enter a valid email address.' },
      },
    });
    expect(html).toContain('Enter a valid email address.');
    expect(html).not.toContain('role="alert"');
  });
});
