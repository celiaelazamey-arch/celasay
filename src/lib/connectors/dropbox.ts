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
 * Dropbox connector library (2027 modular spec).
 *
 * OAuth2 + PKCE (S256, documented) with `token_access_type=offline`:
 * short-lived access token + long-lived rotating refresh token — the full
 * expiry model (P4), same contract as Linear. Scope `account_info.read`
 * ONLY (identity). Revocation: /2/auth/token/revoke kills the access token
 * and its refresh token together (documented).
 *
 * Nothing here returns token values to UI callers.
 */

const AUTHORIZE_URL = 'https://www.dropbox.com/oauth2/authorize';
const TOKEN_URL = 'https://api.dropboxapi.com/oauth2/token';
const REVOKE_URL = 'https://api.dropboxapi.com/2/auth/token/revoke';
const ACCOUNT_URL = 'https://api.dropboxapi.com/2/users/get_current_account';

/** Identity-only scope. */
export const DROPBOX_CONNECTOR_SCOPE = 'account_info.read';

export interface DropboxConfig {
  configured: boolean;
  clientId: string;
  clientSecret: string;
  supabaseUrl: string;
  serviceKey: string;
}

export function getDropboxConfig(): DropboxConfig {
  const clientId = (process.env.DROPBOX_CLIENT_ID || '').trim();
  const clientSecret = (process.env.DROPBOX_CLIENT_SECRET || '').trim();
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

export function isDropboxConfigured(): boolean {
  return getDropboxConfig().configured;
}

export interface DropboxPkce {
  state: string;
  codeVerifier: string;
  codeChallenge: string;
}

export function createDropboxPkce(): DropboxPkce {
  const state = randomBytes(24).toString('base64url');
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
  return { state, codeVerifier, codeChallenge };
}

export function buildDropboxAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('scope', DROPBOX_CONNECTOR_SCOPE);
  url.searchParams.set('state', params.state);
  // Offline access = short-lived access + long-lived refresh pair (P4).
  url.searchParams.set('token_access_type', 'offline');
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

export interface DropboxTokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  scope: string;
}

function parseTokenResponse(data: Record<string, unknown>): DropboxTokenPair {
  const accessToken = String(data.access_token || '');
  const refreshToken = String(data.refresh_token || '');
  const expiresIn = Number(data.expires_in || 0);
  const scope = String(data.scope || DROPBOX_CONNECTOR_SCOPE);
  if (!accessToken) throw new Error('dropbox-token-response-invalid');
  return { accessToken, refreshToken, expiresIn, scope };
}

function basicAuth(cfg: DropboxConfig): string {
  return `Basic ${Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64')}`;
}

async function exchangeDropboxCodeUnobserved(params: {
  code: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<DropboxTokenPair> {
  const cfg = getDropboxConfig();
  if (!cfg.configured) throw new Error('dropbox-not-configured');
  const body = new URLSearchParams({
    code: params.code,
    grant_type: 'authorization_code',
    redirect_uri: params.redirectUri,
    code_verifier: params.codeVerifier,
  });
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: basicAuth(cfg),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`dropbox-token-exchange-failed-${res.status}`);
  return parseTokenResponse((await res.json()) as Record<string, unknown>);
}

export function exchangeDropboxCode(params: {
  code: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<DropboxTokenPair> {
  return observeConnectorOperation('dropbox', 'oauth-exchange', () =>
    exchangeDropboxCodeUnobserved(params)
  );
}

/** Rotates the pair where a refresh token exists (offline access). */
async function refreshDropboxAccessTokenUnobserved(refreshToken: string): Promise<DropboxTokenPair> {
  const cfg = getDropboxConfig();
  if (!cfg.configured) throw new Error('dropbox-not-configured');
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: basicAuth(cfg),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`dropbox-token-refresh-failed-${res.status}`);
  return parseTokenResponse((await res.json()) as Record<string, unknown>);
}

export function refreshDropboxAccessToken(refreshToken: string): Promise<DropboxTokenPair> {
  return observeConnectorOperation('dropbox', 'refresh', () =>
    refreshDropboxAccessTokenUnobserved(refreshToken)
  );
}

export interface DropboxAccount {
  login: string;
  email: string | null;
}

async function fetchDropboxAccountUnobserved(accessToken: string): Promise<DropboxAccount> {
  const res = await fetch(ACCOUNT_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: '', // RPC with no arguments
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`dropbox-account-failed-${res.status}`);
  const data = (await res.json()) as {
    account_id?: string;
    email?: string;
    name?: { display_name?: string };
  };
  return {
    login: String(data.name?.display_name || data.account_id || 'dropbox-user'),
    email: data.email ? String(data.email) : null,
  };
}

export function fetchDropboxAccount(accessToken: string): Promise<DropboxAccount> {
  return observeConnectorOperation('dropbox', 'read', () =>
    fetchDropboxAccountUnobserved(accessToken)
  );
}

export type DropboxStoredRecord = StoredConnectorRecord;

export async function getDropboxConnectorRecord(userId: string): Promise<DropboxStoredRecord | null> {
  const cfg = getDropboxConfig();
  return getConnectorRecord(
    { supabaseUrl: cfg.supabaseUrl, serviceKey: cfg.serviceKey },
    userId,
    'dropbox'
  );
}

/** Persists the rotating pair with `expiresAt` honored from `expires_in`. */
export async function upsertDropboxConnectorRecord(params: {
  userId: string;
  accountIdentity: string;
  scope: string;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}): Promise<void> {
  const cfg = getDropboxConfig();
  const expiresAt =
    params.expiresIn > 0 ? new Date(Date.now() + params.expiresIn * 1000).toISOString() : null;
  await upsertConnectorRecord(
    { supabaseUrl: cfg.supabaseUrl, serviceKey: cfg.serviceKey },
    {
      userId: params.userId,
      provider: 'dropbox',
      accountEmail: params.accountIdentity,
      scope: params.scope || DROPBOX_CONNECTOR_SCOPE,
      accessToken: params.accessToken,
      refreshToken: params.refreshToken,
      expiresAt,
    }
  );
}

/**
 * Revokes the token pair at Dropbox (documented: revoking the access token
 * also revokes its refresh token), then deletes the row — true outcome.
 */
async function deleteDropboxConnectorRecordUnobserved(userId: string): Promise<boolean> {
  const cfg = getDropboxConfig();
  try {
    const record = await getDropboxConnectorRecord(userId);
    if (record?.encrypted_access_token && isTokenEncryptionConfigured()) {
      const accessToken = decryptSecret(record.encrypted_access_token);
      if (accessToken) {
        await fetch(REVOKE_URL, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}` },
          body: '',
          cache: 'no-store',
          redirect: 'error',
          signal: AbortSignal.timeout(8_000),
        }).catch(() => {});
      }
    }
  } catch {
    // Best-effort revocation — the local row is authoritative for the UI.
  }
  return deleteConnectorRecord(
    { supabaseUrl: cfg.supabaseUrl, serviceKey: cfg.serviceKey },
    userId,
    'dropbox'
  );
}

export function deleteDropboxConnectorRecord(userId: string): Promise<boolean> {
  return observeConnectorOperation('dropbox', 'revoke', () =>
    deleteDropboxConnectorRecordUnobserved(userId)
  );
}

/**
 * Resolves a usable access token for API reads — the SECOND consumer wiring of
 * the token-renewal path (P1 pattern consolidated across connectors): returns
 * the stored token while fresh, otherwise rotates the pair via the refresh
 * token and reseals BOTH (documented Dropbox rotation). Returns `null` when
 * there is no connection or no renewable token (honest "reconnect required").
 */
export async function resolveDropboxAccessToken(
  userId: string
): Promise<{ accessToken: string; record: DropboxStoredRecord } | null> {
  const record = await getDropboxConnectorRecord(userId);
  if (!record) return null;

  if (
    record.encrypted_access_token &&
    record.access_token_expires_at &&
    new Date(record.access_token_expires_at).getTime() > Date.now() + 60_000
  ) {
    try {
      const opened = decryptSecretWithMetadata(record.encrypted_access_token);
      if (opened.needsReencryption) {
        const cfg = getDropboxConfig();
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

  const rotated = await refreshDropboxAccessToken(refreshToken);
  const nextRefresh = rotated.refreshToken || refreshToken; // rotation: keep the NEW one; keep old if omitted.
  await upsertDropboxConnectorRecord({
    userId,
    accountIdentity: record.account_email || 'Dropbox account',
    scope: rotated.scope || record.scope,
    accessToken: rotated.accessToken,
    refreshToken: nextRefresh,
    expiresIn: rotated.expiresIn,
  });
  return { accessToken: rotated.accessToken, record };
}
