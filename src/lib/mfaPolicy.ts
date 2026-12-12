export type AuthenticatorLevel = 'aal1' | 'aal2' | null | (string & {});

/** A verified TOTP factor opts this user's protected API requests into AAL2. */
export function requiresAal2(currentLevel: AuthenticatorLevel, hasVerifiedFactor: boolean): boolean {
  return hasVerifiedFactor && currentLevel !== 'aal2';
}

/**
 * TEMPORARY STAGING EXCEPTION: admin identities and management endpoints keep
 * their existing AAL1 policy only until real TOTP + recovery-code verification
 * passes in a non-production Supabase project. Remove both exemptions together
 * in a separate change after that evidence is recorded; never leave only one.
 */
export function shouldEnforceAal2(userId: string, pathname: string): boolean {
  const admins = (process.env.ADMIN_USER_IDS || '').split(',').map((id) => id.trim()).filter(Boolean);
  if (admins.includes(userId)) return false;
  return !['/api/vercel', '/api/health', '/api/health/subsystems'].includes(pathname);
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
