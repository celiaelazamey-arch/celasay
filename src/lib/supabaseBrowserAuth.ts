export interface BrowserAuthUser {
  id: string;
  email?: string;
}

export interface BrowserAuthSession {
  access_token: string;
  refresh_token: string;
  expires_at: number; // unix seconds
  user: BrowserAuthUser;
}

const AUTH_STORAGE_KEY = 'celasay_auth_session_v1';
const DEFAULT_SUPABASE_URL = 'https://fjvwinhmqrgpegcpkwwb.supabase.co';

export function getPublicSupabaseConfig() {
  const url =
    (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_SUPABASE_URL) ||
    DEFAULT_SUPABASE_URL;
  // Accept both names: the legacy "anon" key and the newer "publishable" key
  // (sb_publishable_...). Both are public, browser-safe client keys.
  const anonKey =
    (typeof process !== 'undefined' &&
      (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)) ||
    '';
  return { url, anonKey, configured: Boolean(anonKey) };
}

export function loadBrowserAuthSession(): BrowserAuthSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BrowserAuthSession>;
    if (
      typeof parsed.access_token === 'string' &&
      typeof parsed.refresh_token === 'string' &&
      typeof parsed.expires_at === 'number' &&
      parsed.user &&
      typeof parsed.user.id === 'string'
    ) {
      return parsed as BrowserAuthSession;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveBrowserAuthSession(session: BrowserAuthSession | null) {
  if (typeof window === 'undefined') return;
  try {
    if (!session) {
      window.localStorage.removeItem(AUTH_STORAGE_KEY);
    } else {
      window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // ignore storage quota errors
  }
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

export function getOAuthSignInUrl(provider: 'github' | 'google', redirectTo: string): string {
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
