import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createHash } from 'node:crypto';
import { POST as purgePost, PURGE_RATE_LIMIT } from '../src/app/api/supabase/purge/route';
import { resetRateLimits } from '../src/lib/rateLimit';
import { signPurgeToken } from '../src/lib/purgeToken';
import { stubFetchWithAuth, TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

const SERVICE_KEY = 'service-role-key-for-test-only';
const PURGE_SECRET = createHash('sha256')
  .update('celasay/purge-token/test-fixture/v1')
  .digest('base64url');

function purgeRequest(
  body: unknown,
  headers: Record<string, string> = {}
): NextRequest {
  return new NextRequest('http://localhost/api/supabase/purge', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

/** يستبدل `fetch` مرّة واحدة: مصادقة حقيقية الشكل + اعتراض نداء RPC. */
function stubUpstream(rpc?: (url: string, init?: RequestInit) => Response) {
  const rpcCalls: { url: string; body: unknown }[] = [];
  const fetchMock = stubFetchWithAuth((url, init) => {
    if (url.endsWith('/rest/v1/rpc/purge_user_data')) {
      rpcCalls.push({ url, body: JSON.parse(String(init?.body)) });
      if (rpc) return rpc(url, init);
      return new Response(
        JSON.stringify({ deletedSessions: 3, deletedConnectors: 1, deletedIdempotencyRows: 2 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected fetch in purge test: ${url}`);
  });
  return { fetchMock, rpcCalls };
}

describe('/api/supabase/purge', () => {
  beforeEach(() => {
    resetRateLimits();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', SERVICE_KEY);
    vi.stubEnv('PURGE_TOKEN_SECRET', PURGE_SECRET);
    vi.stubEnv('ADMIN_USER_IDS', '');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('يرفض طلبًا بلا هوية قبل أي شيء آخر', async () => {
    const { fetchMock } = stubUpstream();
    const req = new NextRequest('http://localhost/api/supabase/purge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: 'احذف' }),
    });
    const res = await purgePost(req);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ ok: false, error: 'unauthorized' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('يرفض أصلًا أجنبيًّا بـ403 ولا يستهلك حصة المستخدم', async () => {
    const { fetchMock } = stubUpstream();
    for (let i = 0; i < PURGE_RATE_LIMIT + 1; i += 1) {
      const res = await purgePost(purgeRequest({ confirm: 'احذف' }, { origin: 'https://evil.example' }));
      expect(res.status).toBe(403);
      expect((await res.json()).error).toBe('csrf-origin-mismatch');
    }
    // الحارس يسبق الحدّ: محاولات المهاجم لا تُحرق حصة الضحية الحقيقية.
    // (الشبكة تُستدعى لتحقّق الهوية فقط، ولا تُلمس قاعدة البيانات.)
    const rpcCalls = fetchMock.mock.calls.filter((c) => String(c[0]).includes('rpc/'));
    expect(rpcCalls).toHaveLength(0);
    const legit = await purgePost(purgeRequest({ confirm: 'احذف' }, { origin: 'http://localhost' }));
    expect(legit.status).toBe(200);
  });

  it('يرفض عبارة تأكيد خاطئة بـ400', async () => {
    stubUpstream();
    const res = await purgePost(purgeRequest({ confirm: 'أحذف' }, { origin: 'http://localhost' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('purge-confirmation-required');
  });

  it('يصدر رمز تأكيد في الخطوة الأولى دون أي حذف', async () => {
    const { fetchMock } = stubUpstream();
    const res = await purgePost(purgeRequest({ confirm: 'احذف' }, { origin: 'http://localhost' }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, step: 'confirm' });
    expect(typeof data.confirmToken).toBe('string');
    expect(data.warning).toContain('لا رجعة');
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('rpc/'))).toBe(false);
  });

  it('ينفّذ الحذف في الخطوة الثانية ويُبلغ بالأعداد', async () => {
    const { rpcCalls } = stubUpstream();
    const token = await signPurgeToken(TEST_USER.id);
    const res = await purgePost(
      purgeRequest({ confirm: 'delete', step: 'commit', confirmToken: token }, { origin: 'http://localhost' })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      step: 'done',
      deleted: { deletedSessions: 3, deletedConnectors: 1, deletedIdempotencyRows: 2 },
    });
    expect(rpcCalls).toHaveLength(1);
    // المعرّف لا يأتي من الجسم أبدًا: هو هوية التوكن الموثّق.
    expect(rpcCalls[0].body).toEqual({ p_user_id: TEST_USER.id });
  });

  it('يرفض رمزًا موقّعًا لمستخدم آخر (403 token-user-mismatch)', async () => {
    const { rpcCalls } = stubUpstream();
    const foreign = await signPurgeToken('22222222-2222-4222-8222-222222222222');
    const res = await purgePost(
      purgeRequest({ confirm: 'احذف', step: 'commit', confirmToken: foreign }, { origin: 'http://localhost' })
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('token-user-mismatch');
    expect(rpcCalls).toHaveLength(0);
  });

  it('يرفض رمزًا منتهيًا أو مُلفّقًا (403)', async () => {
    stubUpstream();
    const expired = await signPurgeToken(TEST_USER.id, -60_000);
    const expiredRes = await purgePost(
      purgeRequest({ confirm: 'احذف', step: 'commit', confirmToken: expired }, { origin: 'http://localhost' })
    );
    expect(expiredRes.status).toBe(403);
    expect((await expiredRes.json()).error).toBe('token-expired');

    const forged = await purgePost(
      purgeRequest({ confirm: 'احذف', step: 'commit', confirmToken: 'abc.def' }, { origin: 'http://localhost' })
    );
    expect(forged.status).toBe(403);
    expect((await forged.json()).error).toBe('invalid-token');
  });

  it('يفشل مغلقًا (503) حين يغيب سرّ الرمز', async () => {
    stubUpstream();
    vi.stubEnv('PURGE_TOKEN_SECRET', '');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', '');
    const res = await purgePost(purgeRequest({ confirm: 'احذف' }, { origin: 'http://localhost' }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe('purge-not-configured');
  });

  it('يحدّ المحاولات بـ2 في الساعة لكل مستخدم ثم 429', async () => {
    stubUpstream();
    for (let i = 0; i < PURGE_RATE_LIMIT; i += 1) {
      const res = await purgePost(purgeRequest({ confirm: 'احذف' }, { origin: 'http://localhost' }));
      expect(res.status).toBe(200);
    }
    const blocked = await purgePost(purgeRequest({ confirm: 'احذف' }, { origin: 'http://localhost' }));
    expect(blocked.status).toBe(429);
    const body = await blocked.json();
    expect(body.error).toBe('rate-limited');
    expect(body.hint).toContain('محاولات في الساعة');
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0);
  });

  it('لا يشارك المزامنة سلّة الحصّة نفسها', async () => {
    // سقفان مختلفان تمامًا (60/دقيقة مقابل 2/ساعة): لو اشتركا مفتاحًا واحدًا
    // لكان أول طلب حذف يستهلك سلّة المزامنة، أو العكس.
    const { fetchMock } = stubUpstream();
    vi.resetModules();
    const { guardWriteRequest } = await import('../src/lib/supabaseWriteGuard');
    const seen: string[] = [];
    const deps = {
      verifyUser: async () => ({ ok: true as const, userId: 'user-1' }),
      rateLimit: async (key: string) => {
        seen.push(key);
        return { ok: true };
      },
    };
    await guardWriteRequest(purgeRequest({}), deps as never, {
      rateLimit: PURGE_RATE_LIMIT,
      windowMs: 3_600_000,
      rateKeyPrefix: 'supabase-purge',
    });
    expect(seen).toEqual(['supabase-purge:user-1']);
    expect(fetchMock).toBeDefined();
  });

  it('يعيد 503 إن غاب مفتاح الخدمة، و502 إن فشل RPC', async () => {
    stubUpstream(() => new Response('{"message":"boom"}', { status: 500 }));
    const token = await signPurgeToken(TEST_USER.id);
    const failed = await purgePost(
      purgeRequest({ confirm: 'احذف', step: 'commit', confirmToken: token }, { origin: 'http://localhost' })
    );
    expect(failed.status).toBe(502);
    expect((await failed.json()).error).toBe('purge-failed');

    resetRateLimits();
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    const unconfigured = await purgePost(purgeRequest({ confirm: 'احذف' }, { origin: 'http://localhost' }));
    expect(unconfigured.status).toBe(503);
    expect((await unconfigured.json()).error).toBe('supabase-not-configured');
  });
});
