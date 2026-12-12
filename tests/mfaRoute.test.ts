import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST, GET } from '@/app/api/auth/mfa/route';
import { requireUser } from '@/lib/requireAuth';
import { createSupabaseRouteClient, hasSupabaseAuthCookie } from '@/lib/supabaseServerAuth';
import { resetRateLimits } from '@/lib/rateLimit';

vi.mock('@/lib/requireAuth', () => ({ requireUser: vi.fn() }));
vi.mock('@/lib/supabaseServerAuth', () => ({
  createSupabaseRouteClient: vi.fn(),
  hasSupabaseAuthCookie: vi.fn(() => true),
}));

const USER_ID = 'user-test-123';
const FACTOR_ID = 'factor-test-123';
const PROJECT_REF = 'staging-project-ref';
const COOKIE = `sb-${PROJECT_REF}-auth-token=base64-test`;

function createHarness(overrides: Record<string, unknown> = {}) {
  const applyCookies = vi.fn(<T extends Response>(response: T): T => {
    response.headers.append('set-cookie', 'sb-staging-project-ref-auth-token=refreshed; HttpOnly; Secure; SameSite=Lax');
    return response;
  });
  const auth = {
    getUser: vi.fn(async () => ({ data: { user: { id: USER_ID } }, error: null })),
    // The route now reads the token to judge session freshness (amr), so every
    // harness needs one. Fresh by default: these tests are about MFA actions,
    // not about the re-authentication gate, which has its own file.
    getSession: vi.fn(async () => ({
      data: {
        session: {
          access_token: [
            Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url'),
            Buffer.from(
              JSON.stringify({ sub: USER_ID, aal: 'aal2', amr: [{ method: 'password', timestamp: Math.floor(Date.now() / 1000) }] })
            ).toString('base64url'),
            'sig',
          ].join('.'),
        },
      },
      error: null,
    })),
    mfa: {
      listFactors: vi.fn(async () => ({ data: { all: [], totp: [{ id: FACTOR_ID, status: 'verified', friendly_name: 'test' }] }, error: null })),
      getAuthenticatorAssuranceLevel: vi.fn(async () => ({ data: { currentLevel: 'aal2', nextLevel: 'aal2' }, error: null })),
      challengeAndVerify: vi.fn(async () => ({ data: { access_token: 'aal2-token' }, error: null })),
      unenroll: vi.fn(async () => ({ data: { id: FACTOR_ID }, error: null })),
      recoveryCodes: {
        getStatus: vi.fn(async () => ({ data: { total: 10, remaining: 10 }, error: null })),
        generate: vi.fn(async () => ({ data: { codes: ['new-code-1234'], total: 1 }, error: null })),
        regenerate: vi.fn(async () => ({ data: { codes: ['rotated-code-5678'], total: 1 }, error: null })),
        verify: vi.fn(async () => ({ data: { access_token: 'aal2-recovery-token' }, error: null })),
        unenroll: vi.fn(async () => ({ data: { id: 'recovery-factor' }, error: null })),
      },
      ...((overrides.mfa as Record<string, unknown> | undefined) ?? {}),
    },
  };
  const supabase = { auth };
  vi.mocked(requireUser).mockResolvedValue({ ok: true, user: { id: USER_ID }, applyCookies } as never);
  vi.mocked(hasSupabaseAuthCookie).mockReturnValue(true);
  vi.mocked(createSupabaseRouteClient).mockReturnValue({ supabase, applyCookies, pendingCookies: [] } as never);
  return { auth, applyCookies };
}

function request(action: string, fields: Record<string, unknown> = {}) {
  return new NextRequest('https://celasay.example/api/auth/mfa', {
    method: 'POST',
    headers: {
      cookie: COOKIE,
      'content-type': 'application/json',
      'x-forwarded-for': '192.0.2.41',
      // The route now enforces same-origin on mutations, like every other
      // mutating route in this app. A browser sends this header on its own.
      origin: 'https://celasay.example',
    },
    body: JSON.stringify({ action, ...fields }),
  });
}

beforeEach(() => {
  resetRateLimits();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', `https://${PROJECT_REF}.supabase.co`);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  resetRateLimits();
});

describe('/api/auth/mfa recovery and disable contract', () => {
  it('keeps TOTP enrolled when recovery-code removal fails', async () => {
    const { auth } = createHarness();
    auth.mfa.recoveryCodes.unenroll.mockResolvedValue({ data: null, error: { code: 'server_error', status: 500 } } as never);

    const response = (await POST(request('disable', { factorId: FACTOR_ID, code: '123456' })))!;
    const result = await response.json();

    expect(response.status).toBe(502);
    expect(result).toMatchObject({ ok: false, error: 'recovery-codes-remove-failed', disabled: false, totpRemoved: false, recoveryCodesRemoved: false });
    expect(auth.mfa.recoveryCodes.unenroll).toHaveBeenCalledOnce();
    expect(auth.mfa.unenroll).not.toHaveBeenCalled();
  });

  it('reports an exact partial state if TOTP removal fails after recovery-code invalidation', async () => {
    const { auth } = createHarness();
    auth.mfa.unenroll.mockResolvedValue({ data: null, error: { code: 'factor_remove_failed', status: 500 } } as never);

    const response = (await POST(request('disable', { factorId: FACTOR_ID, code: '123456' })))!;
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ok: true,
      disabled: false,
      totpRemoved: false,
      recoveryCodesRemoved: true,
      recoveryCodesSupported: true,
      partial: true,
    });
    expect(auth.mfa.recoveryCodes.unenroll).toHaveBeenCalledOnce();
    expect(auth.mfa.unenroll).toHaveBeenCalledAfter(auth.mfa.recoveryCodes.unenroll);
  });

  it('does not block TOTP disable when the recovery-code SDK capability is missing', async () => {
    const { auth } = createHarness();
    auth.mfa.recoveryCodes.unenroll.mockRejectedValue(new TypeError('recoveryCodes.unenroll is not a function'));

    const response = (await POST(request('disable', { factorId: FACTOR_ID, code: '123456' })))!;
    expect(await response.json()).toMatchObject({
      disabled: true,
      totpRemoved: true,
      recoveryCodesRemoved: false,
      recoveryCodesSupported: false,
    });
    expect(auth.mfa.unenroll).toHaveBeenCalledOnce();
  });

  it('reports recovery codes as unsupported without making TOTP status unavailable', async () => {
    const { auth, applyCookies } = createHarness();
    auth.mfa.recoveryCodes.getStatus.mockResolvedValue({ data: null, error: { code: 'mfa_recovery_codes_enroll_not_enabled', status: 400 } } as never);

    const response = (await GET(new NextRequest('https://celasay.example/api/auth/mfa', {
      headers: { cookie: COOKIE, 'x-forwarded-for': '192.0.2.42' },
    })))!;
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, enabled: true, recoveryCodesAvailable: false, recoveryCodesCapability: 'unsupported', recoveryCodesRemaining: null });
    expect(applyCookies).toHaveBeenCalledOnce();
  });

  it('keeps TOTP status available when recovery capability probing has a transient error', async () => {
    const { auth } = createHarness();
    auth.mfa.recoveryCodes.getStatus.mockRejectedValue(new Error('temporary network failure'));
    const response = (await GET(new NextRequest('https://celiasay.example/api/auth/mfa', {
      headers: { cookie: COOKIE, 'x-forwarded-for': '192.0.2.44' },
    })))!;

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, enabled: true, recoveryCodesAvailable: false, recoveryCodesCapability: 'unavailable' });
  });

  it('treats an absent recovery factor as supported with no codes enrolled', async () => {
    const { auth } = createHarness();
    auth.mfa.recoveryCodes.getStatus.mockResolvedValue({ data: null, error: { code: 'mfa_factor_not_found', status: 404 } } as never);
    const response = (await GET(new NextRequest('https://celasay.example/api/auth/mfa', {
      headers: { cookie: COOKIE, 'x-forwarded-for': '192.0.2.43' },
    })))!;

    expect(await response.json()).toMatchObject({ ok: true, enabled: true, recoveryCodesAvailable: true, recoveryCodesCapability: 'supported', recoveryCodesRemaining: null });
  });

  it('routes recovery verification through Supabase and forwards refreshed HttpOnly session cookies', async () => {
    const { auth, applyCookies } = createHarness();
    const response = (await POST(request('recovery-verify', { code: 'ABCD-EFGH-IJKL' })))!;

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, verified: true, aal: 'aal2' });
    expect(auth.mfa.recoveryCodes.verify).toHaveBeenCalledWith({ code: 'ABCD-EFGH-IJKL' });
    expect(applyCookies).toHaveBeenCalledOnce();
    expect(response.headers.get('set-cookie')).toContain('HttpOnly');
  });

  it('returns the provider rejection when a recovery code has already been consumed', async () => {
    const { auth } = createHarness();
    auth.mfa.recoveryCodes.verify
      .mockResolvedValueOnce({ data: { access_token: 'first-use' }, error: null } as never)
      .mockResolvedValueOnce({ data: null, error: { code: 'mfa_verification_failed', status: 401 } } as never);

    // This is a synthetic request value for the mock only, never an issued or live recovery code.
    const first = (await POST(request('recovery-verify', { code: 'synthetic-test-input' })))!;
    const second = (await POST(request('recovery-verify', { code: 'synthetic-test-input' })))!;

    expect(first.status).toBe(200);
    expect(second.status).toBe(401);
    expect(await second.json()).toMatchObject({ ok: false, error: 'invalid-recovery-code' });
    expect(auth.mfa.recoveryCodes.verify).toHaveBeenCalledTimes(2);
  });

  it('routes TOTP challenge success through Supabase and forwards refreshed session cookies', async () => {
    const { auth, applyCookies } = createHarness();
    const response = (await POST(request('verify', { factorId: FACTOR_ID, code: '123456' })))!;

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, verified: true, aal: 'aal2' });
    expect(auth.mfa.challengeAndVerify).toHaveBeenCalledWith({ factorId: FACTOR_ID, code: '123456' });
    expect(applyCookies).toHaveBeenCalledOnce();
    expect(response.headers.get('set-cookie')).toContain('HttpOnly');
  });

  it('delegates code rotation to Supabase and returns only the replacement set', async () => {
    const { auth } = createHarness();
    const response = (await POST(request('recovery-regenerate')))!;

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, codes: ['rotated-code-5678'] });
    expect(auth.mfa.recoveryCodes.regenerate).toHaveBeenCalledOnce();
    expect(auth.mfa.recoveryCodes.generate).not.toHaveBeenCalled();
  });

  it('classifies an unsupported recovery API response without fabricating codes', async () => {
    const { auth } = createHarness();
    auth.mfa.recoveryCodes.generate.mockResolvedValue({ data: null, error: { code: 'mfa_recovery_codes_enroll_not_enabled', status: 400 } } as never);
    const response = (await POST(request('recovery-generate')))!;

    expect(response.status).toBe(501);
    expect(await response.json()).toMatchObject({ ok: false, error: 'recovery-codes-unsupported' });
    expect(auth.mfa.recoveryCodes.generate).toHaveBeenCalledOnce();
  });
});
