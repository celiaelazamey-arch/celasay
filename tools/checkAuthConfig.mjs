#!/usr/bin/env node
/**
 * checkAuthConfig.mjs — is self-signup actually open?
 *
 * Reads the **public** Supabase settings endpoint (the same one the login
 * page calls before you type anything): no management token, no secret, no
 * write. The URL comes from the environment only — there is no built-in
 * default (docs/ENV-MATRIX.md §12-ب).
 *
 * Exit codes (so automation can tell a measurement from a gap):
 *   0 — measured: signups are OPEN (disable_signup = false)
 *   1 — measured but CLOSED, or the endpoint failed / returned junk
 *   2 — untested-live: no NEXT_PUBLIC_SUPABASE_URL in this process
 *
 * Owner step (README «التسجيل الذاتي»): open signups in the Supabase
 * dashboard (Authentication → Sign Up → «Allow new users to sign up» + the
 * Email provider), then run this tool to confirm.
 */

const TIMEOUT_MS = 4000;

/**
 * @returns {Promise<{ state: 'open' | 'closed' | 'unreachable' | 'untested-live', detail: string }>}
 */
export async function fetchSignupState(env = process.env) {
  const url = (env.NEXT_PUBLIC_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  if (!url) {
    return { state: 'untested-live', detail: 'NEXT_PUBLIC_SUPABASE_URL is not set in this process' };
  }
  const apikey = (
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const res = await fetch(`${url}/auth/v1/settings`, {
      headers: apikey ? { apikey } : {},
      signal: controller.signal,
      cache: 'no-store',
    });
    clearTimeout(timer);
    if (!res.ok) {
      return { state: 'unreachable', detail: `GET /auth/v1/settings → HTTP ${res.status}` };
    }
    const data = await res.json();
    if (typeof data?.disable_signup !== 'boolean') {
      return { state: 'unreachable', detail: 'settings payload has no boolean disable_signup' };
    }
    return data.disable_signup
      ? { state: 'closed', detail: 'disable_signup=true — new accounts cannot register' }
      : { state: 'open', detail: 'disable_signup=false — self-signup is available' };
  } catch (error) {
    return { state: 'unreachable', detail: String(error?.message ?? error) };
  }
}

const isMain = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  const { state, detail } = await fetchSignupState();
  const label = {
    open: '✅ OPEN',
    closed: '⛔ CLOSED',
    unreachable: '⚠️ UNREACHABLE',
    'untested-live': '⏸️ UNTESTED-LIVE',
  }[state];
  console.log(`[checkAuthConfig] ${label} — ${detail}`);
  if (state === 'open') {
    console.log('Self-signup is available. /api/health should report signupOpen:true.');
    process.exit(0);
  }
  if (state === 'closed') {
    console.log(
      'To open: Supabase dashboard → Authentication → Sign Up → enable ' +
        '«Allow new users to sign up» + Email provider, then re-run this tool.'
    );
    process.exit(1);
  }
  if (state === 'untested-live') {
    console.log('No environment here to measure against — run it where the app runs.');
    process.exit(2);
  }
  process.exit(1);
}
