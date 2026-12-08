/**
 * Fail-securely mapping for authentication errors.
 *
 * لماذا ملف مستقل وقائمة سماح (allowlist)؟
 *
 * مسار المصادقة كان يُمرّر `error.message` من المزوّد (Supabase) إلى العميل
 * كما هي. المشكلة ليست فضولية: رسالة مثل «User already registered» تسمح بـ
 * **تعداد الحسابات (account enumeration)** — المهاجم يعرف من نص الخطأ هل
 * البريد مسجّل أم لا، دون أي كلمة مرور. ورسالة «Signups not allowed for this
 * instance» تكشف إعداد خادم داخلي لا يعني المستخدم.
 *
 * المبدأ (Fail Securely): كل خطأ غير معروف يسقط إلى رمز عام. هذا هو النمط
 * نفسه المطبَّق في `sanitizeFallbackReason` داخل `src/lib/agentEngine.ts`:
 * أخطاء معروفة تُترجم إلى رموز ثابتة، وكل ما ليس معروفًا يُبتلع.
 *
 * ملاحظة تصميمية: الرسالة العربية/الإنجليزية للعرض تُبنى في **الواجهة**
 * (`src/components/AuthModal.tsx`) من الرمز، لا في الخادم. الخادم لا يعرف لغة
 * المستخدم ولا يجب أن يبني نصوصًا للمستخدم.
 */

/**
 * رموز آمنة يسمح بها الخادم. أي شيء خارج هذه القائمة يجب ألا يخرج.
 * كلها ثابتة، لا تحتوي بريدًا ولا معرّفًا ولا اسمًا.
 */
export const SAFE_AUTH_ERRORS = [
  'auth-not-configured',
  'auth-unavailable',
  'invalid-json',
  'rate-limited',
  'email-and-password-required',
  'weak-password',
  'invalid-credentials',
  'signup-failed',
] as const;

export type SafeAuthError = (typeof SAFE_AUTH_ERRORS)[number];

const SAFE = new Set<string>(SAFE_AUTH_ERRORS);

/** هل النص رمز معروف لنا؟ يُستخدم في العميل أيضًا، لا في الخادم فقط. */
export function isSafeAuthError(value: unknown): value is SafeAuthError {
  return typeof value === 'string' && SAFE.has(value);
}

/**
 * يُرجع رمزًا آمنًا فقط. أي قيمة غير معروفة — بما فيها نصوص المزوّد الحقيقية
 * التي كانت تُسرَّب — تُستبدل بـ `fallback`.
 */
export function safeAuthError(code: unknown, fallback: SafeAuthError): SafeAuthError {
  return typeof code === 'string' && SAFE.has(code) ? (code as SafeAuthError) : fallback;
}

/**
 * تصنيف خطأ المزوّد إلى رمز آمن — بلا أي نص منه.
 *
 * الاسم `safeAuthCode` لا `classifyAuthError` عن قصد: في
 * `src/lib/authMessages.ts` توجد دالة بنفس الاسم السابق تعمل في الاتجاه
 * المعاكس (نص → مفتاح عرض). اسمان متشابهان لدالتين متضادتين كان سيصير خطأً
 * منطقيًا مؤكدًا لاحقًا.
 *
 * - 5xx أو رمز شبكة ⇒ `auth-unavailable` (الخدمة نفسها غير متاحة).
 * - 4xx في التسجيل ⇒ `signup-failed` **بلا تفصيل**.
 *   لا نفرّق بين «البريد موجود» و«كلمة المرور ضعيفة» في استجابة التسجيل، لأن
 *   التفريق نفسه هو التعداد. إن أراد المنتج رسائل مفيدة، فالحل هو التحقق
 *   المسبق بمسار مستقل محدود المعدّل، لا تسريب خطأ المزوّد.
 * - أي شيء آخر ⇒ `invalid-credentials`.
 *
 * لماذا نرفض `string` في النوع صراحةً؟ أول محاولة كتبت `safeAuthCode('rate-limited',
 * …)` — تمرير رمز بدل كائن خطأ — فمرّت بلا اعتراض وأعادت `invalid-credentials`
 * بصمت. الكود صحيح لكن الواجهة كانت تُغري بالخطأ؛ الآن لا تُترجم هذه الحالة.
 * (الرمز المعروف يُمرَّر عبر `safeAuthError`، لا هنا.)
 */
export function safeAuthCode(
  error: ({ status?: number; message?: string } & { readonly length?: never }) | null | undefined,
  phase: 'signin' | 'signup'
): SafeAuthError {
  if (typeof (error as unknown) === 'string') {
    // حماية وقت التشغيل للنداءات غير المكتوبة بـ TypeScript.
    return phase === 'signup' ? 'signup-failed' : 'invalid-credentials';
  }
  const status = error?.status;
  if (typeof status === 'number' && status >= 500) return 'auth-unavailable';
  const msg = error?.message ?? '';
  if (/fetch|network|timeout|ECONN|ENOTFOUND/i.test(msg)) return 'auth-unavailable';
  if (phase === 'signup') return 'signup-failed';
  return 'invalid-credentials';
}
