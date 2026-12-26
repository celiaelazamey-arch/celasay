import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { PROVIDER_ENDPOINTS } from '@/lib/models';
import { checkCookieSameOrigin, checkLoginOrigin } from '@/lib/csrfGuard';
import { EXPECTED_LABEL, PROVIDERS, buildHeaders } from '../tools/stage1Probe.mjs';

/**
 * الحرّاس لم يُمسّوا. هذا الملف يُثبت أن **الأداة** تمرّ من الحرّاس القائمين:
 *
 * 1. `/api/agent` يستدعي `checkCookieSameOrigin` (سطر 486 في المسار)، وهذا
 *    الحارس يرى الكوكي فيرفض أي طلب بلا `Origin` — أي أن غياب الترويسة كان
 *    سيُسقط أول نداء بـ`csrf-missing-origin-with-cookie-session` (403).
 *    فإرسال `origin` ليس تجميلًا بل شرط عمل.
 * 2. الأصل الأجنبي يبقى مرفوضًا: لم نُضعف الحارس لنمرّ.
 * 3. جدول الوسوم المتوقّعة مرآة لـ`PROVIDER_ENDPOINTS`؛ لو تغيّر موديل الخدمة
 *    انحرف الجدول وفشل هذا الاختبار، بدل أن تصير المطابقة الصارمة كذبًا صامتًا.
 */

const BASE = 'https://celasay.vercel.app';
const AUTH_COOKIE = 'sb-celasay-auth-token=probe-value';

/** طلب كما يُرسله المتصفح بعد الدخول: كوكي جلسة + ترويسات الأداة. */
function agentRequest(origin?: string, cookie = AUTH_COOKIE): NextRequest {
  const headers = new Headers({ 'content-type': 'application/json', cookie });
  if (origin) headers.set('origin', origin);
  return new NextRequest(`${BASE}/api/agent`, { method: 'POST', headers });
}

function probeJar(cookie = AUTH_COOKIE) {
  return { size: () => 1, header: () => cookie };
}

describe('ترويسة Origin — شرط عبور /api/agent', () => {
  it('الترويسة التي تبنيها الأداة تساوي الأصل المطلوب', () => {
    expect(buildHeaders(BASE, probeJar()).origin).toBe(BASE);
    expect(buildHeaders(`${BASE}/`, probeJar()).origin).toBe(BASE);
  });

  it('طلب بكوكي + ترويسة الأداة ⇒ لا 403', () => {
    const headers = buildHeaders(BASE, probeJar());
    const req = agentRequest(String(headers.origin), String(headers.cookie));
    expect(checkCookieSameOrigin(req)).toEqual({ ok: true });
  });

  it('ويُثبت السبب: نفس الطلب بلا Origin يُرفض', () => {
    const verdict = checkCookieSameOrigin(agentRequest(undefined));
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toBe('missing-origin-with-cookie-session');
  });

  it('أصل أجنبي يبقى مرفوضًا — الحارس لم يُخفَّف', () => {
    const verdict = checkCookieSameOrigin(agentRequest('https://evil.example'));
    expect(verdict.ok).toBe(false);
  });

  it('مسار الدخول يقبل نفس الأصل ويرفض الأجنبي', () => {
    const same = new NextRequest(`${BASE}/api/auth/signin`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: BASE },
    });
    expect(checkLoginOrigin(same)).toEqual({ ok: true });

    const foreign = new NextRequest(`${BASE}/api/auth/signin`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    });
    expect(checkLoginOrigin(foreign).ok).toBe(false);
  });
});

describe('جدول الوسوم المتوقّعة مرآة للمصدر', () => {
  type Provider = 'openai' | 'gemini' | 'openrouter';
  const KEYS = PROVIDERS as Provider[];
  const labels = EXPECTED_LABEL as Record<Provider, string>;

  it.each(KEYS)('وسم %s يساوي defaultModel في models.ts', (provider) => {
    expect(labels[provider]).toBe(PROVIDER_ENDPOINTS[provider].defaultModel);
  });

  it('لكل مزوّد وسم غير فارغ، والوسوم ليست كلها متطابقة', () => {
    const values = KEYS.map((p) => labels[p]);
    expect(values.every((v) => typeof v === 'string' && v.length > 0)).toBe(true);
    expect(new Set(values).size).toBeGreaterThanOrEqual(2);
  });
});
