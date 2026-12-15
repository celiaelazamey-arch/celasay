import { isSafeAuthError } from '@/lib/authErrorCodes';

export interface BrowserAuthUser {
  id: string;
  email?: string;
}

export interface CookieSignInResult {
  user: BrowserAuthUser;
  mfaRequired: boolean;
  mfaFactorId: string | null;
}

export interface BrowserAuthSession {
  access_token: string;
  refresh_token: string;
  expires_at: number; // unix seconds
  user: BrowserAuthUser;
}

const AUTH_STORAGE_KEY = 'celasay_auth_session_v1';
const AUTH_REQUEST_TIMEOUT_MS = 8000;

export function getPublicSupabaseConfig() {
  // No built-in default URL: NEXT_PUBLIC_SUPABASE_URL is mandatory, and a key
  // without a URL is NOT a usable configuration (fail closed — ENV-MATRIX §12-ب).
  const url = (
    (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_SUPABASE_URL) ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  // Accept both names: the legacy "anon" key and the newer "publishable" key
  // (sb_publishable_...). Both are public, browser-safe client keys.
  const anonKey =
    (typeof process !== 'undefined' &&
      (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)) ||
    '';
  return { url, anonKey, configured: Boolean(anonKey && url) };
}

export function loadBrowserAuthSession(): BrowserAuthSession | null {
  return null;
}

export function saveBrowserAuthSession(_session?: BrowserAuthSession | null) {
  void _session;
  scrubLegacyAuthStorage();
}

export function scrubLegacyAuthStorage() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export async function fetchCookieAuthSession(): Promise<{
  user: BrowserAuthUser | null;
  mfaRequired?: boolean;
  mfaFactorId?: string | null;
  unavailable?: boolean;
  /** True only when the server says it has no auth configuration at all. */
  notConfigured?: boolean;
}> {
  const res = await fetch('/api/auth/session', {
    method: 'GET',
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => null)) as {
    ok?: boolean;
    user?: BrowserAuthUser | null;
    error?: string;
    mfaRequired?: boolean;
    mfaFactorId?: string | null;
  } | null;
  if (res.status === 503) {
    // A 503 without our JSON body is the platform's own outage page, not an
    // answer from our route; 'retry later' is then the honest wording.
    // 'auth-not-configured' is a permanent setup gap, so the copy must say that
    // instead of promising a retry that will never work.
    if (data?.error === 'auth-not-configured') {
      return { user: null, unavailable: true, notConfigured: true };
    }
    return { user: null, unavailable: true };
  }
  if (!res.ok || !data?.user?.id) {
    return { user: null };
  }
  const user = { id: data.user.id, email: data.user.email };
  if (data.mfaRequired === true && typeof data.mfaFactorId === 'string') {
    return { user, mfaRequired: true, mfaFactorId: data.mfaFactorId };
  }
  return { user };
}

/**
 * خطأ عرض يحمل **رمزًا** لا نصًا داخليًا. الرسالة النهائية يبنيها المكوّن
 * بحسب اللغة (`AuthModal`)، والرمز يبقى متاحًا لمن يريد التصرف برمجيًا.
 */
export class AuthDisplayError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
    this.name = 'AuthDisplayError';
  }
}

export async function signInWithEmailCookie(
  email: string,
  password: string
): Promise<CookieSignInResult> {
  const res = await fetch('/api/auth/signin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = (await res.json().catch(() => null)) as {
    ok?: boolean;
    user?: BrowserAuthUser;
    error?: string;
    mfaRequired?: boolean;
    mfaFactorId?: string | null;
  } | null;
  if (!res.ok || !data?.ok || !data.user?.id) {
    // الرمز القادم من الخادم آمن عمدًا (بلا نص مزوّد). التحويل إلى رسالة عرض
    // يحدث هنا، في طبقة تعرف ما يكفي — ولا يُعاد أي تفصيل داخلي.
    // الدفاع في العمق (الطبقة الثانية): حتى لو عاد الخادم بنص قديم أو أُدخل
    // وسيط نصًا في الرد، لا يُعرض إلا رمز معروف. البديل هو ما كان يحدث قبل
    // الإصلاح: نص المزوّد («User already registered») يظهر للمستخدم كما هو.
    throw new AuthDisplayError(
      isSafeAuthError(data?.error) ? data.error : 'invalid-credentials'
    );
  }
  scrubLegacyAuthStorage();
  return {
    user: { id: data.user.id, email: data.user.email },
    mfaRequired: Boolean(data.mfaRequired),
    mfaFactorId: typeof data.mfaFactorId === 'string' ? data.mfaFactorId : null,
  };
}

export async function signUpWithEmailCookie(
  email: string,
  password: string
): Promise<{ user: BrowserAuthUser | null; confirmationRequired: boolean }> {
  const res = await fetch('/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = (await res.json().catch(() => null)) as {
    ok?: boolean;
    user?: BrowserAuthUser | null;
    confirmationRequired?: boolean;
    error?: string;
  } | null;
  if (!res.ok || !data?.ok) {
    throw new AuthDisplayError(
      isSafeAuthError(data?.error) ? data.error : 'signup-failed'
    );
  }
  scrubLegacyAuthStorage();
  return {
    user: data.user?.id ? { id: data.user.id, email: data.user.email } : null,
    confirmationRequired: Boolean(data.confirmationRequired),
  };
}

export async function signOutCookieSession(): Promise<void> {
  await fetch('/api/auth/signout', { method: 'POST' }).catch(() => {});
  scrubLegacyAuthStorage();
}

export function getOAuthCookieUrl(provider: OAuthProvider): string {
  return `/api/auth/oauth?provider=${encodeURIComponent(provider)}`;
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<BrowserAuthSession> {
  const { url, anonKey } = getPublicSupabaseConfig();
  if (!anonKey) {
    throw new Error('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY) is not configured');
  }
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password }),
  });
  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    user?: BrowserAuthUser;
    error_description?: string;
    msg?: string;
  };
  if (!res.ok || !data.access_token || !data.refresh_token || !data.user) {
    throw new Error(data.error_description || data.msg || 'Invalid email or password');
  }
  const session: BrowserAuthSession = {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
    user: { id: data.user.id, email: data.user.email },
  };
  saveBrowserAuthSession(session);
  return session;
}

export async function signUpWithEmail(
  email: string,
  password: string
): Promise<{ session: BrowserAuthSession | null; confirmationRequired: boolean }> {
  const { url, anonKey } = getPublicSupabaseConfig();
  if (!anonKey) {
    throw new Error('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY) is not configured');
  }
  const res = await fetch(`${url}/auth/v1/signup`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password }),
  });
  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    user?: BrowserAuthUser;
    error_description?: string;
    msg?: string;
  };
  if (!res.ok) {
    throw new Error(data.error_description || data.msg || 'Sign up failed');
  }
  if (data.access_token && data.refresh_token && data.user) {
    const session: BrowserAuthSession = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
      user: { id: data.user.id, email: data.user.email },
    };
    saveBrowserAuthSession(session);
    return { session, confirmationRequired: false };
  }
  return { session: null, confirmationRequired: true };
}

export type OAuthProvider = 'github' | 'google';
export const OAUTH_PROVIDERS: readonly OAuthProvider[] = ['github', 'google'];

/**
 * Asks the Supabase project which OAuth providers are switched on, so the
 * sign-in form only offers buttons that work. A disabled provider otherwise
 * sends the visitor to a raw "provider is not enabled" JSON page.
 *
 * Returns `null` when the answer is unknown (no key, network error, unexpected
 * response); callers then keep every button rather than hide a working one.
 */
/**
 * What the project's Auth settings say about which sign-in paths are open.
 *
 * `providers` is `null` when the answer is unknown, so callers keep every
 * button rather than hide a working one. `signupDisabled` is `null` for the
 * same reason — but a `true` is trustworthy: it is a declared server state.
 */
export type AuthAvailability = {
  providers: OAuthProvider[] | null;
  signupDisabled: boolean | null;
};

export async function fetchAuthAvailability(): Promise<AuthAvailability> {
  const { url, anonKey } = getPublicSupabaseConfig();
  if (!anonKey) return { providers: null, signupDisabled: null };
  try {
    const res = await fetch(`${url}/auth/v1/settings`, {
      headers: { apikey: anonKey },
      redirect: 'error',
      signal: AbortSignal.timeout(AUTH_REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) return { providers: null, signupDisabled: null };
    const data = (await res.json()) as {
      external?: Record<string, unknown>;
      disable_signup?: unknown;
    };
    const external =
      data && typeof data.external === 'object' && data.external !== null ? data.external : null;
    return {
      providers: external ? OAUTH_PROVIDERS.filter((p) => external[p] === true) : null,
      signupDisabled: typeof data?.disable_signup === 'boolean' ? data.disable_signup : null,
    };
  } catch {
    return { providers: null, signupDisabled: null };
  }
}

export async function fetchEnabledOAuthProviders(): Promise<OAuthProvider[] | null> {
  const { url, anonKey } = getPublicSupabaseConfig();
  if (!anonKey) return null;
  try {
    const res = await fetch(`${url}/auth/v1/settings`, {
      headers: { apikey: anonKey },
      redirect: 'error',
      signal: AbortSignal.timeout(AUTH_REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { external?: Record<string, unknown> };
    if (!data || typeof data.external !== 'object' || data.external === null) return null;
    const external = data.external;
    return OAUTH_PROVIDERS.filter((p) => external[p] === true);
  } catch {
    return null;
  }
}

export function getOAuthSignInUrl(provider: OAuthProvider, redirectTo: string): string {
  const { url } = getPublicSupabaseConfig();
  return `${url}/auth/v1/authorize?provider=${encodeURIComponent(
    provider
  )}&redirect_to=${encodeURIComponent(redirectTo)}`;
}

export async function signOutBrowserSession(accessToken?: string): Promise<void> {
  const { url, anonKey } = getPublicSupabaseConfig();
  if (accessToken && anonKey) {
    await fetch(`${url}/auth/v1/logout`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${accessToken}`,
      },
    }).catch(() => {});
  }
  saveBrowserAuthSession(null);
}

// ---------------------------------------------------------------------------
// OAuth / email-confirmation callback
// ---------------------------------------------------------------------------

export interface AuthCallbackTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

export type AuthCallbackResult =
  | { kind: 'tokens'; tokens: AuthCallbackTokens }
  | { kind: 'error'; message: string }
  | null;

/**
 * Supabase Auth returns to the site with the result in the URL fragment
 * (`#access_token=…&refresh_token=…` or `#error=…&error_description=…`).
 * Returns null when the fragment is not an auth callback.
 */
export function parseAuthCallbackHash(hash: string): AuthCallbackResult {
  const raw = (hash || '').replace(/^#/, '');
  if (!raw) return null;
  const params = new URLSearchParams(raw);

  const errorCode = params.get('error') || params.get('error_code');
  const errorDescription = params.get('error_description');
  if (errorCode || errorDescription) {
    return {
      kind: 'error',
      message: (errorDescription || errorCode || 'Authentication failed').slice(0, 300),
    };
  }

  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  if (!accessToken || !refreshToken) return null;

  const expiresIn = Number.parseInt(params.get('expires_in') || '', 10);
  return {
    kind: 'tokens',
    tokens: {
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_in: Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600,
    },
  };
}

/** Resolves the user behind an access token (also proves the token is valid). */
export async function fetchAuthUser(accessToken: string): Promise<BrowserAuthUser | null> {
  const { url, anonKey } = getPublicSupabaseConfig();
  if (!anonKey || !accessToken) return null;
  try {
    const res = await fetch(`${url}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}` },
      redirect: 'error',
      signal: AbortSignal.timeout(AUTH_REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { id?: string; email?: string };
    if (!data?.id || typeof data.id !== 'string') return null;
    return { id: data.id, email: data.email };
  } catch {
    return null;
  }
}

/** Turns callback tokens into a stored session, or null if they are not valid. */
export async function completeAuthFromCallback(
  tokens: AuthCallbackTokens
): Promise<BrowserAuthSession | null> {
  const user = await fetchAuthUser(tokens.access_token);
  if (!user) return null;
  const session: BrowserAuthSession = {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + tokens.expires_in,
    user,
  };
  saveBrowserAuthSession(session);
  return session;
}

// ---------------------------------------------------------------------------
// Token refresh
// ---------------------------------------------------------------------------

/** True when the access token is expired or expires within `skewSec`. */
export function sessionNeedsRefresh(
  session: Pick<BrowserAuthSession, 'expires_at'>,
  nowSec: number = Math.floor(Date.now() / 1000),
  skewSec = 60
): boolean {
  return session.expires_at - nowSec <= skewSec;
}

export type RefreshResult =
  | { status: 'ok'; session: BrowserAuthSession }
  /** The refresh token was rejected: the user has to sign in again. */
  | { status: 'invalid' }
  /** Network/5xx problem: keep the session and try again later. */
  | { status: 'unavailable' };

// Refresh tokens are single-use, so concurrent callers must share one request.
const refreshInFlight = new Map<string, Promise<RefreshResult>>();

/**
 * Exchanges the refresh token for a new session. Does not touch storage;
 * the caller decides whether to persist the result.
 */
export function refreshBrowserSession(session: BrowserAuthSession): Promise<RefreshResult> {
  const existing = refreshInFlight.get(session.refresh_token);
  if (existing) return existing;

  const run = (async (): Promise<RefreshResult> => {
    const { url, anonKey } = getPublicSupabaseConfig();
    if (!anonKey) return { status: 'unavailable' };
    try {
      const res = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: { apikey: anonKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: session.refresh_token }),
      redirect: 'error',
      signal: AbortSignal.timeout(AUTH_REQUEST_TIMEOUT_MS),
      });
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        return { status: 'invalid' };
      }
      if (!res.ok) return { status: 'unavailable' };
      const data = (await res.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        user?: BrowserAuthUser;
      };
      if (!data.access_token || !data.refresh_token) return { status: 'unavailable' };
      return {
        status: 'ok',
        session: {
          access_token: data.access_token,
          refresh_token: data.refresh_token,
          expires_at: Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
          user: data.user?.id
            ? { id: data.user.id, email: data.user.email }
            : session.user,
        },
      };
    } catch {
      return { status: 'unavailable' };
    }
  })();

  refreshInFlight.set(session.refresh_token, run);
  void run.finally(() => refreshInFlight.delete(session.refresh_token));
  return run;
}
