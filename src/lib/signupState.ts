/**
 * Self-signup state — measured, never assumed.
 *
 * Supabase exposes `GET /auth/v1/settings` **without authentication** (it is
 * the same public endpoint the login page reads before you type anything), so
 * the honest state of «Allow new users to sign up» can be observed from any
 * deployment with no management token and no secret beyond the publishable
 * key the browser already sends.
 *
 * Rules honoured here:
 *  - fail closed to `null`: an unreachable probe means UNKNOWN, never a guess;
 *  - a 5-minute in-memory TTL keeps a polled `/api/health` from paying an
 *    external round trip on every hit;
 *  - the URL is env-only (no built-in default — docs/ENV-MATRIX.md §12-ب).
 */

const PROBE_TTL_MS = 5 * 60 * 1000;
const PROBE_TIMEOUT_MS = 1200;

let probe: { at: number; value: boolean | null } | null = null;

/** Test seam: forget the cached probe so each test starts clean. */
export function resetSignupProbe(): void {
  probe = null;
}

/**
 * `true`  — signups are open (disable_signup is false)
 * `false` — signups are closed (disable_signup is true)
 * `null`  — not measured: no URL, HTTP failure, timeout, or malformed payload
 */
export async function measureSignupOpen(): Promise<boolean | null> {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  if (!url) return null;
  if (probe && Date.now() - probe.at < PROBE_TTL_MS) return probe.value;

  let value: boolean | null = null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    const apikey = (
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      ''
    ).trim();
    const res = await fetch(`${url}/auth/v1/settings`, {
      headers: apikey ? { apikey } : {},
      signal: controller.signal,
      cache: 'no-store',
    });
    clearTimeout(timer);
    if (res.ok) {
      const data: unknown = await res.json();
      const disable = (data as { disable_signup?: unknown })?.disable_signup;
      if (typeof disable === 'boolean') value = !disable;
    }
  } catch {
    value = null;
  }
  probe = { at: Date.now(), value };
  return value;
}

/** The operator-facing hint shown by /api/health while signups are closed. */
export function signupClosedNotice(): string {
  return (
    'self-signup-closed: disable_signup=true — open signups from the Supabase ' +
    'dashboard (Authentication → Sign Up) and verify with node tools/checkAuthConfig.mjs'
  );
}
