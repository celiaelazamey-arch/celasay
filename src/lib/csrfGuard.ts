import type { NextRequest } from 'next/server';
import { hasSupabaseAuthCookie } from '@/lib/supabaseServerAuth';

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
 * 3. `Origin: null` ⟵ **يُرفض** إن كان الطلب محميًّا بكوكي جلسة. القيمة `null`
 *    هي ما يرسله المتصفح من سياق معزول (iframe بـsandbox، أو redirect من موقع
 *    خارجي، أو مستند `data:`)، فهي **ليست «لا أصل» بل أصل مجهول الهوية** لا
 *    يمكن مطابقته ولا الثقة به. والفرق عملي: قبولها مع كوكي يفتح باب طلب
 *    حذف من صفحة خارجية معزولة، وهو بالضبط ما وُجد هذا الحارس لمنعه.
 *    ومع توكن `Authorization` تُقبل، لأن المتصفح لا يرسل التوكنات تلقائيًا.
 * 4. كلاهما غائب ⟵ **يُرفض** إن كان الطلب محميًّا بكوكي جلسة، لأن الكوكي هو
 *    ما يجعل الطلب قابلًا للانتحال من موقع آخر. أما الطلبات المحمية بتوكن
 *    `Authorization` فلا تحمل خطر CSRF أصلًا (لا يرسلها المتصفح تلقائيًا)،
 *    ولهذا تُقبل بلا ترويسة أصل — وإلا انكسر كل عميل برمجي ومُشغّل اختبار.
 */
export type CsrfRejection =
  | 'origin-mismatch'
  | 'origin-null-with-cookie-session'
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

  // `Origin: null` يصل من سياق معزول (sandboxed iframe، مستند `data:`، أو
  // إعادة توجيه من موقع خارجي). ليس غيابًا للأصل، بل أصلًا مجهولًا؛ فلا
  // يُطابق ولا يُقبل عند وجود كوكي جلسة. القبول هنا يعني السماح لصفحة أجنبية
  // بتحريك طلب الحذف — وهو الثغرة نفسها التي بُني الحارس لإغلاقها.
  if (origin === 'null') {
    if (options.cookieSession) return { ok: false, reason: 'origin-null-with-cookie-session' };
    return { ok: true };
  }

  if (origin) {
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

/** Cookie-backed browser writes require same-origin; bearer-only clients do not. */
export function checkCookieSameOrigin(
  req: NextRequest
): { ok: true } | { ok: false; reason: CsrfRejection } {
  return checkSameOrigin(req, { cookieSession: hasSupabaseAuthCookie(req) });
}

/**
 * حارس **دخول-انتحال (login CSRF)** لمساري `/api/auth/signin` و`/api/auth/signup`.
 *
 * الفرق عن `checkCookieSameOrigin` مقصود، وكل فرع له سبب مقيس:
 *
 * 1. هذان المساران **يُنشئان** جلسة، فلا كوكي جلسة على الطلب ليفحصها الحارس
 *    العادي — ولذلك مرّ طلب من أصل أجنبي بلا اعتراض (القياس في
 *    `tests/loginCsrf.test.ts`: أصل `https://evil.example` كان يعيد 200 ويضع
 *    `Set-Cookie`). الأثر ليس تجميليًا: صفحة المهاجم تُدخل الضحية في **حساب
 *    المهاجم**، فتُكتب محادثات الضحية ومشاريعه وربط موصّلاته في مساحة المهاجم.
 * 2. `Origin: null` يُرفض هنا ولو لم يوجد كوكي جلسة: الطلب من سياق معزول
 *    (iframe بـsandbox أو مستند `data:`) لا يمكن مطابقته ولا الثقة به، وهو
 *    أصل «مجهول» لا «غائب». قبوله يعني السماح بإدخال قسري من صفحة أجنبية.
 * 3. غياب `Origin` و`Referer` معًا **يبقى مسموحًا**: عميل برمجي (curl، اختبار،
 *    تطبيق سطح مكتب) لا يرسل أصلًا ولا خطر انتحال فيه، وهذا هو نفس العقد
 *    المكتوب أعلى الملف — وإلا انكسر كل عميل غير متصفح.
 */
export function checkLoginOrigin(
  req: NextRequest
): { ok: true } | { ok: false; reason: CsrfRejection } {
  if (req.headers.get('origin') === 'null') {
    return { ok: false, reason: 'origin-null-with-cookie-session' };
  }
  return checkSameOrigin(req, { cookieSession: false });
}
