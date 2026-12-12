// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import MfaSecuritySection from '@/components/MfaSecuritySection';

const enabledStatus = {
  ok: true,
  enabled: true,
  factors: [{ id: 'factor-test-123', status: 'verified', friendlyName: 'test' }],
  currentLevel: 'aal2',
  nextLevel: 'aal2',
  recoveryCodesAvailable: true,
  recoveryCodesRemaining: 4,
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function mockStatusAndDisable(disableBody: unknown, disableStatus = 200) {
  const calls: { url: string; body?: Record<string, unknown> }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    calls.push({ url, body });
    if (init?.method === 'POST') return jsonResponse(disableBody, disableStatus);
    return jsonResponse(enabledStatus);
  }));
  return calls;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('MfaSecuritySection disable feedback', () => {
  it('warns that recovery codes were removed while TOTP remains enabled', async () => {
    mockStatusAndDisable({
      ok: true,
      disabled: false,
      totpRemoved: false,
      recoveryCodesRemoved: true,
      recoveryCodesSupported: true,
      partial: true,
    });
    render(<MfaSecuritySection lang="en" />);

    fireEvent.change(await screen.findByLabelText('TOTP code to disable MFA'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Disable MFA' }));

    expect((await screen.findByRole('status')).textContent).toContain('Recovery codes were removed, but TOTP is still enabled. Retry to remove the factor.');
  });

  it('says the factor remains active when recovery-code removal fails', async () => {
    mockStatusAndDisable({
      ok: false,
      error: 'recovery-codes-remove-failed',
      disabled: false,
      totpRemoved: false,
      recoveryCodesRemoved: false,
    }, 502);
    render(<MfaSecuritySection lang="en" />);

    fireEvent.change(await screen.findByLabelText('TOTP code to disable MFA'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Disable MFA' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Recovery codes could not be removed; TOTP remains enabled and no factor was removed.');
  });

  it('does not claim recovery-code removal when the Supabase Auth feature is unsupported', async () => {
    mockStatusAndDisable({
      ok: true,
      disabled: true,
      totpRemoved: true,
      recoveryCodesRemoved: false,
      recoveryCodesSupported: false,
    });
    render(<MfaSecuritySection lang="en" />);

    fireEvent.change(await screen.findByLabelText('TOTP code to disable MFA'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Disable MFA' }));

    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('TOTP is disabled. Recovery codes are unsupported by this Supabase Auth server, so their removal could not be confirmed.'));
  });
});

describe('the re-auth refusal is explained, not reported as a project fault', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('tells the user to sign in again instead of blaming the Supabase project', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return jsonResponse({ ok: false, error: 'reauth-required', windowMinutes: 15 }, 403);
      }
      return jsonResponse({ ok: true, enabled: false, factors: [], currentLevel: 'aal1', nextLevel: 'aal2', recoveryCodesAvailable: false, recoveryCodesRemaining: null });
    }));
    render(<MfaSecuritySection lang="en" />);
    await waitFor(() => expect(screen.getByText(/Set up/i)).toBeTruthy());
    fireEvent.click(screen.getByText(/Set up/i));
    await waitFor(() => {
      const text = document.body.textContent || '';
      expect(text).toContain('sign in again');
      expect(text).not.toContain('Check MFA settings in the Supabase project');
    });
  });
});
