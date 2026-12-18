import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LoginForm } from './loginForm';

// Static render: checks the accessibility basics that browsers and password
// managers depend on. Interaction (validation, loading, error) is checked in a real browser.
describe('LoginForm (initial render)', () => {
  const html = renderToStaticMarkup(<LoginForm />);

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

  it('has a submit button', () => {
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*>[\s\S]*Log in/);
  });

  it('shows no error before anything is submitted', () => {
    expect(html).not.toContain('Email or password is incorrect.');
  });
});
