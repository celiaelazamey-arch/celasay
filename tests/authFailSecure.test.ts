import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import * as supabaseServerAuth from '@/lib/supabaseServerAuth';
import { POST as signinPost } from '@/app/api/auth/signin/route';
import { POST as signupPost } from '@/app/api/auth/signup/route';
import { AuthDisplayError, signInWithEmailCookie, signUpWithEmailCookie } from '@/lib/supabaseBrowserAuth';
import { authErrorMessage, classifyAuthError, resolveVisibleError } from '@/lib/authMessages';
import { isSafeAuthError, safeAuthCode, safeAuthError } from '@/lib/authErrorCodes';

/**
 * حرس «الفشل الآمن» في مسار المصادقة.
 *
 * الثغرة التي وُجدت: `signin` كان يردّ `error.message` من المزوّد، و`signup`
 * مثله. الأثر ليس تجميليًا:
 *  - «Invalid login credentials» مقابل «User not found» ⇒ تعداد حسابات.
 *  - «User already registered» ⇒ إثبات وجود حساب بلا كلمة مرور.
 *  - «Signups not allowed for this instance» ⇒ كشف إعداد خادم داخلي.
 *
 * الاختبارات هنا لا تفحص الشكل فقط، بل **غياب النص الحرفي** من الرد الكامل.
 */

let ipSeq = 400;
function nextIp(): string {
  ipSeq += 1;
  const b = Math.floor(ipSeq / 250) + 1;
  const c = (ipSeq % 250) + 1;
  return `10.77.${b}.${c}`;
}

function mockClient(auth: Record<string, unknown>) {
  vi.spyOn(supabaseServerAuth, 'createSupabaseRouteClient').mockReturnValue({
    supabase: { auth } as unknown as ReturnType<
      typeof supabaseServerAuth.createSupabaseRouteClient
    >['supabase'],
    applyCookies: <T extends Response>(res: T): T => res,
    pendingCookies: [],
  });
}

function post(route: 'signin' | 'signup', payload: unknown) {
  const body = payload === '__raw__' ? 'not-json' : JSON.stringify(payload);
  return new NextRequest(`https://celasay.vercel.app/api/auth/${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp() },
    body,
  });
}

const LEAK_STRINGS = [
  'User already registered',
  'Invalid login credentials',
  'Signups not allowed for this instance',
  'Email not confirmed',
  'relation "public.users" does not exist',
];

beforeEach(() => {
  vi.restoreAllMocks();
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://yqzhgogmtscoqejuxplv.supabase.co';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
});

describe('signin route fails securely', () => {
  it('returns a fixed code and leaks no provider text', async () => {
    mockClient({
      signInWithPassword: vi.fn(async () => ({
        data: { user: null, session: null },
        error: { status: 400, message: 'Invalid login credentials' },
      })),
    });
    const res = await signinPost(post('signin', { email: 'a@b.com', password: 'wrong' }));
    expect(res.status).toBe(401);
    const text = await res.text();
    expect(JSON.parse(text).error).toBe('invalid-credentials');
    for (const leak of LEAK_STRINGS) expect(text).not.toContain(leak);
  });

  it('does not distinguish a missing account from a wrong password', async () => {
    // أهم خصيصة: الردّان متطابقان. أي فرق بينهما يعيد التعداد من الباب الخلفي.
    mockClient({
      signInWithPassword: vi.fn(async () => ({
        data: { user: null, session: null },
        error: { status: 400, message: 'User not found' },
      })),
    });
    const missing = await signinPost(post('signin', { email: 'ghost@b.com', password: 'x123456' }));
    const missingText = await missing.text();

    vi.restoreAllMocks();
    mockClient({
      signInWithPassword: vi.fn(async () => ({
        data: { user: null, session: null },
        error: { status: 400, message: 'Invalid login credentials' },
      })),
    });
    const wrong = await signinPost(post('signin', { email: 'real@b.com', password: 'x123456' }));
    const wrongText = await wrong.text();

    expect(missing.status).toBe(wrong.status);
    expect(missingText).toBe(wrongText);
  });

  it('maps upstream 5xx to auth-unavailable without detail', async () => {
    mockClient({
      signInWithPassword: vi.fn(async () => ({
        data: { user: null, session: null },
        error: { status: 503, message: 'upstream connect error: 10.0.0.7:5432 refused' },
      })),
    });
    const res = await signinPost(post('signin', { email: 'a@b.com', password: 'x123456' }));
    const text = await res.text();
    expect(res.status).toBe(503);
    expect(JSON.parse(text).error).toBe('auth-unavailable');
    expect(text).not.toContain('5432');
    expect(text).not.toContain('10.0.0.7');
  });

  it('returns a fixed code for missing fields instead of prose', async () => {
    const res = await signinPost(post('signin', { email: '', password: '' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('email-and-password-required');
  });
});

describe('signup route fails securely', () => {
  it('never reveals that an email is already registered', async () => {
    mockClient({
      signUp: vi.fn(async () => ({
        data: { user: null, session: null },
        error: { status: 422, message: 'User already registered' },
      })),
    });
    const res = await signupPost(post('signup', { email: 'taken@b.com', password: 'password123' }));
    const text = await res.text();
    expect(res.status).toBe(400);
    expect(JSON.parse(text).error).toBe('signup-failed');
    expect(text).not.toContain('already registered');
  });

  it('never reveals internal server configuration', async () => {
    mockClient({
      signUp: vi.fn(async () => ({
        data: { user: null, session: null },
        error: { status: 422, message: 'Signups not allowed for this instance' },
      })),
    });
    const res = await signupPost(post('signup', { email: 'a@b.com', password: 'password123' }));
    const text = await res.text();
    expect(text).not.toContain('Signups not allowed');
    expect(JSON.parse(text).error).toBe('signup-failed');
  });

  it('keeps the short-password complaint generic', async () => {
    const res = await signupPost(post('signup', { email: 'a@b.com', password: '123' }));
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(JSON.parse(text).error).toBe('weak-password');
    expect(text).not.toContain('min 6');
  });
});

describe('browser layer distrusts the server string too', () => {
  it('replaces an unknown error string with a safe code', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'User already registered' }), { status: 400 }))
    );
    await expect(signInWithEmailCookie('a@b.com', 'x123456')).rejects.toThrow('invalid-credentials');
    vi.unstubAllGlobals();
  });

  it('throws a coded error, not a prose error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'signup-failed' }), { status: 400 }))
    );
    await expect(signUpWithEmailCookie('a@b.com', 'x123456')).rejects.toBeInstanceOf(AuthDisplayError);
    vi.unstubAllGlobals();
  });
});

describe('display layer turns codes into real bilingual text', () => {
  it('every new code has Arabic and English copy and shows no raw text', () => {
    for (const key of ['bad-request', 'signup-failed', 'invalid-credentials'] as const) {
      for (const lang of ['ar', 'en'] as const) {
        const msg = authErrorMessage(key, lang);
        expect(msg.length).toBeGreaterThan(0);
        expect(msg).not.toContain('undefined');
      }
    }
    expect(authErrorMessage('signup-failed', 'ar')).toContain('إنشاء الحساب');
    expect(authErrorMessage('invalid-credentials', 'en')).toContain('Incorrect email or password');
  });

  it('classifies the new server codes before provider prose', () => {
    expect(classifyAuthError('signup-failed')).toBe('signup-failed');
    expect(classifyAuthError('invalid-credentials')).toBe('invalid-credentials');
    expect(classifyAuthError('weak-password')).toBe('bad-request');
    expect(classifyAuthError('invalid-json')).toBe('bad-request');
  });

  it('an enrolled local error renders fixed copy, not the provider sentence', () => {
    const shown = resolveVisibleError({
      unavailable: false,
      notConfigured: false,
      error: 'invalid-credentials',
      externalError: null,
      lang: 'ar',
    });
    expect(shown).toBe('البريد أو كلمة المرور غير صحيحة.');
    expect(shown).not.toContain('invalid-credentials');
  });
});

describe('allowlist helpers are closed by default', () => {
  it('accepts only known codes', () => {
    expect(isSafeAuthError('invalid-credentials')).toBe(true);
    expect(isSafeAuthError('User already registered')).toBe(false);
    expect(isSafeAuthError(null)).toBe(false);
    expect(isSafeAuthError(42)).toBe(false);
  });

  it('safeAuthError passes known codes and collapses anything unknown', () => {
    // الملاحظة التي كشفها الاختبار نفسه: `safeAuthCode` تستقبل **كائن خطأ**، لا
    // رمزًا. خلط الاثنين كان يمرّ بصمت. الفصل الآن صريح في الأسماء والنوع.
    expect(safeAuthError('rate-limited', 'invalid-credentials')).toBe('rate-limited');
    expect(safeAuthError('some provider text', 'invalid-credentials')).toBe('invalid-credentials');
    expect(safeAuthError(undefined, 'signup-failed')).toBe('signup-failed');
  });

  it('classifies network-ish failures as unavailable, never as a leak', () => {
    expect(safeAuthCode({ message: 'fetch failed: ETIMEDOUT' }, 'signin')).toBe('auth-unavailable');
    expect(safeAuthCode({ status: 500, message: 'boom' }, 'signup')).toBe('auth-unavailable');
    expect(safeAuthCode({ status: 400, message: 'User not found' }, 'signin')).toBe(
      'invalid-credentials'
    );
  });
});
