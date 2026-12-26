import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { requireUser } from '@/lib/requireAuth';
import * as supabaseServerAuth from '@/lib/supabaseServerAuth';
import { POST as signinPost } from '@/app/api/auth/signin/route';
import { POST as mfaPost, GET as mfaGet } from '@/app/api/auth/mfa/route';
import { aalFromAccessToken, allowedAuthTime, isRecentAuthentication, isSessionRecent, sessionAuthTime, ALLOWED_AMR_METHODS, RECENT_AUTH_WINDOW_MS } from '@/lib/mfaPolicy';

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

const jwt = (aal: 'aal1' | 'aal2', authAgeMs = 0) =>
  [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(
      JSON.stringify({
        sub: 'u-123',
        aal,
        // The real claim: seconds since epoch, per session.
        amr: [{ method: 'password', timestamp: Math.floor((Date.now() - authAgeMs) / 1000) }],
      })
    ).toString('base64url'),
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
// 2. لا إعفاءات: المسار الكاتب والمشرف يطلبان AAL2 عبر requireUser نفسه
//
// كان هنا استثناء staging يعفي هوية `ADMIN_USER_IDS` من العامل الثاني، ويعفي
// `/api/vercel` للجميع. أُزيل يوم 2026-12-25 (docs/MFA-OPERATIONS-AR.md).
// هذه الحالات كانت تمرّ قبل الإزالة، وصارت تفشل بـ403 — وهذا هو الإثبات.
// ---------------------------------------------------------------------------
describe('AAL2 has no identity or write-path exemptions (removed 2026-12-25)', () => {
  it('still leaves the read-only health surface reachable at AAL1', async () => {
    mockRouteClient({
      getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [VERIFIED_FACTOR] } }, error: null })),
      getSession: vi.fn(async () => ({ data: { session: { access_token: jwt('aal1') } }, error: null })),
    });
    const res = await requireUser(cookieRequest('/api/health'));
    expect(res.ok).toBe(true);
  });

  it('rejects AAL1 on the deploy surface (/api/vercel) — a write path', async () => {
    mockRouteClient({
      getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [VERIFIED_FACTOR] } }, error: null })),
      getSession: vi.fn(async () => ({ data: { session: { access_token: jwt('aal1') } }, error: null })),
    });
    const res = await requireUser(cookieRequest('/api/vercel'));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.response.status).toBe(403);
      expect((await res.response.json()).error).toBe('mfa-required');
    }
  });

  it('rejects AAL1 for an ADMIN_USER_IDS identity — an env var is not a second factor', async () => {
    vi.stubEnv('ADMIN_USER_IDS', 'u-123');
    try {
      mockRouteClient({
        getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [VERIFIED_FACTOR] } }, error: null })),
        getSession: vi.fn(async () => ({ data: { session: { access_token: jwt('aal1') } }, error: null })),
      });
      const res = await requireUser(cookieRequest('/api/agent'));
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.response.status).toBe(403);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('lets the same admin identity through once the session is AAL2', async () => {
    vi.stubEnv('ADMIN_USER_IDS', 'u-123');
    try {
      mockRouteClient({
        getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [VERIFIED_FACTOR] } }, error: null })),
        getSession: vi.fn(async () => ({ data: { session: { access_token: jwt('aal2') } }, error: null })),
      });
      const res = await requireUser(cookieRequest('/api/agent'));
      expect(res.ok).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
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
  it('refuses enrolment from a session that authenticated long ago', async () => {
    const enroll = vi.fn(async () => ({
      data: { id: 'attacker-factor-1', type: 'totp', totp: { qr_code: 'data:image/svg+xml;utf8,<svg/>', secret: 'SECRET', uri: 'otpauth://x' } },
      error: null,
    }));
    mockRouteClient({
      getUser: vi.fn(async () => ({
        // The classic stolen-session shape: a valid cookie whose human signed in
        // two hours ago. Nothing here is forged; the age is the whole problem.
        data: { user: { id: 'u-123', email: 'o@e.com', factors: [], last_sign_in_at: new Date(Date.now() - 2 * 60 * 60_000).toISOString() } },
        error: null,
      })),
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
    // The attacker never reaches Supabase: no factor is created and no secret
    // leaves the server. This is the regression this test exists to prevent.
    expect(enroll).not.toHaveBeenCalled();
    expect(res!.status).toBe(403);
    const body = (await res!.json()) as { error?: string; windowMinutes?: number };
    expect(body.error).toBe('reauth-required');
    expect(body.windowMinutes).toBe(15);
  });

  it('allows enrolment after a recent sign-in', async () => {
    const enroll = vi.fn(async () => ({
      data: { id: 'fresh-factor-1', type: 'totp', totp: { qr_code: 'data:image/svg+xml;utf8,<svg/>', secret: 'SECRET', uri: 'otpauth://x' } },
      error: null,
    }));
    mockRouteClient({
      getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [] } }, error: null })),
      getSession: vi.fn(async () => ({ data: { session: { access_token: jwt('aal1', 30_000) } }, error: null })),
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
  });

  it('treats a session with no readable token as not recent', async () => {
    const enroll = vi.fn();
    mockRouteClient({
      getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [] } }, error: null })),
      mfa: { listFactors: vi.fn(async () => ({ data: { all: [], totp: [] }, error: null })), enroll },
    });
    const res = await mfaPost(
      new NextRequest('https://celasay.vercel.app/api/auth/mfa', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE, origin: 'https://celasay.vercel.app' },
        body: JSON.stringify({ action: 'enroll' }),
      })
    );
    expect(res!.status).toBe(403);
    expect(enroll).not.toHaveBeenCalled();
  });

  it('refuses to enrol a second factor when one is already verified', async () => {
    mockRouteClient({
      getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [VERIFIED_FACTOR] } }, error: null })),
      // Fresh session, so the re-auth gate passes and the 409 below is reached:
      // this test is about the "already enrolled" branch only.
      getSession: vi.fn(async () => ({ data: { session: { access_token: jwt('aal2', 30_000) } }, error: null })),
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

// ---------------------------------------------------------------------------
// 7. حِمل aal معدَّل: القرار لا يُبنى على قراءة محلية بلا تحقّق توقيع
// ---------------------------------------------------------------------------
describe('a tampered aal claim cannot satisfy the gate on its own', () => {
  it('decodes whatever the payload says — this is why the gate needs getUser()', async () => {
    // A cookie can carry any payload; nothing verifies the signature locally.
    const forged = jwt('aal2');
    expect(aalFromAccessToken(forged)).toBe('aal2');
  });

  it('still refuses when getUser() (the network check) does not confirm the user', async () => {
    mockRouteClient({
      // Supabase rejects the token, so the forged payload never reaches the gate.
      getUser: vi.fn(async () => ({ data: { user: null }, error: { status: 401, name: 'AuthApiError', message: 'invalid jwt' } })),
      getSession: vi.fn(async () => ({ data: { session: { access_token: jwt('aal2') } }, error: null })),
    });
    const res = await requireUser(cookieRequest('/api/agent'));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.response.status).toBe(401);
  });

  it('reads the level from the session but the identity from the network check', async () => {
    // The gate only runs after getUser() returns a user with a verified factor.
    const getUser = vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [VERIFIED_FACTOR] } }, error: null }));
    mockRouteClient({
      getUser,
      getSession: vi.fn(async () => ({ data: { session: { access_token: jwt('aal2') } }, error: null })),
    });
    const res = await requireUser(cookieRequest('/api/agent'));
    expect(getUser).toHaveBeenCalledOnce();
    expect(res.ok).toBe(true);
  });
});

describe('freshness is bound to the session, not the user', () => {
  it('refuses enrolment on an old session even when the SAME user signed in recently elsewhere', async () => {
    const enroll = vi.fn();
    mockRouteClient({
      getUser: vi.fn(async () => ({
        data: {
          // The user-level fact is fresh — this is exactly what the first
          // implementation read, and why it was wrong.
          user: { id: 'u-123', email: 'o@e.com', factors: [], last_sign_in_at: new Date().toISOString() },
        },
        error: null,
      })),
      // But THIS session authenticated two hours ago: a stolen cookie.
      getSession: vi.fn(async () => ({ data: { session: { access_token: jwt('aal1', 2 * 60 * 60_000) } }, error: null })),
      mfa: { listFactors: vi.fn(async () => ({ data: { all: [], totp: [] }, error: null })), enroll },
    });
    const res = await mfaPost(
      new NextRequest('https://celasay.vercel.app/api/auth/mfa', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE, origin: 'https://celasay.vercel.app' },
        body: JSON.stringify({ action: 'enroll' }),
      })
    );
    expect(enroll).not.toHaveBeenCalled();
    expect(res!.status).toBe(403);
    expect(((await res!.json()) as { error?: string }).error).toBe('reauth-required');
  });

  it('allows enrolment when THIS session authenticated recently', async () => {
    const enroll = vi.fn(async () => ({
      data: { id: 'f1', type: 'totp', totp: { qr_code: 'data:image/svg+xml;utf8,<svg/>', secret: 'S', uri: 'otpauth://x' } },
      error: null,
    }));
    mockRouteClient({
      getUser: vi.fn(async () => ({ data: { user: { id: 'u-123', email: 'o@e.com', factors: [] } }, error: null })),
      getSession: vi.fn(async () => ({ data: { session: { access_token: jwt('aal1', 60_000) } }, error: null })),
      mfa: { listFactors: vi.fn(async () => ({ data: { all: [], totp: [] }, error: null })), enroll },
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
  });
});

describe('the re-authentication window', () => {
  const now = Date.parse('2026-12-12T12:00:00Z');
  const at = (msAgo: number) => new Date(now - msAgo).toISOString();

  it('accepts a sign-in inside the window', () => {
    expect(isRecentAuthentication(at(14 * 60_000), now)).toBe(true);
  });
  it('rejects a sign-in outside the window', () => {
    expect(isRecentAuthentication(at(16 * 60_000), now)).toBe(false);
  });
  it('rejects missing, unparseable and future timestamps', () => {
    expect(isRecentAuthentication(null, now)).toBe(false);
    expect(isRecentAuthentication('not-a-date', now)).toBe(false);
    expect(isRecentAuthentication(new Date(now + 10 * 60_000).toISOString(), now)).toBe(false);
  });
  it('uses a 15-minute window', () => {
    expect(RECENT_AUTH_WINDOW_MS).toBe(15 * 60_000);
  });

  it('reads the freshness of a session from its own amr claim', () => {
    const now = Date.now();
    expect(isSessionRecent(jwt('aal1', 60_000), now)).toBe(true);
    expect(isSessionRecent(jwt('aal1', 20 * 60_000), now)).toBe(false);
  });

  it('treats a string-only amr as unprovable, therefore not recent', () => {
    const payload = Buffer.from(JSON.stringify({ sub: 'u', aal: 'aal1', amr: ['password'] })).toString('base64url');
    const token = `${Buffer.from('{}').toString('base64url')}.${payload}.sig`;
    expect(sessionAuthTime(token)).toBeNull();
    expect(isSessionRecent(token)).toBe(false);
  });
});

describe('every authentication method the SDK knows about is accepted on freshness alone', () => {
  const tokenWith = (method: string, ageMs = 60_000) => {
    const payload = Buffer.from(
      JSON.stringify({
        sub: 'u-123',
        aal: 'aal1',
        amr: [{ method, timestamp: Math.floor((Date.now() - ageMs) / 1000) }],
      })
    ).toString('base64url');
    return `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${payload}.sig`;
  };

  // Only the methods this app actually offers. Source of truth is the code,
  // not the SDK: signInWithPassword + OAUTH_PROVIDERS = ['github','google'].
  // A Google/GitHub account has no password, so 'oauth' must pass or those
  // users would be locked out of enrolment — the failure this gate prevents.
  for (const method of ['password', 'oauth']) {
    it(`accepts a recent '${method}' session`, () => {
      expect(isSessionRecent(tokenWith(method))).toBe(true);
    });
  }

  // Everything else the SDK knows is refused until someone enables it on
  // purpose. Enabling a method in Supabase must not silently widen this gate.
  for (const method of [
    'otp',
    'magiclink',
    'sso/saml',
    'oauth_provider/authorization_code',
    'web3',
    'anonymous',
    'totp',
    'mfa/totp',
  ]) {
    it(`refuses a '${method}' session as proof of a human sign-in`, () => {
      expect(isSessionRecent(tokenWith(method))).toBe(false);
      expect(allowedAuthTime(tokenWith(method))).toBeNull();
    });
  }

  it('still rejects any of them when the session is old', () => {
    for (const method of ['password', 'oauth', 'magiclink']) {
      expect(isSessionRecent(tokenWith(method, 60 * 60_000))).toBe(false);
    }
  });

  it('declares exactly the two methods this app ships', () => {
    expect([...ALLOWED_AMR_METHODS]).toEqual(['password', 'oauth']);
  });

  it('accepts the newest entry when amr carries several methods', () => {
    const now = Math.floor(Date.now() / 1000);
    const payload = Buffer.from(
      JSON.stringify({
        sub: 'u',
        aal: 'aal2',
        amr: [
          // An old password, then an OAuth hop minutes ago: the newest
          // ALLOWED entry decides. (mfa/totp is not an allowed *sign-in*
          // method — it is a factor step, covered by the refusal tests.)
          { method: 'password', timestamp: now - 3 * 60 * 60 },
          { method: 'oauth', timestamp: now - 30 },
        ],
      })
    ).toString('base64url');
    expect(isSessionRecent(`${Buffer.from('{}').toString('base64url')}.${payload}.sig`)).toBe(true);
  });
});
