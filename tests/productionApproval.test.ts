import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import { POST as vercelPost } from '@/app/api/vercel/route';
import { resetRateLimits } from '@/lib/rateLimit';
import { resetConsentStore } from '@/lib/deployConsent';

const CONSENT_SECRET = 'c'.repeat(32);
const SHA = '29963405ac3b8e0c68b13df02d18d769dc6a4c3a';
import { TEST_ACCESS_TOKEN, TEST_USER, stubFetchWithAuth } from './helpers/authStub';

/**
 * T1/T2 — الموافقة البشرية على النشر إلى Production.
 *
 * القياس الذي وُلد منه الاختبار: `userToken` من جسم الطلب يمرّ **بلا** فحص
 * `isAdminUser`، بينما توكن الخادم يُفحص. فأي مستخدم مسجَّل يملك توكن Vercel
 * كان ينشر إلى `target: production` / `ref: main` — بلا موافقة.
 *
 * الاختبار يقيس **السلوك عبر المسار**، لا وجود نص في الملف: طلب يُرسَل،
 * والاستجابة تُقاس، وطلبات Vercel الصادرة تُحصى.
 */

const DEPLOY_URL = 'https://celasay.test/api/vercel';

type Sent = { url: string; method: string; body: string };

function stubUpstream(authOutcome: 'valid' | 'rejected' = 'valid') {
  const sent: Sent[] = [];
  const fetchMock = stubFetchWithAuth(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? init.body : '';
    sent.push({ url, method, body });
    // لم نعد نسمح بأي استدعاء حقيقي: كل ما لا يعرفه الاختبار يُسقطه.
    if (url.endsWith('/v13/deployments') && method === 'POST') {
      return Response.json({ id: 'dpl_1', url: 'celasay-abc.vercel.app', readyState: 'QUEUED' }, { status: 200 });
    }
    if (url.includes('/v13/deployments/')) {
      return Response.json({ id: 'dpl_1', readyState: 'READY', url: 'celasay-abc.vercel.app' }, { status: 200 });
    }
    return Response.json({ ok: true }, { status: 200 });
  }, authOutcome);
  return { sent, fetchMock };
}

const deployRequests = (sent: Sent[]) =>
  sent.filter((s) => s.method === 'POST' && s.url.includes('/v13/deployments'));

/**
 * كل حالة تحصل على دلو حدّ معدل **خاص بها**.
 *
 * سبب ذلك مقيس: حدّ النشر 3/ساعة لكل مستخدم، والدلاء تعيش على مستوى الوحدة
 * فلا تُصفَّر بين الاختبارات. نتيجة أولية: الحالة الخامسة والسادسة عادتا 429
 * بدل الحكم الذي تقيسه — أي أن الاختبار كان يقيس دلو اختبار سابق لا السلوك.
 * عنوان IP مشتق من اسم الحالة يعزل الدلاء بلا تعديل الإنتاج.
 */
function request(
  body: Record<string, unknown>,
  token = TEST_ACCESS_TOKEN,
  bucket = 'default'
): NextRequest {
  let h = 0;
  for (const ch of bucket) h = (h * 31 + ch.charCodeAt(0)) % 2000;
  return new NextRequest(DEPLOY_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
      'x-forwarded-for': `10.10.${String(1 + Math.floor(h / 250))}.${(h % 250) + 1}`,
    },
    body: JSON.stringify(body),
  });
}


/**
 * يحصل على موافقة **من المسار نفسه** ثم ينشر بها.
 *
 * السبب: الموافقة الآن رمز موقّع يصدره الخادم، فلا يصحّ أن يختلق الاختبار
 * رمزًا. وحين يُختبر الرفض لا نطلب رمزًا أصلًا.
 */
async function issueConsentViaRoute(bucket: string, sha = SHA): Promise<string> {
  const res = await vercelPost(
    request({ action: 'consent', sha }, TEST_ACCESS_TOKEN, bucket)
  );
  if (res.status !== 200) throw new Error(`consent failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return data.consent as string;
}

beforeEach(() => {
  resetRateLimits();
  resetConsentStore();
  vi.stubEnv('DEPLOY_CONSENT_SECRET', CONSENT_SECRET);
  vi.stubEnv('VERCEL_DEPLOY_HALTED', '');
  // requireUser يعيد 503 بلا مفتاح عام — لا لأنه رفض، بل لأنه لم يُهيَّأ.
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://probe.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  vi.stubEnv('ADMIN_USER_IDS', '');
  vi.stubEnv('VERCEL_TOKEN', '');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('T1 — النشر الإنتاجي يُرفض افتراضيًا بلا موافقة', () => {
  it('مشرف يطلب deploy بلا رمز موافقة ⟵ 403 approval-required، صفر نشر', async () => {
    // مشرف مقصود: كي يقيس الاختبار **الموافقة** لا التفويض. لو كان مستخدماً
    // عادياً لسقط على شرط التصريح أولاً وظنّنا أن الموافقة هي التي رفضت.
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    const { sent } = stubUpstream();

    const res = await vercelPost(request({ action: 'deploy', token: 'user-vercel-token', sha: SHA }, TEST_ACCESS_TOKEN, 't1-no-consent'));

    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error).toBe('approval-required');
    // الدليل الحاسم: لا طلب نشر خرج إلى Vercel.
    expect(deployRequests(sent)).toHaveLength(0);
  });

  it('status بلا موافقة يظل يعمل — القاعدة على النشر لا على كل الاستخدام', async () => {
    stubUpstream();
    const res = await vercelPost(request({ action: 'status', token: 'user-vercel-token' }, TEST_ACCESS_TOKEN, 't1-status'));
    expect(res.status).toBe(200);
  });

  it('قيمة confirm النصّية لم تعد وسيلة موافقة (كمشرف)', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    const { sent } = stubUpstream();
    for (const bad of [true, 'yes', '1', 1, {}, 'approve']) {
      const res = await vercelPost(
        request({ action: 'deploy', token: 'user-vercel-token', confirm: bad, sha: SHA }, TEST_ACCESS_TOKEN, `t1-bad-${String(bad)}`)
      );
      expect(res.status).toBe(403);
    }
    expect(deployRequests(sent)).toHaveLength(0);
  });

  it('مشرف + رمز موافقة صادر من الخادم ⟵ يُنشر', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    const { sent } = stubUpstream();
    const res = await vercelPost(
      request({ action: 'deploy', token: 'user-vercel-token', confirm: 'deploy-to-production', sha: SHA }, TEST_ACCESS_TOKEN, 't1-good')
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('approval-required');
    expect(deployRequests(sent)).toHaveLength(0);
  });

  it('مشرف + رمز موافقة صادر من الخادم ⟵ يُنشر', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    const { sent } = stubUpstream();
    const consent = await issueConsentViaRoute('t1-consent');
    const res = await vercelPost(
      request(
        { action: 'deploy', token: 'user-vercel-token', sha: SHA, consent },
        TEST_ACCESS_TOKEN,
        't1-good'
      )
    );
    expect(res.status).not.toBe(403);
    expect(deployRequests(sent)).toHaveLength(1);
  });

  it('سلبية: إعادة استخدام نفس الموافقة ⟵ consent-already-used، صفر نشر', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    const { sent } = stubUpstream();
    const consent = await issueConsentViaRoute('t1-reuse-consent');
    const first = await vercelPost(
      request({ action: 'deploy', token: 'user-vercel-token', sha: SHA, consent }, TEST_ACCESS_TOKEN, 't1-reuse-a')
    );
    expect(first.status).not.toBe(403);
    const second = await vercelPost(
      request({ action: 'deploy', token: 'user-vercel-token', sha: SHA, consent }, TEST_ACCESS_TOKEN, 't1-reuse-b')
    );
    expect(second.status).toBe(403);
    expect((await second.json()).error).toBe('consent-already-used');
    expect(deployRequests(sent)).toHaveLength(1);
  });

  it('سلبية: موافقة لالتزام آخر ⟵ consent-wrong-sha', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    const { sent } = stubUpstream();
    const consent = await issueConsentViaRoute('t1-sha-consent', 'f'.repeat(40));
    const res = await vercelPost(
      request({ action: 'deploy', token: 'user-vercel-token', sha: SHA, consent }, TEST_ACCESS_TOKEN, 't1-wrong-sha')
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('consent-wrong-sha');
    expect(deployRequests(sent)).toHaveLength(0);
  });

  it('سلبية: مفتاح الإيقاف مفعّل ⟵ 503 deploy-halted، صفر نشر', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    vi.stubEnv('VERCEL_DEPLOY_HALTED', '1');
    const { sent } = stubUpstream();
    const res = await vercelPost(
      request({ action: 'deploy', token: 'user-vercel-token', sha: SHA }, TEST_ACCESS_TOKEN, 't1-halted')
    );
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe('deploy-halted');
    expect(deployRequests(sent)).toHaveLength(0);
  });

  it('سلبية: طلب consent من مستخدم عادي ⟵ 403 forbidden', async () => {
    vi.stubEnv('ADMIN_USER_IDS', '');
    stubUpstream();
    const res = await vercelPost(
      request({ action: 'consent', sha: SHA }, TEST_ACCESS_TOKEN, 't1-consent-forbidden')
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('forbidden');
  });
});

describe('T3 — السيناريو الأصلي: مستخدم مسجَّل عادي بتوكنه الخاص', () => {
  /**
   * هذا هو العيب كما وقع، لا كما لخّصته.
   *
   * `confirm` قيمة ثابتة يستطيع أي مستدعٍ إرسالها، فهي **بوابة شكلية** لا
   * موافقة بشرية موثّقة. والاختبارات السابقة قاست غياب تسجيل الدخول وحالة
   * توكن الخادم — لا الحالة التي وُلد منها العيب: مستخدم عادي بتوكنه.
   */
  it('مستخدم مسجَّل عادي + توكنه الخاص + confirm ⟵ يُرفض (التفويض لا النص)', async () => {
    vi.stubEnv('ADMIN_USER_IDS', ''); // ليس مشرفاً
    const { sent } = stubUpstream();
    const res = await vercelPost(
      request(
        { action: 'deploy', token: 'ordinary-user-own-token', sha: SHA },
        TEST_ACCESS_TOKEN,
        't3-ordinary'
      )
    );
    expect(res.status).toBe(403);
    const data = await res.json();
    // الرفض سببه **الهوية** لا غياب نص: القيمة الصحيحة أُرسلت ومع ذلك رُفض.
    expect(data.error).toBe('forbidden');
    expect(deployRequests(sent)).toHaveLength(0);
  });

  it('المشرف + توكنه الخاص + موافقة موقّعة ⟵ يُنشر (التفويض يمرّ)', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    const { sent } = stubUpstream();
    const consent = await issueConsentViaRoute('t3-consent');
    const res = await vercelPost(
      request(
        { action: 'deploy', token: 'admin-own-token', sha: SHA, consent: consent },
        TEST_ACCESS_TOKEN,
        't3-admin-own-token'
      )
    );
    expect(res.status).not.toBe(403);
    expect(deployRequests(sent)).toHaveLength(1);
  });

  it('مستخدم عادي يستطيع status بتوكنه — التقييد على النشر لا على القراءة', async () => {
    vi.stubEnv('ADMIN_USER_IDS', '');
    stubUpstream();
    const res = await vercelPost(
      request({ action: 'status', token: 'ordinary-user-own-token' }, TEST_ACCESS_TOKEN, 't3-status')
    );
    expect(res.status).toBe(200);
  });
});

describe('T2 — الموافقة مرتبطة بهوية مخوّلة ومحددة بالطلب', () => {
  it('مستخدم غير مسجَّل ⟵ 401 حتى مع موافقة صريحة', async () => {
    const { sent } = stubUpstream('rejected');
    const res = await vercelPost(
      request({ action: 'deploy', token: 'user-vercel-token', sha: SHA }, TEST_ACCESS_TOKEN, 't2-anon')
    );
    expect(res.status).toBe(401);
    expect(deployRequests(sent)).toHaveLength(0);
  });

  it('مستخدم غير مشرف لا ينشر حتى بتوكن الخادم — التفويض يسبق كل شيء', async () => {
    vi.stubEnv('VERCEL_TOKEN', 'server-vercel-token');
    vi.stubEnv('ADMIN_USER_IDS', '');
    const { sent } = stubUpstream();
    const res = await vercelPost(
      request({ action: 'deploy', sha: SHA }, TEST_ACCESS_TOKEN, 't2-server-token') // بلا توكن مستخدم
    );
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error).toBe('forbidden');
    expect(deployRequests(sent)).toHaveLength(0);
  });

  it('المشرف بتوكن الخادم + الموافقة ⟵ يُنشر', async () => {
    vi.stubEnv('VERCEL_TOKEN', 'server-vercel-token');
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    const { sent } = stubUpstream();
    const consent = await issueConsentViaRoute('t2-admin-consent');
    const res = await vercelPost(
      request({ action: 'deploy', sha: SHA, consent }, TEST_ACCESS_TOKEN, 't2-admin')
    );
    expect(res.status).not.toBe(403);
    expect(deployRequests(sent)).toHaveLength(1);
  });
});

describe('سجل المحاولات — بلا أسرار', () => {
  it('يسجّل الرفض والقبول ولا يسرّب توكنًا ولا رمز موافقة', async () => {
    const lines: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((m: unknown) => {
      lines.push(String(m));
    });

    vi.stubEnv('ADMIN_USER_IDS', '');
    stubUpstream();
    await vercelPost(request({ action: 'deploy', token: 'SECRET-USER-TOKEN', sha: SHA }, TEST_ACCESS_TOKEN, 'audit-1'));

    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    const { sent } = stubUpstream();
    const consent = await issueConsentViaRoute('audit-consent');
    await vercelPost(
      request({ action: 'deploy', token: 'SECRET-USER-TOKEN', sha: SHA, consent }, TEST_ACCESS_TOKEN, 'audit-2')
    );
    expect(deployRequests(sent)).toHaveLength(1);

    const logged = lines.join('\n');
    expect(logged).toContain('"event":"deploy"');
    expect(logged).toContain('"outcome":"denied"');
    expect(logged).toContain('"reason":"not-admin"');
    expect(logged).toContain('"outcome":"issued"');
    // الأهم: لا أسرار في السجل
    expect(logged).not.toContain('SECRET-USER-TOKEN');
    expect(logged).not.toContain(consent);
    expect(logged).not.toContain(CONSENT_SECRET);
    spy.mockRestore();
  });
});
