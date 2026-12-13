// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import MfaChallengeForm from '@/components/MfaChallengeForm';

// Deliberately no jest-dom: `fireEvent` plus a stubbed `fetch`, in the
// house style of tests/mfaSecuritySection.test.tsx.

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function submitButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: /verify and continue/i }) as HTMLButtonElement;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('MfaChallengeForm', () => {
  it('sends a 6-digit verify request and continues on success', async () => {
    const calls: { url: string; body?: Record<string, unknown> }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        body: init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined,
      });
      return jsonResponse({ ok: true });
    }));
    const onVerified = vi.fn();
    const onCancel = vi.fn();
    render(
      <MfaChallengeForm lang="en" factorId="factor-1" onVerified={onVerified} onCancel={onCancel} />
    );

    const input = screen.getByLabelText(/6-digit authenticator code/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '123456' } });
    expect(submitButton().disabled).toBe(false);
    fireEvent.click(submitButton());

    await waitFor(() => expect(onVerified).toHaveBeenCalledTimes(1));
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain('/api/auth/mfa');
    expect(calls[0].body).toMatchObject({ action: 'verify', factorId: 'factor-1', code: '123456' });
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('keeps the submit button disabled until the code is exactly six digits', () => {
    vi.stubGlobal('fetch', vi.fn());
    render(<MfaChallengeForm lang="en" factorId="factor-1" onVerified={vi.fn()} onCancel={vi.fn()} />);
    const input = screen.getByLabelText(/6-digit authenticator code/i) as HTMLInputElement;
    expect(submitButton().disabled).toBe(true);
    fireEvent.change(input, { target: { value: '12345' } });
    expect(submitButton().disabled).toBe(true);
    fireEvent.change(input, { target: { value: '123456' } });
    expect(submitButton().disabled).toBe(false);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });

  it('shows the server-side failure inline and never continues', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ok: false }, 403)));
    const onVerified = vi.fn();
    render(<MfaChallengeForm lang="en" factorId="factor-1" onVerified={onVerified} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/6-digit authenticator code/i), { target: { value: '000000' } });
    fireEvent.click(submitButton());

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/code verification failed/i);
    expect(onVerified).not.toHaveBeenCalled();
    // the button is usable again after the failure
    expect(submitButton().disabled).toBe(false);
  });

  it('reports a transport failure without calling the app callback', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down'); }));
    const onVerified = vi.fn();
    render(<MfaChallengeForm lang="en" factorId="factor-1" onVerified={onVerified} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/6-digit authenticator code/i), { target: { value: '999999' } });
    fireEvent.click(submitButton());

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/temporarily unavailable/i);
    expect(onVerified).not.toHaveBeenCalled();
  });

  it('switches to recovery mode with a longer code and a different action', async () => {
    const calls: { body?: Record<string, unknown> }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ body: init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined });
      return jsonResponse({ ok: true });
    }));
    const onVerified = vi.fn();
    render(<MfaChallengeForm lang="en" factorId="factor-9" onVerified={onVerified} onCancel={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /use a recovery code/i }));
    const recoveryInput = screen.getByLabelText(/unused recovery code/i) as HTMLInputElement;
    expect(recoveryInput).not.toBeNull();
    expect(submitButton().disabled).toBe(true);

    fireEvent.change(recoveryInput, { target: { value: 'abcd-1234' } });
    expect(submitButton().disabled).toBe(false);
    fireEvent.click(submitButton());
    await waitFor(() => expect(onVerified).toHaveBeenCalledTimes(1));
    expect(calls[0].body).toMatchObject({ action: 'recovery-verify', factorId: 'factor-9', code: 'abcd-1234' });

    // switching back clears the code and restores the authenticator label
    fireEvent.click(screen.getByRole('button', { name: /use authenticator app/i }));
    const codeInput = screen.getByLabelText(/6-digit authenticator code/i) as HTMLInputElement;
    expect(codeInput.value).toBe('');
  });

  it('renders the Arabic copy and signs out through cancel', () => {
    vi.stubGlobal('fetch', vi.fn());
    const onCancel = vi.fn();
    render(<MfaChallengeForm lang="ar" factorId="f" onVerified={vi.fn()} onCancel={onCancel} />);
    expect(screen.getByLabelText(/رمز المصادقة المكوّن من 6 أرقام/i)).not.toBeNull();
    const arabicSubmit = screen.getByRole('button', { name: /تحقق وتابع/i }) as HTMLButtonElement;
    expect(arabicSubmit.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /إلغاء وتسجيل الخروج/i }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('surfaces an unreadable error body as the generic failure message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not-json', { status: 500 })));
    const onVerified = vi.fn();
    render(<MfaChallengeForm lang="en" factorId="f" onVerified={onVerified} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/6-digit authenticator code/i), { target: { value: '111111' } });
    fireEvent.click(submitButton());
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/code verification failed/i);
    expect(onVerified).not.toHaveBeenCalled();
  });
});
