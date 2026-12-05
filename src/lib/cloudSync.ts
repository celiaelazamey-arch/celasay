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
  /**
   * F9b — key for the claim this call may perform. Omit it for a new attempt
   * (a fresh random key is generated); pass the key of a previous attempt only
   * when retrying *that* claim, so the server can return its recorded outcome
   * instead of re-running the mutation.
   */
  claimKey?: string;
  fetchImpl?: typeof fetch;
}

export interface CloudSyncResult {
  ok: boolean;
  status: number;
  /** True when the session was moved from the anonymous token to the account. */
  claimed: boolean;
  /**
   * True when the claim succeeded but the follow-up sync did not. The session
   * now belongs to the account while its content may still be unsaved — the
   * caller must not report a full success.
   */
  claimedButNotSaved: boolean;
  data: Record<string, unknown> | null;
}

/**
 * 8–128 URL-safe chars, matching the route validator and the DB constraint.
 * `crypto.randomUUID()` is available in browsers and in Node 24/26.
 */
function newIdempotencyKey(): string {
  const id = globalThis.crypto?.randomUUID?.();
  if (typeof id === 'string' && id.length >= 8) return id;
  // Never silently send a guessable or short key: fail loudly at the call site.
  throw new Error('crypto.randomUUID is unavailable; refusing to send a weak idempotency key');
}

export async function syncSessionToCloud({
  session,
  ownerToken,
  accessToken,
  signedIn = false,
  claimKey,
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
  let claimedButNotSaved = false;

  if (res.status === 403 && (accessToken || signedIn)) {
    // One key per claim attempt: a caller retrying *this* attempt passes its
    // key back in, so the server replays the recorded outcome; a new attempt
    // gets a fresh key and can never reuse an older recorded result.
    const key = claimKey ?? newIdempotencyKey();
    const claim = await post({
      action: 'claim',
      session: { id: session.id },
      ownerToken,
      idempotencyKey: key,
    });
    if (claim.res.ok && claim.data?.ok === true) {
      claimed = true;
      ({ res, data } = await post({ session, ownerToken }));
      // The claim moved ownership but the content write failed: report it
      // instead of letting `claimed: true` read as "fully saved".
      claimedButNotSaved = !(res.ok && data?.ok === true);
    }
  }

  return {
    ok: res.ok && data?.ok === true,
    status: res.status,
    claimed,
    claimedButNotSaved,
    data,
  };
}
