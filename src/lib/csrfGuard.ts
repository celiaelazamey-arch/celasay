import type { NextRequest } from 'next/server';

/**
 * حارس نفس-الأصل لطلبات التغيير الحسّاسة (مثل حذف كل بيانات المستخدم).
 *
 * لماذا لا يكفي `SameSite` وحده؟ لأن `SameSite=Lax` لا يحمي من طلب `POST`
 * من موقع آخر في متصفحات قديمة، ولأن الواجهة قد تُستدعى من عميل لا يحترم
 * الكوكيز إطلاقًا. الفحص هنا **صريح ولا يعتمد على سلوك المتصفح**.
 *
 * القاعدة ثلاثية، وكل فرع منها مقصود:
 * 1. `Origin` موجود ⟵ يجب أن يطابق أصل الطلب (scheme + host) أو قائمة مسموحة.
 * 2. `Origin` غائب و`Referer` موجود ⟵ يُفحص أصل الـ`Referer` بنفس القاعدة
 *    (بعض الوكلاء يحجب `Origin` فقط).
 * 3. كلاهما غائب ⟵ **يُرفض** إن كان الطلب محميًّا بكوكي جلسة، لأن الكوكي هو
 *    ما يجعل الطلب قابلًا للانتحال من موقع آخر. أما الطلبات المحمية بتوكن
 *    `Authorization` فلا تحمل خطر CSRF أصلًا (لا يرسلها المتصفح تلقائيًا)،
 *    ولهذا تُقبل بلا ترويسة أصل — وإلا انكسر كل عميل برمجي ومُشغّل اختبار.
 */
export type CsrfRejection =
  | 'origin-mismatch'
  | 'missing-origin-with-cookie-session';

export interface CsrfOptions {
  /** هل الطلب محمي بكوكي جلسة HttpOnly؟ (أخطر حالة للانتحال) */
  cookieSession: boolean;
  /** أصول إضافية مسموحة (مثل النطاق المخصّص للإنتاج). */
  allowedOrigins?: string[];
}

function originOf(value: string): string | null {
  try {
    const url = new URL(value);
    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}

export function checkSameOrigin(
  req: NextRequest,
  options: CsrfOptions
): { ok: true } | { ok: false; reason: CsrfRejection } {
  const allowed = new Set<string>([req.nextUrl.origin, ...(options.allowedOrigins ?? [])]);

  const origin = req.headers.get('origin');
  if (origin && origin !== 'null') {
    const parsed = originOf(origin);
    if (parsed && allowed.has(parsed)) return { ok: true };
    return { ok: false, reason: 'origin-mismatch' };
  }

  const referer = req.headers.get('referer');
  if (referer) {
    const parsed = originOf(referer);
    if (parsed && allowed.has(parsed)) return { ok: true };
    return { ok: false, reason: 'origin-mismatch' };
  }

  // لا أصل ولا مُحيل. الحكم يعتمد على نوع الاعتماد:
  if (options.cookieSession) return { ok: false, reason: 'missing-origin-with-cookie-session' };
  return { ok: true };
}
