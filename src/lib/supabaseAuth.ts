export interface VerifiedAuthUser {
  id: string;
  email?: string;
}

export interface SessionOwnershipRecord {
  id: string;
  user_id?: string | null;
  owner_token?: string | null;
}

/**
 * Verifies a Supabase Auth access token server-side via `/auth/v1/user`.
 * Never trusts client-supplied `user_id`.
 */
export async function verifySupabaseAccessToken(
  authHeader: string | null,
  supabaseUrl: string,
  apiKey: string
): Promise<VerifiedAuthUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token || token.length < 10) {
    return null;
  }

  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { id?: string; email?: string };
    if (!data?.id || typeof data.id !== 'string') return null;
    return { id: data.id, email: data.email };
  } catch {
    return null;
  }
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
