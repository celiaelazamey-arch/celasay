import { createHash, randomBytes } from 'crypto';
import { observeConnectorOperation } from '@/lib/connectorMetrics';
import {
  decryptSecret,
  decryptSecretWithMetadata,
  isTokenEncryptionConfigured,
} from '@/lib/tokenEncryption';
import { DEFAULT_SUPABASE_URL } from '@/lib/supabaseConfig';
import {
  deleteConnectorRecord,
  getConnectorRecord,
  rotateConnectorRecordSnapshot,
  upsertConnectorRecord,
  type StoredConnectorRecord,
} from '@/lib/userConnectorsStore';

/**
 * Linear connector library (2027 modular spec).
 *
 * OAuth2 + PKCE (S256) — the documented PKCE path (unlike Notion/GitHub):
 * scope `read` ONLY (identity). Tokens are a rotating pair: 24h access token
 * plus a 30-day refresh token, so this connector exercises the full expiry
 * model (P4): expiresAt = now + expires_in, refreshToken stored sealed.
 *
 * Secrets never leave this module's storage path in encrypted form; nothing
 * here returns token values to UI callers.
 */

const AUTHORIZE_URL = 'https://linear.app/oauth/authorize';
const TOKEN_URL = 'https://api.linear.app/oauth/token';
const REVOKE_URL = 'https://api.linear.app/oauth/revoke';
const GRAPHQL_URL = 'https://api.linear.app/graphql';

/** Identity-only: the always-present default scope. No write scopes. */
export const LINEAR_CONNECTOR_SCOPE = 'read';

export interface LinearConfig {
  configured: boolean;
  clientId: string;
  clientSecret: string;
  supabaseUrl: string;
  serviceKey: string;
}

export function getLinearConfig(): LinearConfig {
  const clientId = (process.env.LINEAR_CLIENT_ID || '').trim();
  const clientSecret = (process.env.LINEAR_CLIENT_SECRET || '').trim();
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(
    /\/+$/,
    ''
  );
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  // Fail closed, mirroring GitHub/Notion: the store writes go through
  // SUPABASE_SERVICE_ROLE_KEY and tokens seal with TOKEN_ENCRYPTION_KEY, so
  // reporting `configured` without either would let /api/health claim the
  // connector is ready while the callback fails mid-OAuth.
  return {
    configured: Boolean(clientId && clientSecret && serviceKey && isTokenEncryptionConfigured()),
    clientId,
    clientSecret,
    supabaseUrl,
    serviceKey,
  };
}

export function isLinearConfigured(): boolean {
  return getLinearConfig().configured;
}

export interface LinearPkce {
  state: string;
  codeVerifier: string;
  codeChallenge: string;
}

export function createLinearPkce(): LinearPkce {
  const state = randomBytes(24).toString('base64url');
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
  return { state, codeVerifier, codeChallenge };
}

export function buildLinearAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('scope', LINEAR_CONNECTOR_SCOPE);
  url.searchParams.set('state', params.state);
  url.searchParams.set('actor', 'user');
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

export interface LinearTokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  scope: string;
}

function parseTokenResponse(data: Record<string, unknown>): LinearTokenPair {
  const accessToken = String(data.access_token || '');
  const refreshToken = String(data.refresh_token || '');
  const expiresIn = Number(data.expires_in || 0);
  const scope = Array.isArray(data.scope) ? (data.scope as string[]).join(' ') : String(data.scope || LINEAR_CONNECTOR_SCOPE);
  if (!accessToken || !refreshToken) {
    throw new Error('linear-token-response-invalid');
  }
  return { accessToken, refreshToken, expiresIn, scope };
}

async function exchangeLinearCodeUnobserved(params: {
  code: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<LinearTokenPair> {
  const cfg = getLinearConfig();
  if (!cfg.configured) throw new Error('linear-not-configured');
  const body = new URLSearchParams({
    code: params.code,
    redirect_uri: params.redirectUri,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    grant_type: 'authorization_code',
    code_verifier: params.codeVerifier,
  });
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: body.toString(),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`linear-token-exchange-failed-${res.status}`);
  return parseTokenResponse((await res.json()) as Record<string, unknown>);
}

export function exchangeLinearCode(params: {
  code: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<LinearTokenPair> {
  return observeConnectorOperation('linear', 'oauth-exchange', () =>
    exchangeLinearCodeUnobserved(params)
  );
}

/** Rotates the pair. Returns the NEW pair — the old refresh token is invalid after. */
async function refreshLinearAccessTokenUnobserved(refreshToken: string): Promise<LinearTokenPair> {
  const cfg = getLinearConfig();
  if (!cfg.configured) throw new Error('linear-not-configured');
  const body = new URLSearchParams({
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
  });
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: body.toString(),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`linear-token-refresh-failed-${res.status}`);
  return parseTokenResponse((await res.json()) as Record<string, unknown>);
}

export function refreshLinearAccessToken(refreshToken: string): Promise<LinearTokenPair> {
  return observeConnectorOperation('linear', 'refresh', () =>
    refreshLinearAccessTokenUnobserved(refreshToken)
  );
}

export interface LinearAccount {
  login: string;
  email: string | null;
}

async function fetchLinearAccountUnobserved(accessToken: string): Promise<LinearAccount> {
  const res = await fetch(GRAPHQL_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ query: '{ viewer { id name email } }' }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`linear-graphql-failed-${res.status}`);
  const data = (await res.json()) as {
    data?: { viewer?: { id?: string; name?: string; email?: string } };
    errors?: unknown[];
  };
  const viewer = data.data?.viewer;
  if (!viewer) throw new Error('linear-viewer-missing');
  return {
    login: String(viewer.name || viewer.id || 'linear-user'),
    email: viewer.email ? String(viewer.email) : null,
  };
}

export function fetchLinearAccount(accessToken: string): Promise<LinearAccount> {
  return observeConnectorOperation('linear', 'read', () =>
    fetchLinearAccountUnobserved(accessToken)
  );
}

export type LinearStoredRecord = StoredConnectorRecord;

export async function getLinearConnectorRecord(userId: string): Promise<LinearStoredRecord | null> {
  const cfg = getLinearConfig();
  return getConnectorRecord(
    { supabaseUrl: cfg.supabaseUrl, serviceKey: cfg.serviceKey },
    userId,
    'linear'
  );
}

/**
 * Persists the Linear pair. Access tokens live 24h (`expiresAt` from
 * `expires_in`) and the rotating 30-day refresh token is stored sealed — the
 * full expiry model (P4).
 */
export async function upsertLinearConnectorRecord(params: {
  userId: string;
  accountIdentity: string;
  scope: string;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}): Promise<void> {
  const cfg = getLinearConfig();
  const expiresAt =
    params.expiresIn > 0 ? new Date(Date.now() + params.expiresIn * 1000).toISOString() : null;
  await upsertConnectorRecord(
    { supabaseUrl: cfg.supabaseUrl, serviceKey: cfg.serviceKey },
    {
      userId: params.userId,
      provider: 'linear',
      accountEmail: params.accountIdentity,
      scope: params.scope || LINEAR_CONNECTOR_SCOPE,
      accessToken: params.accessToken,
      refreshToken: params.refreshToken,
      expiresAt,
    }
  );
}

async function revokeLinearToken(token: string, hint: 'access_token' | 'refresh_token'): Promise<void> {
  const body = new URLSearchParams({ token, token_type_hint: hint });
  await fetch(REVOKE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(8_000),
  }); // 200 or 400 both acceptable — revocation is best-effort.
}

/**
 * Revokes the current pair at Linear (best-effort, documented /oauth/revoke),
 * then deletes the stored row. Returns the row-delete outcome (true = gone).
 */
async function deleteLinearConnectorRecordUnobserved(userId: string): Promise<boolean> {
  const cfg = getLinearConfig();
  try {
    const record = await getLinearConnectorRecord(userId);
    if (record && isTokenEncryptionConfigured()) {
      // Revoke only tokens that exist in plaintext (a sealed empty slot means
      // "none" — never assume a sentinel string the store does not produce).
      if (record.encrypted_refresh_token) {
        const refreshToken = decryptSecret(record.encrypted_refresh_token);
        if (refreshToken) await revokeLinearToken(refreshToken, 'refresh_token');
      }
      if (record.encrypted_access_token) {
        const accessToken = decryptSecret(record.encrypted_access_token);
        if (accessToken) await revokeLinearToken(accessToken, 'access_token');
      }
    }
  } catch {
    // Best-effort revocation — the local row is authoritative for the UI.
  }
  return deleteConnectorRecord(
    { supabaseUrl: cfg.supabaseUrl, serviceKey: cfg.serviceKey },
    userId,
    'linear'
  );
}

export function deleteLinearConnectorRecord(userId: string): Promise<boolean> {
  return observeConnectorOperation('linear', 'revoke', () =>
    deleteLinearConnectorRecordUnobserved(userId)
  );
}

/**
 * Resolves a usable access token for API reads — the first CONSUMER wiring of
 * the token-renewal path (P1): returns the stored token while fresh, otherwise
 * rotates the pair via the refresh token and reseals BOTH (documented
 * rotation). Returns `null` when there is no connection or no renewable token
 * (honest "reconnect required").
 */
export async function resolveLinearAccessToken(
  userId: string
): Promise<{ accessToken: string; record: LinearStoredRecord } | null> {
  const record = await getLinearConnectorRecord(userId);
  if (!record) return null;

  if (
    record.encrypted_access_token &&
    record.access_token_expires_at &&
    new Date(record.access_token_expires_at).getTime() > Date.now() + 60_000
  ) {
    try {
      const opened = decryptSecretWithMetadata(record.encrypted_access_token);
      if (opened.needsReencryption) {
        const cfg = getLinearConfig();
        if (cfg.serviceKey) {
          await rotateConnectorRecordSnapshot(
            { supabaseUrl: cfg.supabaseUrl, serviceKey: cfg.serviceKey },
            record
          ).catch(() => {});
        }
      }
      return { accessToken: opened.plaintext, record };
    } catch {
      // Fall through to refresh exchange.
    }
  }

  let refreshToken = '';
  try {
    if (record.encrypted_refresh_token) {
      refreshToken = decryptSecret(record.encrypted_refresh_token);
    }
  } catch {
    refreshToken = '';
  }
  if (!refreshToken) return null; // sealed-empty slot = none; reconnect required.

  const rotated = await refreshLinearAccessToken(refreshToken);
  await upsertLinearConnectorRecord({
    userId,
    accountIdentity: record.account_email || 'Linear account',
    scope: rotated.scope || record.scope,
    accessToken: rotated.accessToken,
    refreshToken: rotated.refreshToken, // rotation: the old refresh token is dead.
    expiresIn: rotated.expiresIn,
  });
  return { accessToken: rotated.accessToken, record };
}
