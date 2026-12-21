import type { Language } from '@/types/arena';

/**
 * Human-facing text for sign-in failures.
 *
 * Two rules, both learned from real defects:
 *
 * 1. Never surface a provider's raw string. Supabase and Google answer in
 *    English ("Email logins are disabled", "Invalid login credentials"), so a
 *    raw message inside an Arabic interface is a defect, not a detail.
 * 2. Never lose the cause. An unknown message is passed through, trimmed, rather
 *    than replaced with "something went wrong" — a wrong answer is better than
 *    no answer when the owner is debugging a live deployment.
 *
 * Matching is on lowercase substrings of the provider text. It is intentionally
 * loose: the exact wording changes between Supabase versions, and a missed
 * match degrades to pass-through, never to a crash.
 */

export type AuthErrorKey =
  | 'unavailable'
  | 'not-configured'
  | 'access-denied'
  | 'invalid-credentials'
  | 'email-not-confirmed'
  | 'signup-disabled'
  | 'provider-disabled'
  | 'rate-limited'
  | 'network'
  | 'bad-request'
  | 'signup-failed'
  | 'unknown';

const RULES: ReadonlyArray<{ key: AuthErrorKey; needles: readonly string[] }> = [
  {
    key: 'not-configured',
    needles: ['auth-not-configured'],
  },
  {
    key: 'access-denied',
    needles: ['access_denied', 'access denied', 'user cancelled', 'user canceled'],
  },
  {
    key: 'unavailable',
    needles: ['auth-unavailable', 'auth-not-configured', 'not configured', 'service unavailable'],
  },
  {
    key: 'signup-disabled',
    needles: [
      'signups not allowed',
      'signup is disabled',
      'signups disabled',
      'signups are disabled',
      // Supabase's OAuth redirect carries `error_code=signup_disabled`; the
      // callback maps it to the trusted code, and these keep a raw copy honest.
      'signup_disabled',
      'signup-disabled',
    ],
  },
  {
    key: 'provider-disabled',
    needles: ['provider is not enabled', 'unsupported provider'],
  },
  {
    key: 'invalid-credentials',
    needles: [
      'invalid login credentials',
      'invalid credentials',
      'wrong password',
      // رموز الخادم بعد إصلاح الفشل الآمن — تُطابق أولًا، فهي ثابتة.
      'invalid-credentials',
    ],
  },
  {
    // رمز واحد لكل فشل تسجيل، عن قصد: التفريق بين «البريد مسجّل» و«كلمة المرور
    // ضعيفة» هو تعداد حسابات. الرسالة هنا عامة لأن الخادم لا يسمح بغيرها.
    key: 'signup-failed',
    needles: ['signup-failed'],
  },
  {
    key: 'bad-request',
    needles: ['invalid-json', 'email-and-password-required', 'weak-password'],
  },
  {
    key: 'email-not-confirmed',
    needles: ['email not confirmed', 'email_not_confirmed', 'confirm your email'],
  },
  {
    key: 'rate-limited',
    needles: ['rate limit', 'too many requests', 'for security purposes'],
  },
  {
    key: 'network',
    needles: ['failed to fetch', 'networkerror', 'network request failed'],
  },
];

export function classifyAuthError(raw: string | null | undefined): AuthErrorKey {
  if (!raw) return 'unknown';
  const haystack = raw.toLowerCase();
  for (const rule of RULES) {
    if (rule.needles.some((needle) => haystack.includes(needle))) return rule.key;
  }
  return 'unknown';
}

const MESSAGES: Record<Language, Record<AuthErrorKey, string>> = {
  ar: {
    unavailable: 'الدخول غير متاح مؤقتًا. الخدمة لا تستجيب الآن — أعد المحاولة بعد قليل.',
    'access-denied': 'أُلغي الدخول أو رُفض الوصول. أعد المحاولة إن أردت.',
    'not-configured': 'الدخول غير مهيّأ على هذا الموقع بعد. الإعداد ناقص من جهة المشغّل، ولا يُحلّ بإعادة المحاولة.',
    'invalid-credentials': 'البريد أو كلمة المرور غير صحيحة.',
    'email-not-confirmed': 'بريدك لم يُؤكَّد بعد. افتح رابط التأكيد في بريدك ثم أعد المحاولة.',
    'signup-disabled': 'إنشاء الحسابات مغلق على هذا الموقع. الدخول متاح للحسابات القائمة فقط.',
    'provider-disabled': 'هذا المزوّد غير مفعّل. جرّب مزوّدًا آخر أو الدخول بالبريد.',
    'rate-limited': 'محاولات كثيرة في وقت قصير. انتظر دقيقة ثم أعد المحاولة.',
    network: 'تعذّر الوصول إلى الخادم. تحقّق من الاتصال ثم أعد المحاولة.',
    'bad-request': 'تحقّق من البريد وكلمة المرور: كلمة المرور ٦ أحرف على الأقل.',
    'signup-failed': 'لم يكتمل إنشاء الحساب. تحقّق من البيانات، أو سجّل الدخول إن كان لديك حساب.',
    unknown: 'تعذّر إتمام الدخول.',
  },
  en: {
    unavailable: 'Sign-in is temporarily unavailable. The service is not responding — try again shortly.',
    'access-denied': 'Sign-in was cancelled or access was denied. Try again if you want to.',
    'not-configured': 'Sign-in is not configured on this site yet. That is a setup gap on the operator side, and retrying will not fix it.',
    'invalid-credentials': 'Incorrect email or password.',
    'email-not-confirmed': 'Your email is not confirmed yet. Open the confirmation link, then try again.',
    'signup-disabled': 'Sign-ups are closed on this site. Only existing accounts can sign in.',
    'provider-disabled': 'That provider is not enabled. Try another one, or sign in with email.',
    'rate-limited': 'Too many attempts. Wait a minute, then try again.',
    network: 'Could not reach the server. Check your connection, then try again.',
    'bad-request': 'Check the email and password: a password needs at least 6 characters.',
    'signup-failed': 'The account could not be created. Check the details, or sign in if you already have an account.',
    unknown: 'Sign-in could not be completed.',
  },
};

/** Keep provider text from being echoed unbounded into the dialog. */
export function truncateAuthMessage(raw: string, max = 300): string {
  return raw.length > max ? `${raw.slice(0, max)}…` : raw;
}

export function authErrorMessage(
  key: AuthErrorKey,
  lang: Language,
  raw?: string | null
): string {
  const known = MESSAGES[lang][key];
  // Unknown cause: keep the provider's own words, shortened, so the owner can
  // still see what actually failed instead of a polite shrug.
  if (key === 'unknown' && raw && raw.trim()) {
    return `${known} (${truncateAuthMessage(raw.trim(), 160)})`;
  }
  return known;
}

const ALLOWED_CODES: ReadonlySet<string> = new Set<AuthErrorKey>([
  'unavailable',
  'access-denied',
  'invalid-credentials',
  'email-not-confirmed',
  'signup-disabled',
  'provider-disabled',
  'rate-limited',
  'network',
  'not-configured',
  'bad-request',
  'signup-failed',
  'unknown',
]);

/**
 * Normalises a value that arrived from a URL (`?auth_error=`) into an
 * allowlisted code.
 *
 * This is a security boundary, not formatting. Anything in a URL is written by
 * whoever sent the link, so free text must never reach the dialog: a forged
 * `?auth_error=` would otherwise let a stranger put their own sentence — a
 * phone number, a fake support notice — inside the sign-in box. React escapes
 * HTML, so this was never code execution, but misleading text is enough.
 *
 * Known provider codes pass through; anything else collapses to `unknown`, and
 * `unknown` from a URL renders fixed generic copy with no raw text.
 */
export function parseUrlAuthError(raw: string | null | undefined): AuthErrorKey {
  if (!raw) return 'unknown';
  const value = raw.trim().toLowerCase();
  if (ALLOWED_CODES.has(value)) return value as AuthErrorKey;
  // Aliases Supabase/Google actually emit.
  const mapped = classifyAuthError(value);
  return mapped === 'unknown' ? 'unknown' : mapped;
}

/** True when the value is a code we generated ourselves (safe to render). */
export function isTrustedAuthErrorCode(raw: string | null | undefined): boolean {
  return Boolean(raw) && ALLOWED_CODES.has(String(raw).trim().toLowerCase());
}

/**
 * The dialog's error precedence, extracted so it can be tested without a DOM.
 *
 * Order, and why:
 * 1. `unavailable` outranks everything — if sign-in itself cannot run, a form
 *    error from an earlier attempt is noise.
 * 2. A caught local error echoes the provider's own words (truncated) so the
 *    owner can diagnose.
 * 3. `externalError` came from a URL, so it contributes only an allowlisted
 *    code; unknown collapses to fixed copy with no raw text.
 */
export function resolveVisibleError(input: {
  unavailable: boolean;
  notConfigured: boolean;
  error: string | null;
  externalError: string | null | undefined;
  lang: Language;
}): string | null {
  const { unavailable, notConfigured, error, externalError, lang } = input;
  if (unavailable) return authErrorMessage(notConfigured ? 'not-configured' : 'unavailable', lang);
  if (error) return authErrorMessage(classifyAuthError(error), lang, error);
  if (externalError) {
    // A trusted code is already an AuthErrorKey; classifying it again sent
    // hyphenated codes ('signup-disabled', 'access-denied', 'not-configured')
    // to the generic 'unknown' copy even though they passed the allowlist.
    const key = isTrustedAuthErrorCode(externalError)
      ? (externalError.trim().toLowerCase() as AuthErrorKey)
      : 'unknown';
    return authErrorMessage(key, lang);
  }
  return null;
}

/** Whether the dialog may offer the sign-up path at all. */
export function shouldShowSignupTab(input: {
  signupDisabled: boolean;
  mode: 'signin' | 'signup';
}): boolean {
  // Closed and currently signing in: show the notice instead of the tab.
  // Closed but already in the sign-up form (a state change mid-session) must not
  // trap the user with no way back, so the tab stays.
  return !(input.signupDisabled && input.mode === 'signin');
}
