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

// ── The flows the disable tests never touch: enrollment end-to-end,
// regeneration, clipboard, and the plain full-success disable. ──────────────

type MfaStatusFixture = {
  ok: boolean;
  enabled: boolean;
  factors: { id: string; status: string; friendlyName: string | null }[];
  currentLevel: string | null;
  nextLevel: string | null;
  recoveryCodesAvailable: boolean;
  recoveryCodesCapability?: string;
  recoveryCodesRemaining: number | null;
};

const disabledStatus: MfaStatusFixture = {
  ok: true,
  enabled: false,
  factors: [],
  currentLevel: 'aal1',
  nextLevel: 'aal2',
  recoveryCodesAvailable: false,
  recoveryCodesRemaining: null,
};

type Action = { action?: string; factorId?: string; code?: string };

function mockMfa(options: {
  status?: unknown;
  post?: (body: Action, call: number) => { status?: number; body: unknown };
}) {
  const calls: Action[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Action;
      calls.push(body);
      const result = options.post?.(body, calls.length - 1) ?? { body: { ok: true } };
      return jsonResponse(result.body, result.status ?? 200);
    }
    return jsonResponse(options.status ?? disabledStatus);
  }));
  return calls;
}

describe('MfaSecuritySection enrollment end-to-end', () => {
  it('enrolls, verifies, issues recovery codes, and lets them be copied once', async () => {
    let statusAfter = disabledStatus;
    const calls = mockMfa({
      get status() { return statusAfter; },
      post: (body) => {
        if (body.action === 'enroll') {
          return { body: { ok: true, factorId: 'factor-new', qrCode: 'data:image/svg+xml,QR', secret: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://totp/x' } };
        }
        if (body.action === 'verify') return { body: { ok: true } };
        if (body.action === 'recovery-generate') return { body: { ok: true, codes: ['aaaa-1111', 'bbbb-2222'] } };
        return { body: { ok: true } };
      },
    });
    render(<MfaSecuritySection lang="en" />);

    const setup = await screen.findByRole('button', { name: /Set up authenticator app/i });
    fireEvent.click(setup);
    expect(await screen.findByText('JBSWY3DPEHPK3PXP')).toBeTruthy();
    expect(screen.getByAltText('Authenticator setup QR code')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('TOTP verification code'), { target: { value: '123456' } });
    // The refresh after verifying must already report the enabled account.
    statusAfter = { ...disabledStatus, enabled: true, factors: [{ id: 'factor-new', status: 'verified', friendlyName: null }], currentLevel: 'aal2', recoveryCodesAvailable: true, recoveryCodesRemaining: 2 } as typeof disabledStatus;
    fireEvent.click(screen.getByRole('button', { name: /Verify & enable/i }));

    const notice = await screen.findByRole('status');
    expect(notice.textContent).toContain('Two-factor authentication is enabled. Save the recovery codes; they will not be shown again.');
    expect(screen.getByText('aaaa-1111')).toBeTruthy();
    expect(screen.getByText('bbbb-2222')).toBeTruthy();
    expect(calls.map((c) => c.action)).toEqual(['enroll', 'verify', 'recovery-generate']);

    // copy: success path flips the label, "I saved them" clears the list
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    fireEvent.click(screen.getByRole('button', { name: /Copy codes/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('aaaa-1111\nbbbb-2222'));
    expect(screen.getByRole('button', { name: /Copied/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /I saved them/i }));
    expect(screen.queryByText('aaaa-1111')).toBeNull();

    // the refresh after enrollment reported the enabled state
    await waitFor(() => expect(screen.getByText(/Enabled · session aal2/i)).toBeTruthy());
  });

  it('cancels a half-finished enrollment back to the setup button', async () => {
    mockMfa({
      post: (body) => (body.action === 'enroll'
        ? { body: { ok: true, factorId: 'f-1', qrCode: 'data:image/svg+xml,QR', secret: 'SECRETSECRET', uri: 'otpauth://totp/y' } }
        : { body: { ok: true } }),
    });
    render(<MfaSecuritySection lang="en" />);
    fireEvent.click(await screen.findByRole('button', { name: /Set up authenticator app/i }));
    await screen.findByText('SECRETSECRET');
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Set up authenticator app/i })).toBeTruthy());
  });

  it('reports an invalid enrollment code without leaving the panel', async () => {
    mockMfa({
      post: (body) => (body.action === 'enroll'
        ? { body: { ok: true, factorId: 'f-1', qrCode: 'data:image/svg+xml,QR', secret: 'SECRETSECRET', uri: 'otpauth://totp/z' } }
        : body.action === 'verify'
          ? { status: 403, body: { ok: false, error: 'bad-code' } }
          : { body: { ok: true } }),
    });
    render(<MfaSecuritySection lang="en" />);
    fireEvent.click(await screen.findByRole('button', { name: /Set up authenticator app/i }));
    await screen.findByText('SECRETSECRET');
    fireEvent.change(screen.getByLabelText('TOTP verification code'), { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify & enable/i }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The code is invalid or expired.');
    // still in the panel, not silently back at setup
    expect(screen.getByText('SECRETSECRET')).toBeTruthy();
  });

  it('warns when the Supabase server cannot issue recovery codes after verifying', async () => {
    mockMfa({
      post: (body) => (body.action === 'enroll'
        ? { body: { ok: true, factorId: 'f-1', qrCode: 'data:image/svg+xml,QR', secret: 'SECRETSECRET', uri: 'otpauth://totp/w' } }
        : body.action === 'recovery-generate'
          ? { status: 501, body: { ok: false, error: 'recovery-codes-unsupported' } }
          : { body: { ok: true } }),
    });
    render(<MfaSecuritySection lang="en" />);
    fireEvent.click(await screen.findByRole('button', { name: /Set up authenticator app/i }));
    await screen.findByText('SECRETSECRET');
    fireEvent.change(screen.getByLabelText('TOTP verification code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify & enable/i }));
    const notice = await screen.findByRole('status');
    expect(notice.textContent).toContain('TOTP is enabled, but this Supabase Auth server does not support recovery codes.');
  });
});

describe('MfaSecuritySection recovery codes and full disable', () => {
  it('regenerates codes and marks the previous ones invalid', async () => {
    const calls = mockMfa({
      status: { ...disabledStatus, enabled: true, factors: [{ id: 'factor-1', status: 'verified', friendlyName: null }], currentLevel: 'aal2', recoveryCodesAvailable: true, recoveryCodesRemaining: 4 },
      post: (body) => (body.action === 'recovery-regenerate'
        ? { body: { ok: true, codes: ['zzzz-9999'] } }
        : { body: { ok: true } }),
    });
    render(<MfaSecuritySection lang="en" />);
    fireEvent.click(await screen.findByRole('button', { name: /Regenerate recovery codes/i }));
    const notice = await screen.findByRole('status');
    expect(notice.textContent).toContain('New codes issued. Previous recovery codes are no longer valid.');
    expect(screen.getByText('zzzz-9999')).toBeTruthy();
    expect(calls.some((c) => c.action === 'recovery-regenerate')).toBe(true);
  });

  it('uses recovery-generate instead when the account has no codes left to replace', async () => {
    const calls = mockMfa({
      status: { ...disabledStatus, enabled: true, factors: [{ id: 'factor-1', status: 'verified', friendlyName: null }], currentLevel: 'aal2', recoveryCodesAvailable: true, recoveryCodesRemaining: null },
      post: (body) => (body.action === 'recovery-generate'
        ? { body: { ok: true, codes: ['first-0001'] } }
        : { body: { ok: true } }),
    });
    render(<MfaSecuritySection lang="en" />);
    fireEvent.click(await screen.findByRole('button', { name: /Regenerate recovery codes/i }));
    await screen.findByText('first-0001');
    expect(calls.map((c) => c.action)).toContain('recovery-generate');
  });

  it('explains an unsupported regeneration instead of reporting a fault', async () => {
    mockMfa({
      status: { ...disabledStatus, enabled: true, factors: [{ id: 'factor-1', status: 'verified', friendlyName: null }], currentLevel: 'aal2', recoveryCodesAvailable: true, recoveryCodesRemaining: 4 },
      post: (body) => (body.action === 'recovery-regenerate'
        ? { status: 501, body: { ok: false, error: 'recovery-codes-unsupported' } }
        : { body: { ok: true } }),
    });
    render(<MfaSecuritySection lang="en" />);
    fireEvent.click(await screen.findByRole('button', { name: /Regenerate recovery codes/i }));
    const notice = await screen.findByRole('status');
    expect(notice.textContent).toContain('This Supabase Auth server does not support recovery codes; TOTP remains available.');
  });

  it('confirms a clean full disable of TOTP and recovery codes', async () => {
    mockMfa({
      status: { ...disabledStatus, enabled: true, factors: [{ id: 'factor-1', status: 'verified', friendlyName: null }], currentLevel: 'aal2', recoveryCodesAvailable: true, recoveryCodesRemaining: 4 },
      post: (body) => (body.action === 'disable'
        ? { body: { ok: true, disabled: true, totpRemoved: true, recoveryCodesRemoved: true } }
        : { body: { ok: true } }),
    });
    render(<MfaSecuritySection lang="en" />);
    fireEvent.change(await screen.findByLabelText('TOTP code to disable MFA'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Disable MFA' }));
    const notice = await screen.findByRole('status');
    expect(notice.textContent).toContain('TOTP and recovery codes are disabled.');
  });

  it('reports an unconfirmed disable state instead of guessing', async () => {
    mockMfa({
      status: { ...disabledStatus, enabled: true, factors: [{ id: 'factor-1', status: 'verified', friendlyName: null }], currentLevel: 'aal2', recoveryCodesAvailable: true, recoveryCodesRemaining: 4 },
      post: (body) => (body.action === 'disable'
        ? { body: { ok: true, disabled: true, totpRemoved: false, recoveryCodesRemoved: false, recoveryCodesSupported: true } }
        : { body: { ok: true } }),
    });
    render(<MfaSecuritySection lang="en" />);
    fireEvent.change(await screen.findByLabelText('TOTP code to disable MFA'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Disable MFA' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Could not confirm the MFA removal state. Refresh status before retrying.');
  });

  it('shows the amber note when recovery-code support cannot be checked', async () => {
    mockMfa({
      status: { ...disabledStatus, enabled: true, factors: [{ id: 'factor-1', status: 'verified', friendlyName: null }], currentLevel: 'aal2', recoveryCodesAvailable: false, recoveryCodesCapability: 'unknown', recoveryCodesRemaining: null },
    });
    render(<MfaSecuritySection lang="en" />);
    const note = await screen.findByRole('note');
    expect(note.textContent).toContain('Recovery-code capability could not be checked right now; TOTP remains available.');
    // and the unsupported wording for the other capability value
    cleanup();
    mockMfa({
      status: { ...disabledStatus, enabled: true, factors: [{ id: 'factor-1', status: 'verified', friendlyName: null }], currentLevel: 'aal2', recoveryCodesAvailable: false, recoveryCodesCapability: 'unsupported', recoveryCodesRemaining: null },
    });
    render(<MfaSecuritySection lang="en" />);
    const note2 = await screen.findByRole('note');
    expect(note2.textContent).toContain('Recovery codes are unsupported by this Supabase Auth server; TOTP remains available.');
  });

  it('falls back to a retry button when the status call fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ok: false }, 503)));
    render(<MfaSecuritySection lang="en" />);
    const retry = await screen.findByRole('button', { name: /Retry/i });
    expect(retry).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Could not load multi-factor status.');
    // a retry that succeeds restores the panel
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(disabledStatus)));
    fireEvent.click(retry);
    await waitFor(() => expect(screen.getByRole('button', { name: /Set up authenticator app/i })).toBeTruthy());
  });
});
