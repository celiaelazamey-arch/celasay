import { timingSafeEqual } from 'node:crypto';
import { decryptSecret, encryptSecret } from '@/lib/tokenEncryption';

/**
 * Shared OAuth round-trip state for ALL connectors (unified contract layer).
 *
 * Every connector callback validates the provider redirect the same way:
 * sealed (AES-256-GCM, `v1:iv:tag:ct`), user-bound, TTL-checked, and
 * compared in constant time. Keeping this in one place means a new connector
 * cannot accidentally weaken or fork the validation logic.
 */

export interface SealedOAuthState {
  state: string;
  userId: string;
  exp: number;
  /** PKCE verifier — required for providers that support PKCE (e.g. Google). */
  codeVerifier?: string;
  /** Optional, user-initiated incremental GitHub permission upgrade. */
  accessMode?: 'identity' | 'repository';
}

/** Constant-time string comparison that is safe on differing lengths. */
export function safeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/** Seals the round-trip state into the encrypted cookie payload. */
export function sealOAuthState(payload: SealedOAuthState): string {
  return encryptSecret(JSON.stringify(payload));
}

/**
 * Opens and validates a sealed state. Returns the payload only when EVERY
 * check passes (decryptable, complete, not expired, right user, state matches
 * in constant time, codeVerifier present when required); otherwise `null`.
 * `now` is injectable so expiry is unit-testable.
 */
export function openSealedOAuthState(
  sealed: string,
  expected: { state: string; userId: string; requireCodeVerifier?: boolean },
  now: number = Date.now()
): SealedOAuthState | null {
  let payload: SealedOAuthState;
  try {
    payload = JSON.parse(decryptSecret(sealed)) as SealedOAuthState;
  } catch {
    return null;
  }
  if (
    !payload.state ||
    !payload.userId ||
    typeof payload.exp !== 'number' ||
    payload.exp < now ||
    payload.userId !== expected.userId ||
    (expected.requireCodeVerifier && !payload.codeVerifier) ||
    !safeEquals(payload.state, expected.state)
  ) {
    return null;
  }
  return payload;
}
