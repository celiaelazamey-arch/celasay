/**
 * Browser-side helper for the `/api/supabase` gateway.
 *
 * Sessions saved before sign-in belong to the browser's anonymous
 * `ownerToken`. Once the user signs in, the gateway refuses to let the
 * account write to them (403) until they are explicitly claimed. This helper
 * performs that claim once and retries, so signing in does not silently stop
 * cloud saving for existing sessions.
 */

export interface CloudSyncInput {
  /** Must contain at least `id`; the gateway validates the rest. */
  session: { id: string } & Record<string, unknown>;
  ownerToken: string;
  /** Supabase Auth access token of the signed-in user, if sent explicitly. */
  accessToken?: string | null;
  /** True when authenticated via HttpOnly session cookie without a JS bearer token. */
  signedIn?: boolean;
  fetchImpl?: typeof fetch;
}

export interface CloudSyncResult {
  ok: boolean;
  status: number;
  /** True when the session was moved from the anonymous token to the account. */
  claimed: boolean;
  data: Record<string, unknown> | null;
}

export async function syncSessionToCloud({
  session,
  ownerToken,
  accessToken,
  signedIn = false,
  fetchImpl = fetch,
}: CloudSyncInput): Promise<CloudSyncResult> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-owner-token': ownerToken,
  };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  const post = async (body: Record<string, unknown>) => {
    const res = await fetchImpl('/api/supabase', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    return { res, data };
  };

  let { res, data } = await post({ session, ownerToken });
  let claimed = false;

  if (res.status === 403 && (accessToken || signedIn)) {
    const claim = await post({ action: 'claim', session: { id: session.id }, ownerToken });
    if (claim.res.ok && claim.data?.ok === true) {
      claimed = true;
      ({ res, data } = await post({ session, ownerToken }));
    }
  }

  return { ok: res.ok && data?.ok === true, status: res.status, claimed, data };
}
