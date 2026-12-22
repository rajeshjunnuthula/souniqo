import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { SubmitState } from './formState';
import { RegisterFormView } from './registerForm';

function render(state: SubmitState): string {
  return renderToStaticMarkup(
    <RegisterFormView state={state} onSubmit={vi.fn()} />,
  );
}

describe('RegisterFormView', () => {
  describe('idle', () => {
    const html = render({ status: 'idle' });

    it('asks for name, email and password', () => {
      for (const label of ['Name', 'Email', 'Password']) {
        expect(html).toContain(label);
      }
    });

    it('tells browsers which field is which, so they suggest a strong new password', () => {
      expect(html).toMatch(/autocomplete="name"/i);
      expect(html).toMatch(/autocomplete="email"/i);
      expect(html).toMatch(/autocomplete="new-password"/i);
      expect(html).not.toMatch(/autocomplete="current-password"/i);
    });

    it('requires every field and enforces the password length from the shared contract', () => {
      expect(html.match(/<input[^>]*\brequired=""/g)).toHaveLength(3);
      expect(html).toMatch(/minlength="10"/i);
      expect(html).toContain('At least 10 characters.');
    });
  });

  it('locks the button while the account is being created', () => {
    const html = render({ status: 'pending' });
    expect(html).toContain('Creating your account…');
    expect(html).toMatch(/<button[^>]*aria-disabled="true"/);
  });

  it('shows "email already taken" next to the email field, not as a banner', () => {
    const html = render({
      status: 'failed',
      failure: {
        alert: undefined,
        fieldErrors: { email: 'An account with this email already exists.' },
      },
    });
    expect(html).toContain('An account with this email already exists.');
    expect(html).not.toContain('role="alert"');
  });

  it('shows a banner for failures that are not about one field', () => {
    const html = render({
      status: 'failed',
      failure: {
        alert: 'Too many attempts. Try again in 60 seconds.',
        fieldErrors: {},
      },
    });
    expect(html).toMatch(/role="alert"/);
    expect(html).toContain('Too many attempts. Try again in 60 seconds.');
  });
});
