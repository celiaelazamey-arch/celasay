import { describe, it, expect } from 'vitest';
import { NextRequest } from 'next/server';
import { checkSameOrigin } from '../src/lib/csrfGuard';

function req(headers: Record<string, string> = {}, url = 'https://celasay.app/api/supabase/purge') {
  return new NextRequest(url, { method: 'POST', headers });
}

describe('checkSameOrigin — الحارس الثلاثي', () => {
  it('يقبل أصلًا مطابقًا لأصل الطلب', () => {
    expect(checkSameOrigin(req({ origin: 'https://celasay.app' }), { cookieSession: true })).toEqual({
      ok: true,
    });
  });

  it('يرفض أصلًا أجنبيًّا ولو كان الطلب موثّقًا', () => {
    // هذا هو الاختبار الذي يطلبه التخطيط: origin: https://evil.example ⇒ 403.
    expect(
      checkSameOrigin(req({ origin: 'https://evil.example' }), { cookieSession: false })
    ).toEqual({ ok: false, reason: 'origin-mismatch' });
  });

  it('يرفض أصلًا مختلفًا في المنفذ أو البروتوكول', () => {
    expect(
      checkSameOrigin(req({ origin: 'http://celasay.app' }), { cookieSession: true })
    ).toEqual({ ok: false, reason: 'origin-mismatch' });
    expect(
      checkSameOrigin(req({ origin: 'https://celasay.app:8443' }), { cookieSession: true })
    ).toEqual({ ok: false, reason: 'origin-mismatch' });
  });

  it('يقبل أصلًا في القائمة المسموحة (نطاق الإنتاج)', () => {
    expect(
      checkSameOrigin(req({ origin: 'https://celasay.vercel.app' }), {
        cookieSession: true,
        allowedOrigins: ['https://celasay.vercel.app'],
      })
    ).toEqual({ ok: true });
  });

  it('يستعمل Referer عند غياب Origin', () => {
    expect(
      checkSameOrigin(req({ referer: 'https://celasay.app/settings' }), { cookieSession: true })
    ).toEqual({ ok: true });
  });

  it('يرفض Referer أجنبيًّا', () => {
    expect(
      checkSameOrigin(req({ referer: 'https://evil.example/x' }), { cookieSession: true })
    ).toEqual({ ok: false, reason: 'origin-mismatch' });
  });

  it('يرفض طلبًا بلا أصل ولا مُحيل إذا كانت الجلسة بكوكي', () => {
    expect(checkSameOrigin(req(), { cookieSession: true })).toEqual({
      ok: false,
      reason: 'missing-origin-with-cookie-session',
    });
  });

  it('يقبل طلبًا بلا أصل إذا كان محميًّا بتوكن Authorization', () => {
    // لا خطر CSRF على توكن يرسله العميل صراحةً؛ رفضه كان سيكسر كل عميل برمجي.
    expect(checkSameOrigin(req(), { cookieSession: false })).toEqual({ ok: true });
  });

  it('لا يعتبر أصلًا غير صالح شكلًا مطابقًا', () => {
    expect(
      checkSameOrigin(req({ origin: 'not a url' }), { cookieSession: false })
    ).toEqual({ ok: false, reason: 'origin-mismatch' });
  });
});
