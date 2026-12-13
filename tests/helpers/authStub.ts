import { vi } from 'vitest';

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = (aal: 'aal1' | 'aal2') => `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: '11111111-1111-4111-8111-111111111111', aal, exp: 4102444800 })}.c2ln`;
export const TEST_ACCESS_TOKEN = token('aal1');
export const TEST_MFA_ACCESS_TOKEN = token('aal2');
export const TEST_USER = { id: '11111111-1111-4111-8111-111111111111', email: 'owner@example.com' };

type AuthOutcome = 'valid' | 'mfa-enabled' | 'rejected' | 'server-error' | 'network-error';

/**
 * Replaces global fetch with a stand-in for Supabase Auth's `/auth/v1/user`.
 * Any other URL fails the test, so a route can never reach a real upstream.
 */
export function stubSupabaseAuth(outcome: AuthOutcome = 'valid') {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (!url.includes('/auth/v1/user')) {
      throw new Error(`Unexpected fetch in test: ${url}`);
    }
    if (outcome === 'network-error') throw new TypeError('fetch failed');
    if (outcome === 'server-error') return new Response('upstream down', { status: 502 });
    const sent = new Headers(init?.headers).get('authorization');
    if (outcome === 'rejected' || (sent !== `Bearer ${TEST_ACCESS_TOKEN}` && sent !== `Bearer ${TEST_MFA_ACCESS_TOKEN}` && sent !== 'Bearer test-access-token-1234567890')) {
      return new Response(JSON.stringify({ msg: 'invalid JWT' }), { status: 401 });
    }
    const user = outcome === 'mfa-enabled'
      ? { ...TEST_USER, factors: [{ id: 'factor-12345678', factor_type: 'totp', status: 'verified' }] }
      : TEST_USER;
    return new Response(JSON.stringify(user), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/**
 * مسار واحد للشبكة: `/auth/v1/user` يعود مستخدماً، وأي عنوان آخر يمرّ إلى
 * `otherwise`. سببه أن `vi.stubGlobal('fetch')` **يستبدل** لا يُركّب: اختبار
 * يزيّف المصادقة ثم يزيّف Vercel يفقد المزيّف الأول ويصبح 401 زائفاً.
 */
export function stubFetchWithAuth(
  otherwise: (url: string, init?: RequestInit) => Response | Promise<Response>,
  outcome: AuthOutcome = 'valid'
) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/auth/v1/user')) {
      if (outcome === 'network-error') throw new TypeError('fetch failed');
      if (outcome === 'server-error') return new Response('upstream down', { status: 502 });
      const sent = new Headers(init?.headers).get('authorization');
      if (outcome === 'rejected' || (sent !== `Bearer ${TEST_ACCESS_TOKEN}` && sent !== `Bearer ${TEST_MFA_ACCESS_TOKEN}` && sent !== 'Bearer test-access-token-1234567890')) {
        return new Response(JSON.stringify({ msg: 'invalid JWT' }), { status: 401 });
      }
      const user = outcome === 'mfa-enabled'
        ? { ...TEST_USER, factors: [{ id: 'factor-12345678', factor_type: 'totp', status: 'verified' }] }
        : TEST_USER;
      return new Response(JSON.stringify(user), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return otherwise(url, init);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
