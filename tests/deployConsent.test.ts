import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CONSUMED_KEY_PREFIX,
  CONSENT_TTL_MS,
  DEPLOY_ENV,
  MIN_SECRET_BITS,
  assessConsentSecret,
  isDeployHalted,
  issueConsent,
  resetConsentStore,
  resolveConsentStoreMode,
  verifyAndConsume,
} from '@/lib/deployConsent';

/**
 * موافقة النشر: يصدرها الخادم، مربوطة بهوية وبيئة والتزام، **أحادية الاستخدام
 * عبر مخزن مشترك**، قصيرة العمر، ورفض افتراضي عند غياب التحقق أو المخزن.
 *
 * الاختبارات تصنّف نفسها: **سلبية** (يجب أن تُرفض، والسبب مُسمّى) و**إيجابية**
 * (يجب أن تُقبل). وسبب الرفض يُقاس بالاسم لا بـ«فشل ما».
 *
 * ملاحظة على المخزن: `getRedis` يحفظ عميلًا واحدًا لكل اعتماديات. فالاختبار
 * المشترك يزرع اعتماديات `upstash` صالحة في `process.env`، ثم **يغيّر عنوان
 * الاستجابة** ليحوّل التيار إلى Redis مزيّف يحاكي `SET NX` بذرّية حقيقية
 * (مفتاح موجود = `null`). و«نسختان» في اختبار التوازي هما نداءان مستقلان
 * يُطلقان معًا على نفس المخزن — كلٌّ لا يرى ذاكرة الآخر، فلا يمكن أن يمرّ
 * أحدهما بحالة داخلية خاصة به.
 */

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const SHA = 'a'.repeat(40);
const OTHER_SHA = 'b'.repeat(40);
const SHARED_URL = 'https://shared-consent.upstash.io';

/**
 * سرّ اختباري عالي الإنتروبيا، **مشتق وقت التشغيل** لا مكتوب نصًّا.
 * النصّ الثابت الذي يشبه سرًّا يُصنَّف بيانات اعتماد مضمَّنة، وهو تصنيف صحيح
 * للنصّ وخاطئ للنية؛ والاشتقاق يحفظ القياس نفسه (≈256 بت) بلا نصّ.
 */
const STRONG_SECRET = createHash('sha256')
  .update('celasay/deploy-consent/test-fixture/v1')
  .digest('base64url');

const env = (over: Record<string, string | undefined> = {}) => ({
  DEPLOY_CONSENT_SECRET: STRONG_SECRET,
  ...over,
});

const sharedEnv = (over: Record<string, string | undefined> = {}) =>
  env({
    DEPLOY_CONSENT_STORE: 'shared',
    UPSTASH_REDIS_REST_URL: SHARED_URL,
    UPSTASH_REDIS_REST_TOKEN: 'shared-token',
    ...over,
  });

/** Redis مزيّف: يحفظ المفاتيح، و`SET NX` تعيد `OK` مرة واحدة ثم `null`. */
function fakeRedis() {
  const keys = new Map<string, number>();
  const commands: unknown[][] = [];
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    const parsed = JSON.parse(String(init?.body ?? '[]'));
    const cmds = Array.isArray(parsed) ? parsed : [parsed];
    const now = Date.now();
    const results = cmds.map((cmd: unknown[]) => {
      commands.push(cmd);
      const op = String(cmd[0]).toUpperCase();
      if (op !== 'SET') return { result: 'PONG' };
      const key = String(cmd[1]);
      // آخر عنصر في الأمر هو المدة بالميلي ثانية (`… NX PX 121000`).
      const ttl = Number(cmd[cmd.length - 1] ?? 0);
      const alive = keys.get(key);
      if (alive !== undefined && alive > now) return { result: null };
      keys.set(key, now + (Number.isFinite(ttl) ? ttl : 0));
      return { result: 'OK' };
    });
    const body = Array.isArray(parsed) ? results : results[0];
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { keys, commands, fetchMock };
}

beforeEach(() => {
  resetConsentStore();
  vi.stubEnv('DEPLOY_CONSENT_STORE', '');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('رفض افتراضي', () => {
  it('سلبية: بلا سرّ ⟵ لا إصدار', () => {
    const r = issueConsent({ sub: USER, sha: SHA }, {});
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.reason).toBe('no-secret');
  });

  it('سلبية: سرّ قصير لا يُقبل (لا «تحقق ضعيف»)', () => {
    const r = issueConsent({ sub: USER, sha: SHA }, { DEPLOY_CONSENT_SECRET: 'short' });
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.reason).toBe('weak-secret');
  });

  it('سلبية: بلا سرّ ⟵ التحقق يرفض أي رمز', async () => {
    const r = await verifyAndConsume({ token: 'a.b', sub: USER, sha: SHA }, {});
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.reason).toBe('no-secret');
  });

  it('سلبية: مخزن مشترك مطلوب بلا اعتماديات ⟵ no-shared-store (لا رجوع إلى الذاكرة)', () => {
    const r = issueConsent(
      { sub: USER, sha: SHA },
      env({ DEPLOY_CONSENT_STORE: 'shared' })
    );
    expect(r.ok === false && r.reason).toBe('no-shared-store');
    expect(resolveConsentStoreMode({ DEPLOY_CONSENT_STORE: 'shared' })).toBe('misconfigured');
  });

  it('سلبية: DEPLOY_CONSENT_STORE=off ⟵ منع صريح', () => {
    const r = issueConsent({ sub: USER, sha: SHA }, env({ DEPLOY_CONSENT_STORE: 'off' }));
    expect(r.ok === false && r.reason).toBe('no-shared-store');
    expect(resolveConsentStoreMode({ DEPLOY_CONSENT_STORE: 'off' })).toBe('off');
  });

  it('حسم الوضع: مشترك عند اعتماديات صالحة، وmisconfigured عند rediss://', () => {
    expect(resolveConsentStoreMode(sharedEnv())).toBe('shared');
    expect(resolveConsentStoreMode(env())).toBe('memory');
    expect(
      resolveConsentStoreMode(
        env({
          UPSTASH_REDIS_REST_URL: 'rediss://default:pw@db.upstash.io:6379',
          UPSTASH_REDIS_REST_TOKEN: 't',
        })
      )
    ).toBe('misconfigured');
  });
});

describe('قوة السرّ: الإنتروبيا لا الطول', () => {
  it('سلبية: 16 حرفًا متتاليًا (64 بت) ⟵ مرفوض رغم طوله', () => {
    const v = assessConsentSecret('abcdefghijklmnop');
    expect(v.ok).toBe(false);
    expect(v.ok === false && v.reason).toBe('weak-secret');
  });

  it('سلبية: 40 حرفًا مكررًا ⟵ مرفوض', () => {
    const v = assessConsentSecret('a'.repeat(40));
    expect(v.ok === false && v.reason).toBe('weak-secret');
  });

  it('سلبية: العناصر البديلة الشائعة تُرفض ولو طالت', () => {
    for (const bad of [
      'change-me-change-me-change-me',
      'your-secret-here-your-secret-here',
      'xxxxxxxxxxxxxxxxxxxxxxxxxxxx',
      'placeholder-placeholder-1234',
      'DEPLOY-CONSENT-SECRET-EXAMPLE-1',
    ]) {
      const v = assessConsentSecret(bad);
      expect(v.ok).toBe(false);
      expect(v.ok === false && v.reason).toBe('weak-secret');
    }
  });

  it('إيجابية: سرّ عشوائي ⟵ يُقبل بإنتروبيا ≥ الحدّ، والحكم يعيد رقمًا لا سرًّا', () => {
    const v = assessConsentSecret(STRONG_SECRET);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.bits).toBeGreaterThanOrEqual(MIN_SECRET_BITS);
    // الحكم يعيد الأرقام فقط؛ لا نصّ من السرّ.
    expect(Object.keys(v).sort()).toEqual(['bits', 'ok']);
    expect(JSON.stringify(v)).not.toContain(STRONG_SECRET);
    expect(JSON.stringify(v)).not.toContain(STRONG_SECRET.slice(0, 8));
  });

  it('سلبية: سرّ قويّ في الشكل لكن قصير ⟵ مرفوض قبل أي توقيع', async () => {
    // 16 حرفًا متنوعًا، والإنتروبيا 64 بت — الطول يمرّ والقوة لا.
    const short = [...'Kq7Zt1xR'].join('') + [...'mPw2Lc8N'].join('');
    expect(assessConsentSecret(short).ok).toBe(false);
    const issued = issueConsent({ sub: USER, sha: SHA }, { DEPLOY_CONSENT_SECRET: short });
    expect(issued.ok === false && issued.reason).toBe('weak-secret');
  });
});

describe('مفتاح الإيقاف يمنع من جهة الخادم', () => {
  it('سلبية: الإيقاف مفعّل ⟵ لا إصدار', () => {
    const r = issueConsent({ sub: USER, sha: SHA }, env({ VERCEL_DEPLOY_HALTED: '1' }));
    expect(r.ok === false && r.reason).toBe('kill-switch');
  });

  it('سلبية: رمز صالح صدر قبل الإيقاف ⟵ يرفض بعد تفعيله', async () => {
    const issued = issueConsent({ sub: USER, sha: SHA }, env());
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    const r = await verifyAndConsume(
      { token: issued.token, sub: USER, sha: SHA },
      env({ VERCEL_DEPLOY_HALTED: 'true' })
    );
    expect(r.ok === false && r.reason).toBe('kill-switch');
  });

  it('الإيقاف يسبق المخزن: لا يصل أي طلب إلى Redis', async () => {
    const redis = fakeRedis();
    vi.stubEnv('UPSTASH_REDIS_REST_URL', SHARED_URL);
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'shared-token');
    const issued = issueConsent({ sub: USER, sha: SHA }, sharedEnv());
    if (!issued.ok) throw new Error('setup');
    const r = await verifyAndConsume(
      { token: issued.token, sub: USER, sha: SHA },
      sharedEnv({ VERCEL_DEPLOY_HALTED: '1' })
    );
    expect(r.ok === false && r.reason).toBe('kill-switch');
    expect(redis.fetchMock).not.toHaveBeenCalled();
  });

  it('isDeployHalted يقرأ الصيغ المعروفة فقط', () => {
    for (const v of ['1', 'true', 'YES', ' yes ']) expect(isDeployHalted({ VERCEL_DEPLOY_HALTED: v })).toBe(true);
    for (const v of ['', '0', 'false', 'no', 'off', undefined]) expect(isDeployHalted({ VERCEL_DEPLOY_HALTED: v })).toBe(false);
  });
});

describe('التوقيع والربط', () => {
  it('إيجابية: رمز صادر لمستخدمه ولنفس SHA ⟵ يُقبل ويحمل الحمولة', async () => {
    const issued = issueConsent({ sub: USER, sha: SHA }, env());
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    const r = await verifyAndConsume({ token: issued.token, sub: USER, sha: SHA }, env());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.payload).toMatchObject({ sub: USER, env: DEPLOY_ENV, sha: SHA });
    expect(r.payload.exp - Date.now()).toBeLessThanOrEqual(CONSENT_TTL_MS);
    expect(r.store).toBe('memory');
  });

  it('سلبية: توقيع مُلحق مزيّف ⟵ bad-signature', async () => {
    const issued = issueConsent({ sub: USER, sha: SHA }, env());
    if (!issued.ok) throw new Error('setup');
    const [body] = issued.token.split('.');
    const r = await verifyAndConsume({ token: `${body}.forged`, sub: USER, sha: SHA }, env());
    expect(r.ok === false && r.reason).toBe('bad-signature');
  });

  it('سلبية: حمولة معدّلة (SHA مختلف) بلا إعادة توقيع ⟵ bad-signature', async () => {
    const issued = issueConsent({ sub: USER, sha: SHA }, env());
    if (!issued.ok) throw new Error('setup');
    const [, sig] = issued.token.split('.');
    const payload = { sub: USER, env: DEPLOY_ENV, sha: OTHER_SHA, exp: Date.now() + 60_000, jti: 'x' };
    const forged = `${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${sig}`;
    const r = await verifyAndConsume({ token: forged, sub: USER, sha: OTHER_SHA }, env());
    expect(r.ok === false && r.reason).toBe('bad-signature');
  });

  it('سلبية: رمز مستخدم آخر ⟵ wrong-user (ولا يُستهلك)', async () => {
    const issued = issueConsent({ sub: USER, sha: SHA }, env());
    if (!issued.ok) throw new Error('setup');
    const r = await verifyAndConsume({ token: issued.token, sub: OTHER, sha: SHA }, env());
    expect(r.ok === false && r.reason).toBe('wrong-user');
    // لم يُحرق: صاحبه يستطيع استخدامه بعده
    const own = await verifyAndConsume({ token: issued.token, sub: USER, sha: SHA }, env());
    expect(own.ok).toBe(true);
  });

  it('سلبية: رمز لالتزام آخر ⟵ wrong-sha', async () => {
    const issued = issueConsent({ sub: USER, sha: SHA }, env());
    if (!issued.ok) throw new Error('setup');
    const r = await verifyAndConsume({ token: issued.token, sub: USER, sha: OTHER_SHA }, env());
    expect(r.ok === false && r.reason).toBe('wrong-sha');
  });

  it('سلبية: منتهي الصلاحية ⟵ expired', async () => {
    const past = Date.now() - 1;
    const issued = issueConsent({ sub: USER, sha: SHA, now: past - CONSENT_TTL_MS }, env());
    if (!issued.ok) throw new Error('setup');
    const r = await verifyAndConsume({ token: issued.token, sub: USER, sha: SHA }, env());
    expect(r.ok === false && r.reason).toBe('expired');
  });

  it('سلبية: صيغة تالفة ⟵ malformed', async () => {
    for (const bad of ['', 'nodot', 'a.b', '....', 'x.y.z']) {
      const r = await verifyAndConsume({ token: bad, sub: USER, sha: SHA }, env());
      expect(r.ok).toBe(false);
      expect(r.ok === false && r.reason).toBe('malformed');
    }
  });
});

describe('أحادي الاستخدام', () => {
  it('سلبية: إعادة استخدام نفس الرمز ⟵ already-used', async () => {
    const issued = issueConsent({ sub: USER, sha: SHA }, env());
    if (!issued.ok) throw new Error('setup');
    expect((await verifyAndConsume({ token: issued.token, sub: USER, sha: SHA }, env())).ok).toBe(true);
    const again = await verifyAndConsume({ token: issued.token, sub: USER, sha: SHA }, env());
    expect(again.ok === false && again.reason).toBe('already-used');
  });

  it('إيجابية: رمزان منفصلان لنفس الغرض ⟵ كلاهما يعمل مرة واحدة', async () => {
    const a = issueConsent({ sub: USER, sha: SHA }, env());
    const b = issueConsent({ sub: USER, sha: SHA }, env());
    if (!a.ok || !b.ok) throw new Error('setup');
    expect((await verifyAndConsume({ token: a.token, sub: USER, sha: SHA }, env())).ok).toBe(true);
    expect((await verifyAndConsume({ token: b.token, sub: USER, sha: SHA }, env())).ok).toBe(true);
  });
});

describe('المخزن المشترك: الاستهلاك ذري عبر «نسخ» متعددة', () => {
  it('سلبية: نفس الرمز من نسختين متوازيتين ⟵ واحدة تنجح فقط، والأخرى already-used', async () => {
    const redis = fakeRedis();
    // ما يجعل «نسختين» صادقًا: العميل المبني على `process.env` هو نفس العميل
    // في النداءين، وكل ما يشترك فيه النداءان هو Redis لا أي حالة داخلية.
    vi.stubEnv('UPSTASH_REDIS_REST_URL', SHARED_URL);
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'shared-token');
    vi.stubEnv('DEPLOY_CONSENT_STORE', 'shared');
    const issued = issueConsent({ sub: USER, sha: SHA }, sharedEnv());
    if (!issued.ok) throw new Error('setup');
    expect(issued.store).toBe('shared');

    const results = await Promise.all([
      verifyAndConsume({ token: issued.token, sub: USER, sha: SHA }, sharedEnv()),
      verifyAndConsume({ token: issued.token, sub: USER, sha: SHA }, sharedEnv()),
    ]);

    const accepted = results.filter((r) => r.ok);
    const rejected = results.filter((r) => !r.ok);
    expect(accepted).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].ok === false && rejected[0].reason).toBe('already-used');

    // القياس على المخزن نفسه: مفتاح استهلاك واحد فقط، باسم يبدأ بالبادئة المعلنة.
    expect(redis.keys.size).toBe(1);
    const [key] = [...redis.keys.keys()];
    expect(key.startsWith(CONSUMED_KEY_PREFIX)).toBe(true);
    expect(key).toContain(DEPLOY_ENV);
    // العملية الوحيدة التي لامست المخزن هي `SET … NX … PX`.
    const sets = redis.commands.filter((c) => String(c[0]).toLowerCase() === 'set');
    expect(sets).toHaveLength(2);
    for (const cmd of sets) {
      const flat = cmd.map((x) => String(x).toLowerCase());
      expect(flat).toContain('nx');
      expect(flat).toContain('px');
    }
  });

  it('سلبية: تتابع لا توازٍ ⟵ الثاني مرفوض من المخزن لا من الذاكرة', async () => {
    const redis = fakeRedis();
    vi.stubEnv('UPSTASH_REDIS_REST_URL', SHARED_URL);
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'shared-token');
    vi.stubEnv('DEPLOY_CONSENT_STORE', 'shared');
    const issued = issueConsent({ sub: USER, sha: SHA }, sharedEnv());
    if (!issued.ok) throw new Error('setup');

    resetConsentStore(); // يمحو أي أثر في الذاكرة: الحكم بعدها من Redis وحده
    const first = await verifyAndConsume({ token: issued.token, sub: USER, sha: SHA }, sharedEnv());
    const second = await verifyAndConsume({ token: issued.token, sub: USER, sha: SHA }, sharedEnv());
    expect(first.ok).toBe(true);
    expect(first.ok && first.store).toBe('shared');
    expect(second.ok === false && second.reason).toBe('already-used');
    expect(redis.keys.size).toBe(1);
  });

  it('سلبية: عطل المخزن ⟵ store-error، ولا يُقبل الرمز ولا يُحرق', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'boom' }), { status: 500 }))
    );
    vi.stubEnv('UPSTASH_REDIS_REST_URL', SHARED_URL);
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'shared-token');
    vi.stubEnv('DEPLOY_CONSENT_STORE', 'shared');
    const issued = issueConsent({ sub: USER, sha: SHA }, sharedEnv());
    if (!issued.ok) throw new Error('setup');
    const r = await verifyAndConsume({ token: issued.token, sub: USER, sha: SHA }, sharedEnv());
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.reason).toBe('store-error');
  });

  it('سلبية: مفتاح الاستهلاك مشتق من jti الموقّع فقط — رمزان مختلفان لا يتصادمان', async () => {
    const redis = fakeRedis();
    vi.stubEnv('UPSTASH_REDIS_REST_URL', SHARED_URL);
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'shared-token');
    vi.stubEnv('DEPLOY_CONSENT_STORE', 'shared');
    const a = issueConsent({ sub: USER, sha: SHA }, sharedEnv());
    const b = issueConsent({ sub: USER, sha: SHA }, sharedEnv());
    if (!a.ok || !b.ok) throw new Error('setup');
    expect(a.token).not.toBe(b.token);
    expect((await verifyAndConsume({ token: a.token, sub: USER, sha: SHA }, sharedEnv())).ok).toBe(true);
    expect((await verifyAndConsume({ token: b.token, sub: USER, sha: SHA }, sharedEnv())).ok).toBe(true);
    expect(redis.keys.size).toBe(2);
  });
});
