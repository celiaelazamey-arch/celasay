import { randomBytes } from 'node:crypto';
import { observeConnectorOperation } from '@/lib/connectorMetrics';
import { DEFAULT_SUPABASE_URL } from '@/lib/supabaseConfig';
import {
  decryptSecretWithMetadata,
  isTokenEncryptionConfigured,
} from '@/lib/tokenEncryption';
import {
  deleteConnectorRecord,
  getConnectorRecord,
  rotateConnectorRecordSnapshot,
  upsertConnectorRecord,
  type StoredConnectorRecord,
} from '@/lib/userConnectorsStore';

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

async function postNotionToken(
  body: Record<string, string>,
  operation: 'oauth-exchange' | 'refresh'
): Promise<NotionTokenResponse> {
  return observeConnectorOperation('notion', operation, async () => {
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
  });
}

export async function exchangeNotionCode(params: {
  code: string;
  redirectUri: string;
}): Promise<NotionTokenResponse> {
  return postNotionToken(
    {
      grant_type: 'authorization_code',
      code: params.code,
      redirect_uri: params.redirectUri,
    },
    'oauth-exchange'
  );
}

export async function refreshNotionToken(refreshToken: string): Promise<NotionTokenResponse> {
  return postNotionToken(
    {
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    },
    'refresh'
  );
}

export function fetchNotionAccountEmail(accessToken: string): Promise<string | null> {
  return observeConnectorOperation('notion', 'read', async () => {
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
  });
}

export type NotionStoredRecord = StoredConnectorRecord;

export async function getNotionConnectorRecord(userId: string): Promise<NotionStoredRecord | null> {
  const cfg = getNotionConfig();
  return getConnectorRecord(
    { supabaseUrl: cfg.supabaseUrl, serviceKey: cfg.serviceKey },
    userId,
    NOTION_PROVIDER
  );
}

export async function upsertNotionConnectorRecord(params: {
  userId: string;
  accountEmail?: string | null;
  scope: string;
  refreshToken: string;
  accessToken: string;
  expiresInSec?: number;
}): Promise<void> {
  const cfg = getNotionConfig();
  const expiresAt = new Date(
    Date.now() + Math.max(60, (params.expiresInSec || 3600) - 60) * 1000
  ).toISOString();
  await upsertConnectorRecord(
    { supabaseUrl: cfg.supabaseUrl, serviceKey: cfg.serviceKey },
    {
      userId: params.userId,
      provider: NOTION_PROVIDER,
      accountEmail: params.accountEmail ?? null,
      scope: params.scope,
      refreshToken: params.refreshToken,
      accessToken: params.accessToken,
      expiresAt,
    }
  );
}

/**
 * Clears the stored Notion connection and reports whether it was actually
 * removed. Notion exposes no public token-revoke endpoint, so revocation stops
 * at our storage; the status endpoint remains the source of truth.
 */
export function deleteNotionConnectorRecord(userId: string): Promise<boolean> {
  return observeConnectorOperation('notion', 'revoke', async () => {
    const cfg = getNotionConfig();
    return deleteConnectorRecord(
      { supabaseUrl: cfg.supabaseUrl, serviceKey: cfg.serviceKey },
      userId,
      NOTION_PROVIDER
    );
  });
}

/**
 * Returns a valid access token for a stored connection, transparently
 * refreshing it when expired (and persisting the refreshed pair encrypted).
 */
export async function resolveValidNotionAccessToken(userId: string): Promise<string | null> {
  const record = await getNotionConnectorRecord(userId);
  if (!record?.encrypted_access_token) return null;

  const rotateSnapshotIfNeeded = async (needsRotation: boolean): Promise<void> => {
    if (!needsRotation) return;
    const cfg = getNotionConfig();
    if (cfg.serviceKey) {
      await rotateConnectorRecordSnapshot(
        { supabaseUrl: cfg.supabaseUrl, serviceKey: cfg.serviceKey },
        record
      ).catch(() => {});
    }
  };

  let accessToken: string | null = null;
  let accessNeedsRotation = false;
  try {
    const opened = decryptSecretWithMetadata(record.encrypted_access_token);
    accessToken = opened.plaintext;
    accessNeedsRotation = opened.needsReencryption;
  } catch {
    // Fall through to refresh-token recovery when available.
  }

  const expiringSoon =
    !record.access_token_expires_at ||
    Date.parse(record.access_token_expires_at) - Date.now() < 60_000;
  if (accessToken !== null && !expiringSoon) {
    await rotateSnapshotIfNeeded(accessNeedsRotation);
    return accessToken;
  }

  let refreshToken = '';
  let refreshNeedsRotation = false;
  if (record.encrypted_refresh_token) {
    try {
      const openedRefresh = decryptSecretWithMetadata(record.encrypted_refresh_token);
      refreshToken = openedRefresh.plaintext;
      refreshNeedsRotation = openedRefresh.needsReencryption;
    } catch {
      refreshToken = '';
    }
  }
  if (!refreshToken) {
    if (accessToken !== null) {
      await rotateSnapshotIfNeeded(accessNeedsRotation || refreshNeedsRotation);
    }
    return accessToken;
  }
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
