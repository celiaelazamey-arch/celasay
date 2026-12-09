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

export function isTotpCode(value: unknown): value is string {
  return typeof value === 'string' && /^\d{6}$/.test(value);
}

export function isRecoveryCode(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length >= 8 && value.trim().length <= 64;
}
