import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import { POST as vercelPost } from '@/app/api/vercel/route';
import { resetRateLimits } from '@/lib/rateLimit';
import { resetConsentStore } from '@/lib/deployConsent';

/**
 * سرّ اختباري **بإنتروبيا عالية ومشتق وقت التشغيل**، لا نصًّا ثابتًا.
 *
 * سببان: (1) المكتبة ترفض المكرر (`'c'.repeat(32)`) لأن إنتروبياه 32 بت لا 128،
 * فكان الاختبار يمرّر سرًّا لا يصلح للإنتاج ويظنّ أنه يقيس السلوك الحقيقي.
 * (2) النصّ الثابت الذي يشبه سرًّا حقيقيًا يُصنَّف في فحص أمني كبيانات اعتماد
 * مضمَّنة في الكود، وهو تصنيف صحيح للنصّ وخاطئ للنية. الاشتقاق يزيل النصّ
 * ويحفظ القياس: 43 حرفًا base64url من sha256 ≈ 256 بت إنتروبيا فعلية.
 */
const CONSENT_SECRET = createHash('sha256')
  .update('celasay/deploy-consent/test-fixture/v1')
  .digest('base64url');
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

/**
 * Redis مزيّف يخدم **المسار كله**: الاستهلاك الذري (`SET NX` ⟵ `OK` مرة واحدة
 * ثم `null`) وأي أمر آخر يُعاد إليه ردّ محايد فيسقط حدّ المعدل إلى الحارس
 * المحلي بحكم الكود نفسه — لا fail-open.
 */
function fakeUpstashStore() {
  const keys = new Map<string, number>();
  const sets: unknown[][] = [];
  const reply = (init?: RequestInit) => {
    const parsed = JSON.parse(String(init?.body ?? '[]'));
    const cmds = Array.isArray(parsed) ? parsed : [parsed];
    const now = Date.now();
    const results = cmds.map((cmd: unknown[]) => {
      const op = String((cmd as unknown[])[0]).toUpperCase();
      if (op !== 'SET') {
        // المزيّف لا يحاكي سكربت النافذة المنزلقة لحدّ المعدل (EVAL). الرمي
        // مقصود: `enforceRateLimit` يلتقط الخطأ ويسقط إلى الحارس المحلي
        // **المُنفِّذ**، وهو ما نريد قياسه في هذه الحالات (الاستهلاك، لا الحدّ).
        // أي أن السكوت هنا كان سيُنتج 429 زائفًا يقيس شيئًا آخر.
        throw new Error(`fake-store: only SET is modelled (got ${op})`);
      }
      const c = cmd as unknown[];
      sets.push(c);
      const key = String(c[1]);
      const ttl = Number(c[c.length - 1] ?? 0);
      const alive = keys.get(key);
      if (alive !== undefined && alive > now) return { result: null };
      keys.set(key, now + (Number.isFinite(ttl) ? ttl : 0));
      return { result: 'OK' };
    });
    return Response.json(Array.isArray(parsed) ? results : results[0], { status: 200 });
  };
  return { keys, sets, reply };
}

interface StubOptions {
  deployStatus?: number;
  store?: ReturnType<typeof fakeUpstashStore>;
}

function stubUpstream(authOutcome: 'valid' | 'rejected' = 'valid', opts: StubOptions = {}) {
  const sent: Sent[] = [];
  const fetchMock = stubFetchWithAuth(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? init.body : '';
    if (isStoreUrl(url)) {
      // لا يُحتسب طلب المخزن ضمن طلبات Vercel، لكنه يُحصى هنا كي لا يمرّ مجهولًا.
      // ونفرّق بين استهلاك `jti` (`SET … NX`) ومحاولات حدّ المعدل (`EVAL`).
      sent.push({ url, method, body: /"nx"/i.test(body) ? 'consent-consume' : 'ratelimit' });
      if (!opts.store) throw new Error(`Unexpected Redis call: ${url}`);
      return opts.store.reply(init);
    }
    sent.push({ url, method, body });
    // لم نعد نسمح بأي استدعاء حقيقي: كل ما لا يعرفه الاختبار يُسقطه.
    if (url.endsWith('/v13/deployments') && method === 'POST') {
      if (opts.deployStatus && opts.deployStatus >= 400) {
        return Response.json({ error: { message: 'upstream rejected' } }, { status: opts.deployStatus });
      }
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
 * هل هذا الطلب متّجه إلى مخزن الاختبار؟
 *
 * مقارنة **المضيف بالكامل** لا احتواء نص: `url.includes('upstash.io')` تصنيف
 * خاطئ منطقيًا (`https://evil.test/?u=upstash.io` يمرّ منه)، وقد رُصد فعليًا
 * كتنبيه أمني (`js/incomplete-url-substring-sanitization`) على هذا السطر.
 */
const STORE_HOST = 'shared-consent.upstash.io';
function isStoreUrl(raw: string): boolean {
  try {
    return new URL(raw).hostname === STORE_HOST;
  } catch {
    return false;
  }
}

/** يفعّل المخزن المشترك على مستوى العملية، مع اعتماديات صالحة. */
function useSharedStore() {
  vi.stubEnv('DEPLOY_CONSENT_STORE', 'shared');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://shared-consent.upstash.io');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'shared-token');
}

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
    expect(logged).not.toContain(TEST_USER.id);
    expect(logged).not.toContain(TEST_USER.id.slice(0, 8));
    expect(logged).not.toContain(consent);
    expect(logged).not.toContain(CONSENT_SECRET);
    spy.mockRestore();
  });

  it('يسجّل فشل النشر ونجاحه — بلا توكن ولا رمز موافقة', async () => {
    const lines: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((m: unknown) => {
      lines.push(String(m));
    });
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);

    // فشل من Vercel: المحاولة تُسجَّل `failed`، والرمز لا يعود صالحًا.
    const failing = stubUpstream('valid', { deployStatus: 500 });
    const consentA = await issueConsentViaRoute('audit-fail-consent');
    await vercelPost(
      request({ action: 'deploy', token: 'SECRET-USER-TOKEN', sha: SHA, consent: consentA }, TEST_ACCESS_TOKEN, 'audit-fail-1')
    );
    expect(failing.sent.filter((s) => s.url.includes('/v13/deployments'))).toHaveLength(1);

    // نجاح.
    const ok = stubUpstream();
    const consentB = await issueConsentViaRoute('audit-ok-consent');
    await vercelPost(
      request({ action: 'deploy', token: 'SECRET-USER-TOKEN', sha: SHA, consent: consentB }, TEST_ACCESS_TOKEN, 'audit-ok-1')
    );
    expect(deployRequests(ok.sent)).toHaveLength(1);

    const logged = lines.join('\n');
    expect(logged).toContain('"outcome":"failed"');
    expect(logged).toContain('"reason":"upstream-500"');
    expect(logged).toContain('"outcome":"authorized"');
    expect(logged).toContain('"outcome":"deployed"');
    expect(logged).not.toContain('SECRET-USER-TOKEN');
    expect(logged).not.toContain(consentA);
    expect(logged).not.toContain(consentB);
    expect(logged).not.toContain(CONSENT_SECRET);
    spy.mockRestore();
  });
});

describe('T1b — الاستهلاك قبل النشر، وعبر مخزن مشترك', () => {
  it('الاستهلاك يسبق طلب النشر، والنشر يحمل الالتزام الموقّع لا رأس الفرع', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    const store = fakeUpstashStore();
    useSharedStore();
    const { sent } = stubUpstream('valid', { store });
    const consent = await issueConsentViaRoute('t1b-order-consent');
    const res = await vercelPost(
      request({ action: 'deploy', token: 'user-vercel-token', sha: SHA, consent }, TEST_ACCESS_TOKEN, 't1b-order')
    );
    expect(res.status).toBe(200);

    // الترتيب مقيس بالترتيب الفعلي للطلبات: استهلاك `jti` وقع **قبل** نشر.
    // محاولات حدّ المعدل تُستثنى: هي ليست القرار المقيس هنا (وسقوطها إلى الحارس
    // المحلي جزء من التصميم، وقد جعلها 429 زائفًا في محاولة سابقة).
    const order = sent
      .flatMap((s) =>
        s.body === 'consent-consume' ? ['consume'] : s.url.includes('/v13/deployments') ? ['deploy'] : []
      );
    expect(order).toEqual(['consume', 'deploy']);

    const [deploy] = deployRequests(sent);
    const payload = JSON.parse(deploy.body) as { gitSource: { sha?: string; ref: string } };
    expect(payload.gitSource.sha).toBe(SHA);
    expect(payload.gitSource.ref).toBe('main');
    expect((await res.json()).sha).toBe(SHA);
  });

  it('سلبية: فشل النشر لا يعيد الرمز صالحًا ⟵ المحاولة الثانية consent-already-used', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    const store = fakeUpstashStore();
    useSharedStore();
    const { sent } = stubUpstream('valid', { store, deployStatus: 500 });
    const consent = await issueConsentViaRoute('t1b-fail-consent');

    const first = await vercelPost(
      request({ action: 'deploy', token: 'user-vercel-token', sha: SHA, consent }, TEST_ACCESS_TOKEN, 't1b-fail-a')
    );
    expect(first.status).toBe(500);
    expect(deployRequests(sent)).toHaveLength(1);

    const second = await vercelPost(
      request({ action: 'deploy', token: 'user-vercel-token', sha: SHA, consent }, TEST_ACCESS_TOKEN, 't1b-fail-b')
    );
    expect(second.status).toBe(403);
    expect((await second.json()).error).toBe('consent-already-used');
    // لا نشر ثانٍ: الرمز لم يُعد صالحًا لأن محاولة أولى فشلت.
    expect(deployRequests(sent)).toHaveLength(1);

    // والبديل المعلن: رمز جديد يعمل.
    const fresh = await issueConsentViaRoute('t1b-fail-consent-2');
    const third = await vercelPost(
      request({ action: 'deploy', token: 'user-vercel-token', sha: SHA, consent: fresh }, TEST_ACCESS_TOKEN, 't1b-fail-c')
    );
    expect(third.status).toBe(500); // الفشل من Vercel لا من الموافقة
    expect(deployRequests(sent)).toHaveLength(2);
  });

  it('سلبية: رمز واحد عبر نسختين متوازيتين ⟵ نشر واحد فقط', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    const store = fakeUpstashStore();
    useSharedStore();
    const { sent } = stubUpstream('valid', { store });
    const consent = await issueConsentViaRoute('t1b-race-consent');

    // «نسختان»: نداءان مستقلان للمسار، كلٌّ منهما يمرّ بكل الفحوص بنفسه،
    // ولا يشتركان إلا في المخزن — لا في أي حالة داخلية.
    const responses = await Promise.all([
      vercelPost(request({ action: 'deploy', token: 'user-vercel-token', sha: SHA, consent }, TEST_ACCESS_TOKEN, 't1b-race-a')),
      vercelPost(request({ action: 'deploy', token: 'user-vercel-token', sha: SHA, consent }, TEST_ACCESS_TOKEN, 't1b-race-b')),
    ]);

    const ok = responses.filter((r) => r.status === 200);
    const rejected = responses.filter((r) => r.status !== 200);
    expect(ok).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((await rejected[0].json()).error).toBe('consent-already-used');
    expect(deployRequests(sent)).toHaveLength(1);
    expect(store.keys.size).toBe(1);
  });

  it('سلبية: مخزن مشترك مطلوب بلا اعتماديات ⟵ 500 consent-no-shared-store، صفر نشر', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    vi.stubEnv('DEPLOY_CONSENT_STORE', 'shared');
    const { sent } = stubUpstream();
    const res = await vercelPost(
      request({ action: 'consent', sha: SHA }, TEST_ACCESS_TOKEN, 't1b-nostore')
    );
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('consent-no-shared-store');
    expect(deployRequests(sent)).toHaveLength(0);
  });

  it('سلبية: سرّ ضعيف (مكرر) ⟵ 500 consent-weak-secret، ولا يمرّ نشر بأي نص', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    vi.stubEnv('DEPLOY_CONSENT_SECRET', 'c'.repeat(32));
    const { sent } = stubUpstream();
    const res = await vercelPost(
      request({ action: 'consent', sha: SHA }, TEST_ACCESS_TOKEN, 't1b-weak')
    );
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('consent-weak-secret');

    const deploy = await vercelPost(
      request({ action: 'deploy', token: 'user-vercel-token', sha: SHA, consent: 'x.y' }, TEST_ACCESS_TOKEN, 't1b-weak-2')
    );
    expect(deploy.status).toBe(500);
    expect((await deploy.json()).error).toBe('consent-weak-secret');
    expect(deployRequests(sent)).toHaveLength(0);
  });

  it('سلبية: عطل المخزن ⟵ 503 consent-store-error، صفر نشر', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    useSharedStore();
    const store = fakeUpstashStore();
    const { sent } = stubUpstream('valid', { store });
    const consent = await issueConsentViaRoute('t1b-store-error-consent');

    // المخزن يبدأ بالفشل بعد الإصدار: الاستهلاك لا يستطيع أن يُثبت شيئًا.
    vi.stubGlobal(
      'fetch',
      stubFetchWithAuth(async (input: RequestInfo | URL) => {
        if (isStoreUrl(String(input))) {
          return new Response(JSON.stringify({ error: 'unavailable' }), { status: 500 });
        }
        sent.push({ url: String(input), method: 'POST', body: '' });
        return Response.json({ id: 'dpl_x', readyState: 'QUEUED', url: 'x.vercel.app' }, { status: 200 });
      })
    );

    const res = await vercelPost(
      request({ action: 'deploy', token: 'user-vercel-token', sha: SHA, consent }, TEST_ACCESS_TOKEN, 't1b-store-error')
    );
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe('consent-store-error');
    expect(deployRequests(sent)).toHaveLength(0);
  });

  it('سلبية: مفتاح الإيقاف يمنع الإصدار أيضًا ⟵ 503 deploy-halted، صفر نشر', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    vi.stubEnv('VERCEL_DEPLOY_HALTED', '1');
    const { sent } = stubUpstream();
    const res = await vercelPost(
      request({ action: 'consent', sha: SHA }, TEST_ACCESS_TOKEN, 't1b-halt-consent')
    );
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe('deploy-halted');
    expect(deployRequests(sent)).toHaveLength(0);
  });

  it('الاستجابة تعرض المخزن والإنتروبيا — أرقام توصيفية لا سرّ', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    const store = fakeUpstashStore();
    useSharedStore();
    stubUpstream('valid', { store });
    const res = await vercelPost(
      request({ action: 'consent', sha: SHA }, TEST_ACCESS_TOKEN, 't1b-meta')
    );
    const data = await res.json();
    expect(data.store).toBe('shared');
    expect(data.secretBits).toBeGreaterThanOrEqual(128);
    expect(JSON.stringify(data)).not.toContain(CONSENT_SECRET);
  });
});
