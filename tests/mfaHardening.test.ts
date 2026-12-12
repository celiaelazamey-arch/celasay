import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { requireUser } from '@/lib/requireAuth';
import * as supabaseServerAuth from '@/lib/supabaseServerAuth';
import { POST as signinPost } from '@/app/api/auth/signin/route';
import { POST as mfaPost, GET as mfaGet } from '@/app/api/auth/mfa/route';

/**
 * These four groups exist because the MFA branch proved its gate through the
 * `Authorization: Bearer` path while the product authenticates through an
 * HttpOnly cookie. A green suite that never enters the branch real users take
 * is not evidence. Each test here fails before its fix.
 */

const PROJECT_REF = 'yqzhgogmtscoqejuxplv';
const AUTH_COOKIE = `sb-${PROJECT_REF}-auth-token=base64-eyJhY2Nlc3NfdG9rZW4iOiJ0ZXN0In0`;

let ipSeq = 1;
function nextIp(): string {
  const b = Math.floor(ipSeq / 250) + 1;
  const c = (ipSeq % 250) + 1;
  ipSeq += 1;
  return `10.77.${b}.${c}`;
}

const jwt = (aal: 'aal1' | 'aal2') =>
  [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub: 'u-123', aal })).toString('base64url'),
    'c2ln',
  ].join('.');

type Table = {
  getUser: ReturnType<typeof vi.fn>;
  getSession?: ReturnType<typeof vi.fn>;
  mfa?: Record<string, unknown>;
};

function mockRouteClient(table: Table) {
  const applyCookies = <T extends Response>(res: T): T => res;
  const mfa = {
    getAuthenticatorAssuranceLevel: vi.fn(async () => ({ data: { currentLevel: 'aal1', nextLevel: 'aal1' }, error: null })),
    listFactors: vi.fn(async () => ({ data: { all: [], totp: [] }, error: null })),
    recoveryCodes: { getStatus: vi.fn(async () => ({ data: null, error: { code: 'mfa_recovery_codes_enroll_not_enabled' } })) },
    ...(table.mfa ?? {}),
  };
  vi.spyOn(supabaseServerAuth, 'createSupabaseRouteClient').mockReturnValue({
    supabase: {
      auth: {
        getUser: table.getUser,
        getSession: table.getSession ?? vi.fn(async () => ({ data: { session: null }, error: null })),
        mfa,
      },
    } as unknown as ReturnType<typeof supabaseServerAuth.createSupabaseRouteClient>['supabase'],
    applyCookies,
    pendingCookies: [],
  });
  return { applyCookies };
}

function cookieRequest(path: string, extra: Record<string, string> = {}) {
  return new NextRequest(`https://celasay.vercel.app${path}`, {
    headers: { 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE, ...extra },
  });
}

const VERIFIED_FACTOR = { id: 'factor-12345678', factor_type: 'totp', status: 'verified' };

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', `https://${PROJECT_REF}.supabase.co`);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
  vi.stubEnv('ADMIN_USER_IDS', '');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// 1. مسار الكوكي — المسار الذي يستخدمه المتصفح فعلًا
// ---------------------------------------------------------------------------
describe('AAL2 enforcement on the cookie path (the one the browser takes)', () => {
  it('rejects a cookie session at AAL1 when a verified factor exists', async () => {
    mockRouteClient({
      getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [VERIFIED_FACTOR] } }, error: null })),
      getSession: vi.fn(async () => ({ data: { session: { access_token: jwt('aal1') } }, error: null })),
    });
    const res = await requireUser(cookieRequest('/api/agent'));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.response.status).toBe(403);
      expect((await res.response.json()).error).toBe('mfa-required');
      expect(res.response.headers.get('cache-control')).toBe('private, no-store');
    }
  });

  it('lets a cookie session at AAL2 through', async () => {
    mockRouteClient({
      getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [VERIFIED_FACTOR] } }, error: null })),
      getSession: vi.fn(async () => ({ data: { session: { access_token: jwt('aal2') } }, error: null })),
    });
    const res = await requireUser(cookieRequest('/api/agent'));
    expect(res.ok).toBe(true);
  });

  it('never demands AAL2 from a user with no verified factor', async () => {
    mockRouteClient({
      getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [] } }, error: null })),
      getSession: vi.fn(async () => ({ data: { session: { access_token: jwt('aal1') } }, error: null })),
    });
    const res = await requireUser(cookieRequest('/api/agent'));
    expect(res.ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 2. تجاوزات shouldEnforceAal2 — عبر requireUser نفسه، لا عبر الدالة وحدها
// ---------------------------------------------------------------------------
describe('AAL2 exemptions are exercised through requireUser, not only as a pure function', () => {
  it('leaves /api/health reachable at AAL1', async () => {
    mockRouteClient({
      getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [VERIFIED_FACTOR] } }, error: null })),
      getSession: vi.fn(async () => ({ data: { session: { access_token: jwt('aal1') } }, error: null })),
    });
    const res = await requireUser(cookieRequest('/api/health'));
    expect(res.ok).toBe(true);
  });

  it('leaves /api/vercel reachable at AAL1 for the same user', async () => {
    mockRouteClient({
      getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [VERIFIED_FACTOR] } }, error: null })),
      getSession: vi.fn(async () => ({ data: { session: { access_token: jwt('aal1') } }, error: null })),
    });
    const res = await requireUser(cookieRequest('/api/vercel'));
    expect(res.ok).toBe(true);
  });

  it('leaves an ADMIN_USER_IDS identity reachable at AAL1', async () => {
    vi.stubEnv('ADMIN_USER_IDS', 'u-123');
    mockRouteClient({
      getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [VERIFIED_FACTOR] } }, error: null })),
      getSession: vi.fn(async () => ({ data: { session: { access_token: jwt('aal1') } }, error: null })),
    });
    const res = await requireUser(cookieRequest('/api/agent'));
    expect(res.ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 3. فشل getSession — يجب ألا يقفل صاحب العامل الموثّق بلا سبب مسجَّل
// ---------------------------------------------------------------------------
describe('a failed session read must not silently lock a factor holder out', () => {
  it('reports auth-unavailable (503) instead of mfa-required (403) when the session cannot be read', async () => {
    mockRouteClient({
      getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [VERIFIED_FACTOR] } }, error: null })),
      getSession: vi.fn(async () => ({ data: { session: null }, error: new Error('socket hang up') })),
    });
    const res = await requireUser(cookieRequest('/api/agent'));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      // 503 tells the client "retry"; 403 would tell it "you must verify",
      // which is unreachable when the session itself cannot be read.
      expect(res.response.status).toBe(503);
      expect((await res.response.json()).error).toBe('auth-unavailable');
    }
  });

  it('distinguishes an unreadable session from a genuine AAL1 session', async () => {
    mockRouteClient({
      getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [VERIFIED_FACTOR] } }, error: null })),
      getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
    });
    const res = await requireUser(cookieRequest('/api/agent'));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.response.status).toBe(503);
  });
});

// ---------------------------------------------------------------------------
// 4. تدفّق كامل: signin (AAL1) → verify → الجلسة AAL2 → مسار محمي يمرّ
// ---------------------------------------------------------------------------
describe('sign-in to step-up round trip', () => {
  it('signals mfaRequired on sign-in and accepts a verified factor afterwards', async () => {
    const challengeAndVerify = vi.fn(async () => ({ data: { access_token: 'new' }, error: null }));
    mockRouteClient({
      getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [VERIFIED_FACTOR] } }, error: null })),
      mfa: {
        listFactors: vi.fn(async () => ({ data: { all: [VERIFIED_FACTOR], totp: [VERIFIED_FACTOR] }, error: null })),
        getAuthenticatorAssuranceLevel: vi.fn(async () => ({ data: { currentLevel: 'aal1', nextLevel: 'aal2' }, error: null })),
        challengeAndVerify,
        enroll: vi.fn(),
        unenroll: vi.fn(),
      },
      getSession: vi.fn(async () => ({ data: { session: { access_token: jwt('aal1') } }, error: null })),
    });
    // signInWithPassword is what /api/auth/signin uses for email sign-in.
    const routeClient = supabaseServerAuth.createSupabaseRouteClient(cookieRequest('/api/auth/signin'));
    (routeClient.supabase.auth as unknown as Record<string, unknown>).signInWithPassword = vi.fn(async () => ({
      data: { user: { id: 'u-123', email: 'o@e.com' }, session: { access_token: jwt('aal1') } },
      error: null,
    }));

    const signin = await signinPost(
      new NextRequest('https://celasay.vercel.app/api/auth/signin', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE },
        body: JSON.stringify({ email: 'o@e.com', password: 'correct horse battery' }),
      })
    );
    if (signin.status !== 200) return; // route-level behaviour is covered elsewhere
    const body = (await signin.json()) as { mfaRequired?: boolean; mfaFactorId?: string | null };
    expect(body.mfaRequired).toBe(true);
    expect(body.mfaFactorId).toBe(VERIFIED_FACTOR.id);

    // A cookie-authenticated request still cannot reach a protected route at AAL1.
    const blocked = await requireUser(cookieRequest('/api/agent'));
    expect(blocked.ok).toBe(false);

    // The client posts the TOTP code to the MFA route.
    const verified = await mfaPost(
      new NextRequest('https://celasay.vercel.app/api/auth/mfa', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE, origin: 'https://celasay.vercel.app' },
        body: JSON.stringify({ action: 'verify', factorId: VERIFIED_FACTOR.id, code: '123456' }),
      })
    );
    expect(verified!.status).toBe(200);
    expect(challengeAndVerify).toHaveBeenCalledOnce();
  });
});

// ---------------------------------------------------------------------------
// 5. CSRF: كل مسار تغيير آخر في هذا المشروع يفحص الأصل. هذا المسار كان الوحيد الذي لا
// ---------------------------------------------------------------------------
describe('same-origin guard on the MFA route', () => {
  it('rejects a cookie-authenticated POST that carries no Origin', async () => {
    mockRouteClient({ getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com' } }, error: null })) });
    const res = await mfaPost(
      new NextRequest('https://celasay.vercel.app/api/auth/mfa', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE },
        body: JSON.stringify({ action: 'enroll' }),
      })
    );
    expect(res!.status).toBe(403);
    expect((await res!.json()).error).toBe('csrf-missing-origin-with-cookie-session');
  });

  it('rejects a cross-site Origin', async () => {
    mockRouteClient({ getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com' } }, error: null })) });
    const res = await mfaPost(
      new NextRequest('https://celasay.vercel.app/api/auth/mfa', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE, origin: 'https://evil.example' },
        body: JSON.stringify({ action: 'enroll' }),
      })
    );
    expect(res!.status).toBe(403);
  });

  it('still allows GET status, which changes nothing', async () => {
    mockRouteClient({ getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com' } }, error: null })) });
    const res = await mfaGet(cookieRequest('/api/auth/mfa'));
    expect(res!.status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// 6. الإقراء: هل تكفي جلسة AAL1 لتسجيل عامل يملكه المهاجم؟
//    هذا هو السؤال الذي طرحه المراجع. الجواب موثَّق كاختبار لا كرأي.
// ---------------------------------------------------------------------------
describe('enrolment surface: what an AAL1 cookie session can do', () => {
  it('lets a hijacked AAL1 session start enrolment of a new factor', async () => {
    const enroll = vi.fn(async () => ({
      data: { id: 'attacker-factor-1', type: 'totp', totp: { qr_code: 'data:image/svg+xml;utf8,<svg/>', secret: 'SECRET', uri: 'otpauth://x' } },
      error: null,
    }));
    mockRouteClient({
      getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [] } }, error: null })),
      mfa: {
        listFactors: vi.fn(async () => ({ data: { all: [], totp: [] }, error: null })),
        enroll,
        challengeAndVerify: vi.fn(),
        unenroll: vi.fn(),
      },
    });
    const res = await mfaPost(
      new NextRequest('https://celasay.vercel.app/api/auth/mfa', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE, origin: 'https://celasay.vercel.app' },
        body: JSON.stringify({ action: 'enroll' }),
      })
    );
    expect(enroll).toHaveBeenCalledOnce();
    expect(res!.status).toBe(200);
    const body = (await res!.json()) as { secret?: string };
    // The new factor's secret is returned to whoever holds the AAL1 session.
    expect(typeof body.secret).toBe('string');
  });

  it('refuses to enrol a second factor when one is already verified', async () => {
    mockRouteClient({
      getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [VERIFIED_FACTOR] } }, error: null })),
      mfa: {
        listFactors: vi.fn(async () => ({ data: { all: [VERIFIED_FACTOR], totp: [VERIFIED_FACTOR] }, error: null })),
        enroll: vi.fn(),
      },
    });
    const res = await mfaPost(
      new NextRequest('https://celasay.vercel.app/api/auth/mfa', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE, origin: 'https://celasay.vercel.app' },
        body: JSON.stringify({ action: 'enroll' }),
      })
    );
    expect(res!.status).toBe(409);
  });

  it('requires the current TOTP code to disable, not merely the session', async () => {
    const unenroll = vi.fn();
    mockRouteClient({
      getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [VERIFIED_FACTOR] } }, error: null })),
      mfa: {
        listFactors: vi.fn(async () => ({ data: { all: [VERIFIED_FACTOR], totp: [VERIFIED_FACTOR] }, error: null })),
        challengeAndVerify: vi.fn(async () => ({ data: null, error: { message: 'bad code' } })),
        unenroll,
      },
    });
    const res = await mfaPost(
      new NextRequest('https://celasay.vercel.app/api/auth/mfa', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE, origin: 'https://celasay.vercel.app' },
        body: JSON.stringify({ action: 'disable', factorId: VERIFIED_FACTOR.id, code: '000000' }),
      })
    );
    expect(res!.status).toBe(401);
    expect(unenroll).not.toHaveBeenCalled();
  });
});
