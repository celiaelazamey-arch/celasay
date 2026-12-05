import { randomBytes, timingSafeEqual } from 'node:crypto';
import { buildHeaders } from '@/app/api/supabase/route';
import { DEFAULT_SUPABASE_URL } from '@/lib/supabaseConfig';
import {
  decryptSecret,
  encryptSecret,
  isTokenEncryptionConfigured,
} from '@/lib/tokenEncryption';

export const NOTION_PROVIDER = 'notion';
export const NOTION_CONNECTOR_SCOPE = 'notion';
/** Pinned Notion API version header required on every /v1 call. */
export const NOTION_VERSION = '2022-06-28';

const NOTION_AUTH_URL = 'https://api.notion.com/v1/oauth/authorize';
const NOTION_TOKEN_URL = 'https://api.notion.com/v1/oauth/token';
const NOTION_API_BASE = 'https://api.notion.com/v1';
const UPSTREAM_TIMEOUT_MS = 8000;

export interface NotionConnectorConfig {
  clientId: string;
  clientSecret: string;
  supabaseUrl: string;
  serviceKey: string;
  configured: boolean;
}

/**
 * Silent configuration gate: `configured` is true only when EVERY requirement is
 * present (client id, client secret, Supabase service key, token encryption key).
 * Never reports which piece is missing to untrusted callers — the admin-only
 * `?deep=true` probe owns per-variable diagnostics.
 */
export function getNotionConfig(): NotionConnectorConfig {
  const clientId = (process.env.NOTION_CLIENT_ID || '').trim();
  const clientSecret = (process.env.NOTION_CLIENT_SECRET || '').trim();
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(
    /\/+$/,
    ''
  );
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return {
    clientId,
    clientSecret,
    supabaseUrl,
    serviceKey,
    configured: Boolean(clientId && clientSecret && serviceKey && isTokenEncryptionConfigured()),
  };
}

export function isNotionConfigured(): boolean {
  return getNotionConfig().configured;
}

/**
 * CSRF state for the OAuth round-trip. Notion's OAuth does not support PKCE
 * (no code_challenge), so forgery protection rests on this random state plus
 * the encrypted, expiring, user-bound cookie and the exact redirect-URI
 * binding — a documented deviation from the PKCE half of the connector contract.
 */
export function createNotionState(): string {
  return randomBytes(24).toString('base64url');
}

export function safeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function buildNotionAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL(NOTION_AUTH_URL);
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('owner', 'user');
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('state', params.state);
  return url.toString();
}

export interface NotionTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  workspace_name?: string;
  workspace_id?: string;
}

async function postNotionToken(body: Record<string, string>): Promise<NotionTokenResponse> {
  const cfg = getNotionConfig();
  const basic = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64');
  const res = await fetch(NOTION_TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`notion-token-${res.status}`);
  }
  return (await res.json()) as NotionTokenResponse;
}

export async function exchangeNotionCode(params: {
  code: string;
  redirectUri: string;
}): Promise<NotionTokenResponse> {
  return postNotionToken({
    grant_type: 'authorization_code',
    code: params.code,
    redirect_uri: params.redirectUri,
  });
}

export async function refreshNotionToken(refreshToken: string): Promise<NotionTokenResponse> {
  return postNotionToken({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });
}

export async function fetchNotionAccountEmail(accessToken: string): Promise<string | null> {
  const res = await fetch(`${NOTION_API_BASE}/users/me`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Notion-Version': NOTION_VERSION,
    },
    redirect: 'error',
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`notion-me-${res.status}`);
  }
  const data = (await res.json()) as {
    person?: { email?: string };
    bot?: { owner?: { user?: { person?: { email?: string } } } };
  };
  const direct = typeof data.person?.email === 'string' ? data.person.email : null;
  const viaBot =
    typeof data.bot?.owner?.user?.person?.email === 'string'
      ? data.bot.owner.user.person.email
      : null;
  return direct || viaBot;
}

export interface NotionStoredRecord {
  user_id: string;
  provider: string;
  account_email: string | null;
  scope: string;
  encrypted_refresh_token: string;
  encrypted_access_token: string | null;
  access_token_expires_at: string | null;
  updated_at: string;
}

export async function getNotionConnectorRecord(userId: string): Promise<NotionStoredRecord | null> {
  const cfg = getNotionConfig();
  if (!cfg.serviceKey) return null;
  const res = await fetch(
    `${cfg.supabaseUrl}/rest/v1/user_connectors?select=user_id,provider,account_email,scope,encrypted_refresh_token,encrypted_access_token,access_token_expires_at,updated_at&user_id=eq.${encodeURIComponent(
      userId
    )}&provider=eq.${NOTION_PROVIDER}&limit=1`,
    {
      headers: buildHeaders(cfg.serviceKey),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    }
  );
  if (!res.ok) {
    throw new Error(`supabase-read-${res.status}`);
  }
  const rows = (await res.json()) as NotionStoredRecord[];
  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

export async function upsertNotionConnectorRecord(params: {
  userId: string;
  accountEmail?: string | null;
  scope: string;
  refreshToken: string;
  accessToken: string;
  expiresInSec?: number;
  workspaceName?: string | null;
}): Promise<void> {
  const cfg = getNotionConfig();
  if (!cfg.serviceKey) throw new Error('supabase-not-configured');

  const expiresAt = new Date(
    Date.now() + Math.max(60, (params.expiresInSec || 3600) - 60) * 1000
  ).toISOString();

  const row = {
    user_id: params.userId,
    provider: NOTION_PROVIDER,
    account_email: params.accountEmail ?? null,
    scope: params.scope,
    encrypted_refresh_token: encryptSecret(params.refreshToken),
    encrypted_access_token: encryptSecret(params.accessToken),
    access_token_expires_at: expiresAt,
    updated_at: new Date().toISOString(),
  };

  const res = await fetch(`${cfg.supabaseUrl}/rest/v1/user_connectors?on_conflict=user_id,provider`, {
    method: 'POST',
    headers: {
      ...buildHeaders(cfg.serviceKey),
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify(row),
    redirect: 'error',
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`supabase-write-${res.status}`);
  }
}

/**
 * Clears the stored Notion connection. Notion exposes no public token-revoke
 * endpoint, so revocation is limited to our storage; the granted token expires
 * at Notion's schedule or via the workspace's integration settings (documented).
 */
export async function deleteNotionConnectorRecord(userId: string): Promise<void> {
  const cfg = getNotionConfig();
  if (!cfg.serviceKey) return;
  try {
    await fetch(
      `${cfg.supabaseUrl}/rest/v1/user_connectors?user_id=eq.${encodeURIComponent(
        userId
      )}&provider=eq.${NOTION_PROVIDER}`,
      {
        method: 'DELETE',
        headers: buildHeaders(cfg.serviceKey),
        redirect: 'error',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      }
    );
  } catch {
    // Best-effort disconnect — the status endpoint will reflect the truth.
  }
}

/**
 * Returns a valid access token for a stored connection, transparently
 * refreshing it when expired (and persisting the refreshed pair encrypted).
 */
export async function resolveValidNotionAccessToken(userId: string): Promise<string | null> {
  const record = await getNotionConnectorRecord(userId);
  if (!record?.encrypted_access_token) return null;
  const accessToken = decryptSecret(record.encrypted_access_token);
  const expiringSoon =
    !record.access_token_expires_at ||
    Date.parse(record.access_token_expires_at) - Date.now() < 60_000;
  if (!expiringSoon) return accessToken;

  const refreshToken = record.encrypted_refresh_token
    ? decryptSecret(record.encrypted_refresh_token)
    : '';
  if (!refreshToken) return accessToken;
  try {
    const tokens = await refreshNotionToken(refreshToken);
    await upsertNotionConnectorRecord({
      userId,
      accountEmail: record.account_email,
      scope: record.scope || NOTION_CONNECTOR_SCOPE,
      refreshToken: tokens.refresh_token || refreshToken,
      accessToken: tokens.access_token,
      expiresInSec: tokens.expires_in,
    });
    return tokens.access_token;
  } catch {
    return accessToken;
  }
}
