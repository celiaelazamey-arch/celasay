// @vitest-environment jsdom
/**
 * Behavioural gate tests for AuthModal — the real component, rendered.
 *
 * The Python fingerprint (tools/verify_real.py → gate_contract) reads source
 * text, so it can be broken by a refactor that changes nothing, and it can
 * pass while behaviour is wrong. These tests close that gap: they render the
 * component and assert what a visitor can actually do.
 *
 * Reshape AuthModal however you like. If any of these turn red, the gate
 * genuinely stopped protecting the app.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import AuthModal from '@/components/AuthModal';

// The auth helpers are the boundary; everything inside the component is real.
const signInWithEmailCookie = vi.fn();
const signUpWithEmailCookie = vi.fn();
const fetchAuthAvailability = vi.fn();

vi.mock('@/lib/supabaseBrowserAuth', () => ({
  OAUTH_PROVIDERS: [],
  fetchAuthAvailability: (...args: unknown[]) => fetchAuthAvailability(...args),
  getOAuthCookieUrl: () => '',
  getPublicSupabaseConfig: () => ({ configured: true }),
  signInWithEmailCookie: (...args: unknown[]) => signInWithEmailCookie(...args),
  signUpWithEmailCookie: (...args: unknown[]) => signUpWithEmailCookie(...args),
  signOutCookieSession: vi.fn(),
}));

vi.mock('next/image', () => ({
  default: (props: Record<string, unknown>) => React.createElement('img', props),
}));

const noop = () => {};

beforeEach(() => {
  signInWithEmailCookie.mockReset().mockResolvedValue({ ok: true });
  signUpWithEmailCookie.mockReset().mockResolvedValue({ ok: true });
  fetchAuthAvailability.mockReset().mockResolvedValue({ providers: [], signupEnabled: true });
});

afterEach(cleanup);

const renderGate = (user: Parameters<typeof AuthModal>[0]['user'] = null) =>
  render(
    <AuthModal
      open
      lang="ar"
      user={user}
      variant="page"
      onClose={noop}
      onAuthChange={noop}
    />
  );

describe('sign-in gate: behaviour, not source text', () => {
  it('renders a sign-in surface, not the app, when there is no session', () => {
    renderGate(null);
    // A visitor sees an identification step.
    expect(screen.getAllByRole('button', { name: /تسجيل الدخول|Sign In|دخول/ }).length)
      .toBeGreaterThan(0);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('offers an email field and a password field to identify with', () => {
    renderGate(null);
    const inputs = document.querySelectorAll('input');
    const types = new Set(Array.from(inputs).map((i) => i.getAttribute('type')));
    expect(types.has('email') || types.has('text')).toBe(true);
    expect(types.has('password')).toBe(true);
  });

  it('submits through the auth layer when credentials are entered', async () => {
    renderGate(null);
    const email = document.querySelector('input[type="email"]') as HTMLInputElement;
    const password = document.querySelector('input[type="password"]') as HTMLInputElement;
    expect(email).toBeTruthy();
    expect(password).toBeTruthy();

    // Drive the real handlers with real events.
    email.value = 'person@example.com';
    email.dispatchEvent(new Event('input', { bubbles: true }));
    password.value = 'a-long-enough-password';
    password.dispatchEvent(new Event('input', { bubbles: true }));

    const form = document.querySelector('form');
    expect(form).toBeTruthy();
    form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    await waitFor(() => {
      expect(signInWithEmailCookie).toHaveBeenCalled();
    });
  });

  it('marks the identifying fields as required so the browser blocks empty submits', () => {
    renderGate(null);
    const email = document.querySelector('input[type="email"]') as HTMLInputElement;
    const password = document.querySelector('input[type="password"]') as HTMLInputElement;
    // HTML validation is the gate in front of handleSubmit; jsdom does not
    // enforce it, so this pins the declared contract rather than faking it.
    expect(email.hasAttribute('required')).toBe(true);
    expect(password.hasAttribute('required')).toBe(true);
    expect(email.type).toBe('email');
  });

  it('renders nothing at all when closed', () => {
    const { container } = render(
      <AuthModal open={false} lang="ar" user={null} onClose={noop} onAuthChange={noop} />
    );
    expect(container.innerHTML).toBe('');
  });

  it('shows the MFA challenge, not the email form, for an AAL1 session with an enrolled factor', () => {
    render(
      <AuthModal
        open
        lang="ar"
        user={null}
        variant="page"
        mfaRequiredFactorId="factor-123"
        mfaPendingUser={{ id: 'user-1', email: 'person@example.com' }}
        onClose={noop}
        onAuthChange={noop}
      />
    );
    expect(document.getElementById('mfa-challenge-code')).toBeTruthy();
    expect(document.querySelector('input[type="email"]')).toBeNull();
  });

  it('switches to the MFA challenge when the requirement arrives after mount', async () => {
    const { rerender } = renderGate(null);
    expect(document.querySelector('input[type="email"]')).toBeTruthy();

    rerender(
      <AuthModal
        open
        lang="ar"
        user={null}
        variant="page"
        mfaRequiredFactorId="factor-123"
        mfaPendingUser={{ id: 'user-1', email: 'person@example.com' }}
        onClose={noop}
        onAuthChange={noop}
      />
    );
    await waitFor(() => {
      expect(document.getElementById('mfa-challenge-code')).toBeTruthy();
    });
    expect(document.querySelector('input[type="email"]')).toBeNull();
  });
});
