import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import * as supabaseServerAuth from '@/lib/supabaseServerAuth';
import { POST as signinPost } from '@/app/api/auth/signin/route';
import { POST as signupPost } from '@/app/api/auth/signup/route';
import { resetRateLimits } from '@/lib/rateLimit';

/**
 * Login CSRF boundary (نفس-الأصل على مساري إنشاء الجلسة).
 *
 * القياس الذي أوجب هذا الملف، قبل الإصلاح:
 *  - POST /api/auth/signin من `Origin: https://evil.example` كان يعيد 200
 *    ويضع `Set-Cookie` للجلسة، ويصل إلى `signInWithPassword` مرة واحدة.
 *  - وطلب «فورم» بـ`content-type: text/plain` وجسم يُقرأ كـJSON كان يُقبل
 *    أيضًا، أي أن صفحة أجنبية تستطيع تحريك الدخول بلا preflight.
 * الأثر: إدخال الضحية قسرًا في حساب المهاجم، فتُكتب أعمال الضحية عنده.
 *
 * الحارس اليوم يرفض الأصل الأجنبي و`Origin: null` ويُبقي مسار العميل البرمجي
 * (بلا أصل) عاملًا — وهو نفس عقد `checkSameOrigin` المكتوب في المصدر.
 */

function mockClient(auth: Record<string, unknown>) {
  vi.spyOn(supabaseServerAuth, 'createSupabaseRouteClient').mockReturnValue({
    supabase: { auth } as unknown as ReturnType<
      typeof supabaseServerAuth.createSupabaseRouteClient
    >['supabase'],
    applyCookies: <T extends Response>(res: T): T => {
      res.headers.append('set-cookie', 'sb-test-auth-token=session; HttpOnly; Secure; SameSite=Lax');
      return res;
    },
    pendingCookies: [],
  });
}

function okAuth() {
  return {
    signInWithPassword: vi.fn(async () => ({
      data: { user: { id: 'u1', email: 'a@b.co' }, session: { access_token: 't' } },
      error: null,
    })),
    signUp: vi.fn(async () => ({
      data: { user: { id: 'u1', email: 'a@b.co' }, session: { access_token: 't' } },
      error: null,
    })),
    mfa: {
      getAuthenticatorAssuranceLevel: vi.fn(async () => ({ data: { currentLevel: 'aal1' }, error: null })),
      listFactors: vi.fn(async () => ({ data: { totp: [] }, error: null })),
    },
  };
}

function request(
  route: 'signin' | 'signup',
  opts: { origin?: string | null; contentType?: string; body: string; ip?: string }
): NextRequest {
  return new NextRequest(`https://celasay.vercel.app/api/auth/${route}`, {
    method: 'POST',
    headers: {
      'content-type': opts.contentType ?? 'application/json',
      'x-forwarded-for': opts.ip ?? '10.44.9.1',
      ...(opts.origin === undefined ? {} : { origin: opts.origin as string }),
    },
    body: opts.body,
  });
}

const CREDS = JSON.stringify({ email: 'a@b.co', password: 'pw-123456' });

beforeEach(() => {
  resetRateLimits();
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test-project.supabase.co';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each([
  ['signin', signinPost],
  ['signup', signupPost],
] as const)('%s rejects a foreign origin before creating any session', (_name, route) => {
  it('returns 403 for a cross-site JSON POST and never reaches the provider', async () => {
    const auth = okAuth();
    mockClient(auth);
    const res = await route(
      request(_name, { origin: 'https://evil.example', body: CREDS, ip: '10.44.1.1' })
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('csrf-origin-mismatch');
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it('returns 403 for a cross-site form POST (text/plain body that parses as JSON)', async () => {
    const auth = okAuth();
    mockClient(auth);
    // Exactly what <form enctype="text/plain"> sends; the trailing separator
    // lands inside a throwaway key so the body is still valid JSON.
    const formBody = '{"email":"a@b.co","password":"pw-123456","x":"="}\r\n';
    const res = await route(
      request(_name, {
        origin: 'https://evil.example',
        contentType: 'text/plain',
        body: formBody,
        ip: '10.44.1.2',
      })
    );
    expect(res.status).toBe(403);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it('returns 403 for Origin: null (sandboxed frame / data: document)', async () => {
    const auth = okAuth();
    mockClient(auth);
    const res = await route(request(_name, { origin: 'null', body: CREDS, ip: '10.44.1.3' }));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('csrf-origin-null-with-cookie-session');
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('still accepts a same-origin browser POST', async () => {
    const auth = okAuth();
    mockClient(auth);
    const res = await route(
      request(_name, { origin: 'https://celasay.vercel.app', body: CREDS, ip: '10.44.1.4' })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toContain('sb-test-auth-token');
  });

  it('still accepts a programmatic caller that sends no Origin header', async () => {
    const auth = okAuth();
    mockClient(auth);
    const res = await route(request(_name, { body: CREDS, ip: '10.44.1.5' }));
    expect(res.status).toBe(200);
  });

  it('accepts a same-origin request that carries only a Referer', async () => {
    const auth = okAuth();
    mockClient(auth);
    const req = new NextRequest(`https://celasay.vercel.app/api/auth/${_name}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '10.44.1.6',
        referer: 'https://celasay.vercel.app/',
      },
      body: CREDS,
    });
    const res = await route(req);
    expect(res.status).toBe(200);
  });
});
