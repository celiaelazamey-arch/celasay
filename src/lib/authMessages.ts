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
  | 'invalid-credentials'
  | 'email-not-confirmed'
  | 'signup-disabled'
  | 'provider-disabled'
  | 'rate-limited'
  | 'network'
  | 'unknown';

const RULES: ReadonlyArray<{ key: AuthErrorKey; needles: readonly string[] }> = [
  {
    key: 'unavailable',
    needles: ['auth-unavailable', 'auth-not-configured', 'not configured', 'service unavailable'],
  },
  {
    key: 'signup-disabled',
    needles: ['signups not allowed', 'signup is disabled', 'signups disabled', 'signups are disabled'],
  },
  {
    key: 'provider-disabled',
    needles: ['provider is not enabled', 'unsupported provider'],
  },
  {
    key: 'invalid-credentials',
    needles: ['invalid login credentials', 'invalid credentials', 'wrong password'],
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
    'invalid-credentials': 'البريد أو كلمة المرور غير صحيحة.',
    'email-not-confirmed': 'بريدك لم يُؤكَّد بعد. افتح رابط التأكيد في بريدك ثم أعد المحاولة.',
    'signup-disabled': 'إنشاء الحسابات مغلق على هذا الموقع. الدخول متاح للحسابات القائمة فقط.',
    'provider-disabled': 'هذا المزوّد غير مفعّل. جرّب مزوّدًا آخر أو الدخول بالبريد.',
    'rate-limited': 'محاولات كثيرة في وقت قصير. انتظر دقيقة ثم أعد المحاولة.',
    network: 'تعذّر الوصول إلى الخادم. تحقّق من الاتصال ثم أعد المحاولة.',
    unknown: 'تعذّر إتمام الدخول.',
  },
  en: {
    unavailable: 'Sign-in is temporarily unavailable. The service is not responding — try again shortly.',
    'invalid-credentials': 'Incorrect email or password.',
    'email-not-confirmed': 'Your email is not confirmed yet. Open the confirmation link, then try again.',
    'signup-disabled': 'Sign-ups are closed on this site. Only existing accounts can sign in.',
    'provider-disabled': 'That provider is not enabled. Try another one, or sign in with email.',
    'rate-limited': 'Too many attempts. Wait a minute, then try again.',
    network: 'Could not reach the server. Check your connection, then try again.',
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
