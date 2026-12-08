import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as supabasePost } from '../src/app/api/supabase/route';
import { resetRateLimits } from '../src/lib/rateLimit';
import { stubFetchWithAuth, TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

/**
 * أثر جانبي مقصود، مُغطّى باختبار تكامل:
 *
 * فرضُ فحص نفس-الأصل على `POST /api/supabase` كلّه (لا على الحذف وحده) وسّع
 * الحماية إلى المزامنة والاستحواذ، وهما كتابتان حسّاستان أيضًا. الخطر المقابل
 * أن يكسر الفحص عملاء شرعيين. الاختبارات هنا تُثبت الاتجاهين:
 *
 *   1. الطلب الشرعي (Origin مطابق، أو Bearer بلا Origin) **يمرّ** ويصل إلى RPC.
 *   2. الطلب من أصل أجنبي أو سياق «null» مع كوكي **يُرفض قبل** أي كتابة.
 */

const SESSION = { id: 'sess-1', title: 'Hello', messages: [], files: [] };

function post(body: unknown, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest('http://localhost/api/supabase', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function stubRpc(result: unknown = { ok: true }) {
  const calls: string[] = [];
  stubFetchWithAuth((url, init) => {
    if (url.includes('/rest/v1/rpc/')) {
      calls.push(url);
      void init;
      return new Response(JSON.stringify(result), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected fetch in sync-csrf test: ${url}`);
  });
  return calls;
}

const SYNC_BODY = { session: SESSION, ownerToken: 'owner-token-1234567890' };

describe('/api/supabase — same-origin gate does not break legitimate writes', () => {
  beforeEach(() => {
    resetRateLimits();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-role-key-for-test');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('sync from a matching Origin reaches the RPC', async () => {
    const calls = stubRpc({ ok: true });
    const res = await supabasePost(post(SYNC_BODY, { origin: 'http://localhost' }));
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('sync_owned_session');
  });

  it('sync from a Bearer client with no Origin header still works', async () => {
    // Clients and test runners send no Origin. They carry no cookie, so there is
    // no CSRF surface — rejecting them would break every programmatic caller.
    const calls = stubRpc({ ok: true });
    const res = await supabasePost(post(SYNC_BODY));
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
  });

  it('claim from a matching Origin reaches the RPC', async () => {
    const calls = stubRpc({ ok: true, claimed: true });
    const res = await supabasePost(
      post(
        { action: 'claim', session: SESSION, ownerToken: 'owner-token-1234567890', idempotencyKey: 'key_abc12345' },
        { origin: 'http://localhost' }
      )
    );
    expect(res.status).toBe(200);
    expect(calls[0]).toContain('sync_owned_session');
  });

  it('sync from a foreign Origin is rejected with 403 and writes nothing', async () => {
    const calls = stubRpc();
    const res = await supabasePost(post(SYNC_BODY, { origin: 'https://evil.example' }));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('csrf-origin-mismatch');
    expect(calls).toHaveLength(0);
  });

  it('Origin: null with a session cookie present is rejected before any write', async () => {
    // مسار الجلسة الكوكي يُتحقّق عبر عميل Supabase SSR (شبكة حقيقية)، فالتحقق
    // هنا مصحوب بتوكن Authorization بينما **الكوكي موجود**: العلم الذي يقرأه
    // الحارس هو وجود الكوكي، فيُرفض الطلب بالسياق المعزول قبل أي كتابة.
    // (حالة «كوكي فقط» مغطّاة على مستوى الحارس في `tests/supabaseWriteGuard.test.ts`.)
    const calls = stubRpc();
    const req = new NextRequest('http://localhost/api/supabase', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
        origin: 'null',
        Cookie: `sb-example-auth-token=${TEST_ACCESS_TOKEN}`,
      },
      body: JSON.stringify(SYNC_BODY),
    });
    const res = await supabasePost(req);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('csrf-origin-forbidden');
    expect(calls).toHaveLength(0);
  });

  it('a foreign origin does not consume the caller’s write quota', async () => {
    stubRpc();
    for (let i = 0; i < 3; i += 1) {
      const res = await supabasePost(post(SYNC_BODY, { origin: 'https://evil.example' }));
      expect(res.status).toBe(403);
    }
    // الحصة (60/دقيقة) لم تُمسّ: الطلب الشرعي التالي يمرّ لا يُرفض بـ429.
    const legit = await supabasePost(post(SYNC_BODY, { origin: 'http://localhost' }));
    expect(legit.status).toBe(200);
  });

  it('keeps the service-role key out of the browser-visible body', async () => {
    stubRpc({ ok: true });
    const res = await supabasePost(post(SYNC_BODY, { origin: 'http://localhost' }));
    const text = await res.text();
    expect(text).not.toContain('service-role-key-for-test');
    expect(text).not.toContain(TEST_USER.id);
  });
});
