export interface VerifiedAuthUser {
  id: string;
  email?: string;
}

export interface SessionOwnershipRecord {
  id: string;
  user_id?: string | null;
  owner_token?: string | null;
}

export type AccessTokenCheck =
  | { status: 'ok'; user: VerifiedAuthUser; aal: string | null; hasVerifiedFactor: boolean }
  /** No token, malformed token, or Supabase rejected it. */
  | { status: 'invalid' }
  /** Supabase Auth could not be reached, so the token is neither confirmed nor rejected. */
  | { status: 'unavailable' };

const VERIFY_TIMEOUT_MS = 4500;

/**
 * Verifies a Supabase Auth access token server-side via `/auth/v1/user` and
 * tells a rejected token apart from an unreachable auth server.
 * Never trusts client-supplied `user_id`.
 */
export async function checkSupabaseAccessToken(
  authHeader: string | null,
  supabaseUrl: string,
  apiKey: string
): Promise<AccessTokenCheck> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { status: 'invalid' };
  }
  const token = authHeader.slice(7).trim();
  if (!token || token.length < 10) {
    return { status: 'invalid' };
  }

  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${token}`,
      },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
    });
    if (res.status >= 500) return { status: 'unavailable' };
    if (!res.ok) return { status: 'invalid' };
    const data = (await res.json()) as {
      id?: string;
      email?: string;
      factors?: Array<{ status?: string }>;
    };
    if (!data?.id || typeof data.id !== 'string') return { status: 'invalid' };
    let aal: string | null = null;
    try {
      const payload = JSON.parse(Buffer.from(token.split('.')[1] || '', 'base64url').toString('utf8')) as { aal?: unknown };
      aal = typeof payload.aal === 'string' ? payload.aal : null;
    } catch {
      // Supabase has validated the token; an absent/malformed AAL claim is treated as AAL1.
    }
    return {
      status: 'ok',
      user: { id: data.id, email: data.email },
      aal,
      hasVerifiedFactor: Array.isArray(data.factors) && data.factors.some((factor) => factor.status === 'verified'),
    };
  } catch {
    return { status: 'unavailable' };
  }
}

/** Convenience wrapper: the verified user, or null for any other outcome. */
export async function verifySupabaseAccessToken(
  authHeader: string | null,
  supabaseUrl: string,
  apiKey: string
): Promise<VerifiedAuthUser | null> {
  const result = await checkSupabaseAccessToken(authHeader, supabaseUrl, apiKey);
  return result.status === 'ok' ? result.user : null;
}

/**
 * Enforces strict separation between authenticated (`user_id`) and
 * anonymous (`owner_token`) session ownership:
 * - Authenticated user: allowed iff `session.user_id === user.id`.
 * - Anonymous user: allowed iff `session.user_id == null` AND `session.owner_token === ownerToken`.
 */
export function canAccessSession(
  session: SessionOwnershipRecord,
  authUser: VerifiedAuthUser | null,
  ownerToken: string | null
): boolean {
  if (authUser) {
    return session.user_id === authUser.id;
  }
  if (ownerToken && ownerToken.length >= 8) {
    return !session.user_id && session.owner_token === ownerToken;
  }
  return false;
}

/**
 * Checks whether an anonymous session can be claimed/migrated to an
 * authenticated user. Requires `session.user_id == null` and a matching `ownerToken`.
 */
export function canClaimAnonymousSession(
  session: SessionOwnershipRecord,
  authUser: VerifiedAuthUser | null,
  ownerToken: string | null
): boolean {
  if (!authUser || !ownerToken || ownerToken.length < 8) {
    return false;
  }
  return !session.user_id && session.owner_token === ownerToken;
}
