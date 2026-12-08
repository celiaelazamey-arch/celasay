import { beforeEach, describe, expect, it } from 'vitest';

import {
  CONSENT_TTL_MS,
  DEPLOY_ENV,
  isDeployHalted,
  issueConsent,
  resetConsentStore,
  verifyAndConsume,
} from '@/lib/deployConsent';

/**
 * موافقة النشر: يصدرها الخادم، مربوطة بهوية وبيئة والتزام، أحادية الاستخدام،
 * قصيرة العمر، ورفض افتراضي عند غياب التحقق.
 *
 * الاختبارات تصنّف نفسها: **سلبية** (يجب أن تُرفض، والسبب مُسمّى) و**إيجابية**
 * (يجب أن تُقبل). وسبب الرفض يُقاس بالاسم لا بـ«فشل ما».
 */

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const SHA = 'a'.repeat(40);
const OTHER_SHA = 'b'.repeat(40);

const env = (over: Record<string, string | undefined> = {}) => ({
  DEPLOY_CONSENT_SECRET: 'k'.repeat(32),
  ...over,
});

beforeEach(() => resetConsentStore());

describe('رفض افتراضي', () => {
  it('سلبية: بلا سرّ ⟵ لا إصدار', () => {
    const r = issueConsent({ sub: USER, sha: SHA }, {});
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.reason).toBe('no-secret');
  });

  it('سلبية: سرّ قصير لا يُقبل (لا «تحقق ضعيف»)', () => {
    const r = issueConsent({ sub: USER, sha: SHA }, { DEPLOY_CONSENT_SECRET: 'short' });
    expect(r.ok).toBe(false);
  });

  it('سلبية: بلا سرّ ⟵ التحقق يرفض أي رمز', () => {
    const r = verifyAndConsume({ token: 'a.b', sub: USER, sha: SHA }, {});
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.reason).toBe('no-secret');
  });
});

describe('مفتاح الإيقاف يمنع من جهة الخادم', () => {
  it('سلبية: الإيقاف مفعّل ⟵ لا إصدار', () => {
    const r = issueConsent({ sub: USER, sha: SHA }, env({ VERCEL_DEPLOY_HALTED: '1' }));
    expect(r.ok === false && r.reason).toBe('kill-switch');
  });

  it('سلبية: رمز صالح صدر قبل الإيقاف ⟵ يرفض بعد تفعيله', () => {
    const issued = issueConsent({ sub: USER, sha: SHA }, env());
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    const r = verifyAndConsume(
      { token: issued.token, sub: USER, sha: SHA },
      env({ VERCEL_DEPLOY_HALTED: 'true' })
    );
    expect(r.ok === false && r.reason).toBe('kill-switch');
  });

  it('isDeployHalted يقرأ الصيغ المعروفة فقط', () => {
    for (const v of ['1', 'true', 'YES', ' yes ']) expect(isDeployHalted({ VERCEL_DEPLOY_HALTED: v })).toBe(true);
    for (const v of ['', '0', 'false', 'no', 'off', undefined]) expect(isDeployHalted({ VERCEL_DEPLOY_HALTED: v })).toBe(false);
  });
});

describe('التوقيع والربط', () => {
  it('إيجابية: رمز صادر لمستخدمه ولنفس SHA ⟵ يُقبل ويحمل الحمولة', () => {
    const issued = issueConsent({ sub: USER, sha: SHA }, env());
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    const r = verifyAndConsume({ token: issued.token, sub: USER, sha: SHA }, env());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.payload).toMatchObject({ sub: USER, env: DEPLOY_ENV, sha: SHA });
    expect(r.payload.exp - Date.now()).toBeLessThanOrEqual(CONSENT_TTL_MS);
  });

  it('سلبية: توقيع مُلحق مزيّف ⟵ bad-signature', () => {
    const issued = issueConsent({ sub: USER, sha: SHA }, env());
    if (!issued.ok) throw new Error('setup');
    const [body] = issued.token.split('.');
    const r = verifyAndConsume({ token: `${body}.forged`, sub: USER, sha: SHA }, env());
    expect(r.ok === false && r.reason).toBe('bad-signature');
  });

  it('سلبية: حمولة معدّلة (SHA مختلف) بلا إعادة توقيع ⟵ bad-signature', () => {
    const issued = issueConsent({ sub: USER, sha: SHA }, env());
    if (!issued.ok) throw new Error('setup');
    const [, sig] = issued.token.split('.');
    const payload = { sub: USER, env: DEPLOY_ENV, sha: OTHER_SHA, exp: Date.now() + 60_000, jti: 'x' };
    const forged = `${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${sig}`;
    const r = verifyAndConsume({ token: forged, sub: USER, sha: OTHER_SHA }, env());
    expect(r.ok === false && r.reason).toBe('bad-signature');
  });

  it('سلبية: رمز مستخدم آخر ⟵ wrong-user (لا يُستهلك)', () => {
    const issued = issueConsent({ sub: USER, sha: SHA }, env());
    if (!issued.ok) throw new Error('setup');
    const r = verifyAndConsume({ token: issued.token, sub: OTHER, sha: SHA }, env());
    expect(r.ok === false && r.reason).toBe('wrong-user');
    // لم يُحرق: صاحبه يستطيع استخدامه بعده
    const own = verifyAndConsume({ token: issued.token, sub: USER, sha: SHA }, env());
    expect(own.ok).toBe(true);
  });

  it('سلبية: رمز لالتزام آخر ⟵ wrong-sha', () => {
    const issued = issueConsent({ sub: USER, sha: SHA }, env());
    if (!issued.ok) throw new Error('setup');
    const r = verifyAndConsume({ token: issued.token, sub: USER, sha: OTHER_SHA }, env());
    expect(r.ok === false && r.reason).toBe('wrong-sha');
  });

  it('سلبية: منتهي الصلاحية ⟵ expired', () => {
    const past = Date.now() - 1;
    const issued = issueConsent({ sub: USER, sha: SHA, now: past - CONSENT_TTL_MS }, env());
    if (!issued.ok) throw new Error('setup');
    const r = verifyAndConsume({ token: issued.token, sub: USER, sha: SHA }, env());
    expect(r.ok === false && r.reason).toBe('expired');
  });

  it('سلبية: صيغة تالفة ⟵ malformed', () => {
    for (const bad of ['', 'nodot', 'a.b', '....', 'x.y.z']) {
      const r = verifyAndConsume({ token: bad, sub: USER, sha: SHA }, env());
      expect(r.ok).toBe(false);
      expect(r.ok === false && r.reason).toBe('malformed');
    }
  });
});

describe('أحادي الاستخدام', () => {
  it('سلبية: إعادة استخدام نفس الرمز ⟵ already-used', () => {
    const issued = issueConsent({ sub: USER, sha: SHA }, env());
    if (!issued.ok) throw new Error('setup');
    expect(verifyAndConsume({ token: issued.token, sub: USER, sha: SHA }, env()).ok).toBe(true);
    const again = verifyAndConsume({ token: issued.token, sub: USER, sha: SHA }, env());
    expect(again.ok === false && again.reason).toBe('already-used');
  });

  it('إيجابية: رمزان منفصلان لنفس الغرض ⟵ كلاهما يعمل مرة واحدة', () => {
    const a = issueConsent({ sub: USER, sha: SHA }, env());
    const b = issueConsent({ sub: USER, sha: SHA }, env());
    if (!a.ok || !b.ok) throw new Error('setup');
    expect(verifyAndConsume({ token: a.token, sub: USER, sha: SHA }, env()).ok).toBe(true);
    expect(verifyAndConsume({ token: b.token, sub: USER, sha: SHA }, env()).ok).toBe(true);
  });
});
