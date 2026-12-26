export type AuthenticatorLevel = 'aal1' | 'aal2' | null | (string & {});

/** A verified TOTP factor opts this user's protected API requests into AAL2. */
export function requiresAal2(currentLevel: AuthenticatorLevel, hasVerifiedFactor: boolean): boolean {
  return hasVerifiedFactor && currentLevel !== 'aal2';
}

/**
 * سياسة AAL2 — **بلا إعفاء هويات** (أُزيل استثناء staging في 2026-12-25).
 *
 * ما كان: استثناء واحد يعفي هويات `ADMIN_USER_IDS` من العامل الثاني على كل
 * المسارات، ويعفي `/api/vercel` للجميع. القياس الذي أوجب الإزالة: أعلى حساب
 * صلاحية وأخطر مسار كتابة (النشر) كانا يُكتفيان بكلمة المرور وحدها — أي أن
 * العامل الثاني كان محذوفًا بالضبط عند النقطة التي يحتاجها أكثر، ومَن سرق
 * كلمة مرور المالك لا يحتاج رمز TOTP للوصول إلى مسار النشر.
 *
 * ما بقي معفى — **مبرر دائم مكتوب** لا مؤقت، ومثبَّت في `SECURITY.md`:
 * `/api/health` و`/api/health/subsystems`. كلاهما **قراءة فقط**، وهما السطحان
 * اللذان يحتاجهما المشغّل حين تكون MFA نفسها هي المعطوبة (قرار: هل العطل في
 * العامل الثاني أم في الخدمة؟). لا كتابة ولا بيانات مستخدم فيهما؛ تفاصيل
 * التقرير محصورة بمشرف عبر `ADMIN_USER_IDS` **داخل المسار نفسه**، لا بهذا
 * الحارس. ولذلك لا تعود الدالة تقرأ الهوية إطلاقًا: السياسة صارت خاصة
 * بالمسار وحده، والقاعدة أضيق من أي قائمة أسماء.
 *
 * باب الطوارئ لم يُمَس: `MFA_FEATURE_DISABLED=1` أو مفتاح Upstash
 * (`celasay:mfa:disabled` بـTTL ≤ ساعتين) يعطّل الفرض كله بلا نشر جديد،
 * فالمشرف الذي فقد جهازه يعود إلى AAL1 مؤقتًا بلا تدخّل خارجي.
 */
const READ_ONLY_EXEMPT_PATHS: ReadonlySet<string> = new Set([
  '/api/health',
  '/api/health/subsystems',
]);

export function shouldEnforceAal2(pathname: string): boolean {
  return !READ_ONLY_EXEMPT_PATHS.has(pathname);
}

export function aalFromAccessToken(token: string | null | undefined): AuthenticatorLevel {
  if (!token) return null;
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1] || '', 'base64url').toString('utf8')) as { aal?: unknown };
    return typeof payload.aal === 'string' ? payload.aal : null;
  } catch {
    return null;
  }
}

/**
 * عمر المصادقة الأصلي — لا عمر الرمز.
 *
 * `getSession()` قراءة محلية من الكوكي بلا تحقّق توقيع، لذلك لا يُبنى قرار
 * أمني على `aal` وحدها: رمز منتهٍ لكنه مقبول شكليًا قد يُعلن `aal2`.

 * المصدر الموثوق هو `getUser()` (تحقّق شبكي) وما يحمله من `last_sign_in_at`.
 * القاعدة المطبَّقة هي قاعدة NIST 800-63B: خطوة إضافية مطلوبة عند إعادة
 * المصادقة بعد `RECENT_AUTH_WINDOW_MS` من آخر دخول فعلي.
 */
export const RECENT_AUTH_WINDOW_MS = 15 * 60_000;

export function isRecentAuthentication(
  lastSignInAt: string | null | undefined,
  now: number = Date.now(),
  windowMs: number = RECENT_AUTH_WINDOW_MS
): boolean {
  if (!lastSignInAt) return false;
  const at = Date.parse(lastSignInAt);
  if (!Number.isFinite(at)) return false;
  const age = now - at;
  // A timestamp far in the future is not proof of a recent login; it is a
  // malformed claim, and treating it as recent would open the window forever.
  if (age < -60_000) return false;
  return age <= windowMs;
}

export function isTotpCode(value: unknown): value is string {
  return typeof value === 'string' && /^\d{6}$/.test(value);
}

export function isRecoveryCode(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length >= 8 && value.trim().length <= 64;
}

/**
 * طرق الدخول المفعّلة في هذا التطبيق — قائمة سماح صريحة، لا كل ما يعرفه SDK.
 *
 * المصدر ليس SDK بل الكود: `signInWithPassword` في `/api/auth/signin`، و
 * `OAUTH_PROVIDERS = ['github', 'google']` في `supabaseBrowserAuth.ts`، وصفر
 * استخدام لـ`signInWithOtp` أو `signInAnonymously` أو `web3`.
 *
 * السبب: SDK يعلن 13 طريقة (`AMRMethods`)، منها `anonymous` و`web3`. قبولها
 * يعني أن أي طريقة تُفعَّل لاحقًا في مشروع Supabase تصبح تلقائيًا «مصادقة
 * حديثة كافية لربط عامل جديد». هذا قرار يجب أن يكون صريحًا لا ضمنيًّا.
 * إضافة طريقة هنا قرار واعٍ، ويُرفَق بتفعيلها في المشروع.
 */
export const ALLOWED_AMR_METHODS: readonly string[] = ['password', 'oauth'];

/**
 * حداثة المصادقة **مربوطة بالجلسة**، لا بالمستخدم.
 *
 * `last_sign_in_at` خاصية المستخدم: لو دخل المالك من هاتفه قبل دقيقة، فإن جلسة
 * قديمة مسروقة على جهاز آخر تمرّ فحص «الخمس عشرة دقيقة». الاختبار الآتي في
 * mfaHardening يوثّق هذا الفرق صراحةً.
 *
 * المصدر الصحيح هو مطالبة `amr` في رمز الوصول **نفسه** — لكل مدخل طابع زمني
 * (UNIX seconds) يسجّله Auth عند المصادقة الفعلية لتلك الجلسة. الرمز الذي نقرأ
 * منه هو نفسه الذي تحقّقت منه `getUser()`، فالمستوى والحداثة والتوقيع من مصدر
 * واحد.
 */
export interface AmrEntry {
  timestamp: number;
}

/** يقرأ `amr` من حِمل الرمز. يقبل الشكلين: RFC-8176 نصًّا، أو كائنات بطوابع. */
export function amrFromAccessToken(
  token: string | null | undefined
): AmrEntry[] | string[] | null {
  if (!token) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(token.split('.')[1] || '', 'base64url').toString('utf8')
    ) as { amr?: unknown };
    if (!Array.isArray(payload.amr)) return null;
    return payload.amr as AmrEntry[] | string[];
  } catch {
    return null;
  }
}

/**
 * أحدث طابع مصادقة داخل هذا الرمز — وحدها، لا شيئًا من المستخدم.
 *
 * ترجع `null` إذا كان `amr` نصيًّا بلا طوابع: عندئذ لا يمكن إثبات الحداثة،
 * والغياب يُعامل كـ«غير حديث» (fail-closed) لا كـ«حديث».
 */
export function sessionAuthTime(token: string | null | undefined): number | null {
  const amr = amrFromAccessToken(token);
  if (!Array.isArray(amr) || amr.length === 0) return null;
  const stamps = amr
    .map((entry) => {
      if (entry && typeof entry === 'object' && 'timestamp' in entry) {
        const t = Number((entry as AmrEntry).timestamp);
        return Number.isFinite(t) ? t : null;
      }
      return null;
    })
    .filter((t): t is number => t !== null);
  if (stamps.length === 0) return null;
  return Math.max(...stamps);
}

/**
 * أحدث مدخل **مسموح** في `amr`. مدخل غير مسموح لا يُحتسب، ولو كان أحدث:
 * جلسة دخلت بـ`anonymous` قبل دقيقة لا تُعدّ حديثة لربط عامل.
 */
export function allowedAuthTime(
  token: string | null | undefined,
  allowed: readonly string[] = ALLOWED_AMR_METHODS
): number | null {
  const amr = amrFromAccessToken(token);
  if (!Array.isArray(amr) || amr.length === 0) return null;
  const stamps = amr
    .map((entry) => {
      if (!entry || typeof entry !== 'object' || !('timestamp' in entry)) return null;
      const method = (entry as { method?: unknown }).method;
      if (typeof method !== 'string' || !allowed.includes(method)) return null;
      const t = Number((entry as AmrEntry).timestamp);
      return Number.isFinite(t) ? t : null;
    })
    .filter((t): t is number => t !== null);
  if (stamps.length === 0) return null;
  return Math.max(...stamps);
}

export function isSessionRecent(
  token: string | null | undefined,
  now: number = Date.now(),
  windowMs: number = RECENT_AUTH_WINDOW_MS
): boolean {
  const authTimeSec = allowedAuthTime(token);
  if (authTimeSec === null) return false;
  const ms = authTimeSec * 1000;
  const age = now - ms;
  if (age < -60_000) return false;
  return age <= windowMs;
}
