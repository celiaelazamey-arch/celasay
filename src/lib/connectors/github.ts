import { randomBytes } from 'node:crypto';
import { observeConnectorOperation } from '@/lib/connectorMetrics';
import { DEFAULT_SUPABASE_URL } from '@/lib/supabaseConfig';
import {
  decryptSecret,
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

export const GITHUB_CONNECTOR_PROVIDER = 'github';
/** Identity-only scopes (least privilege) — repo/workflow scopes require explicit suite upgrade. */
export const GITHUB_CONNECTOR_SCOPE = 'read:user user:email';

/**
 * Incremental OAuth upgrade scopes for the comprehensive GitHub integration:
 * - `read:user user:email`: verified account identity binding
 * - `repo`: repositories, branches, commits, pull requests, issues, and Actions run controls
 * - `workflow`: GitHub Actions workflow file management (`.github/workflows/*`)
 *
 * Intentionally excluded by least privilege: `delete_repo`, `admin:org`,
 * `write:org`, `admin:repo_hook`.
 */
export const GITHUB_SUITE_SCOPES = ['read:user', 'user:email', 'repo', 'workflow'] as const;
export const GITHUB_SUITE_SCOPE = GITHUB_SUITE_SCOPES.join(' ');

export type GitHubSuiteService = 'repositories' | 'pull_requests' | 'issues' | 'actions';

export const GITHUB_SERVICE_SCOPES: Record<GitHubSuiteService, readonly string[]> = {
  repositories: ['repo'],
  pull_requests: ['repo'],
  issues: ['repo'],
  actions: ['repo', 'workflow'],
};

const GITHUB_AUTH_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_API_BASE = 'https://api.github.com';
const GITHUB_API_VERSION = '2022-11-28';
const UPSTREAM_TIMEOUT_MS = 8000;

export interface GitHubConnectorConfig {
  clientId: string;
  clientSecret: string;
  supabaseUrl: string;
  serviceKey: string;
  configured: boolean;
}

/** GitHub token responses use commas; authorize URLs use spaces. Handle both cleanly. */
export function splitGitHubScopes(scope: string): Set<string> {
  return new Set(
    scope
      .split(/[\s,]+/)
      .map((item) => item.trim())
      .filter(Boolean)
  );
}

export function missingGitHubScopes(
  grantedScope: string,
  required: readonly string[] = GITHUB_SUITE_SCOPES
): string[] {
  const granted = splitGitHubScopes(grantedScope);
  return required.filter((scope) => !granted.has(scope));
}

export function githubServiceGrants(scope: string): Record<GitHubSuiteService, boolean> {
  return {
    repositories: missingGitHubScopes(scope, GITHUB_SERVICE_SCOPES.repositories).length === 0,
    pull_requests: missingGitHubScopes(scope, GITHUB_SERVICE_SCOPES.pull_requests).length === 0,
    issues: missingGitHubScopes(scope, GITHUB_SERVICE_SCOPES.issues).length === 0,
    actions: missingGitHubScopes(scope, GITHUB_SERVICE_SCOPES.actions).length === 0,
  };
}

/** Silent gate: `configured` is true only when every requirement is present. */
export function getGitHubConfig(): GitHubConnectorConfig {
  const clientId = (process.env.GITHUB_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GITHUB_CLIENT_SECRET || '').trim();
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

export function isGitHubConfigured(): boolean {
  return getGitHubConfig().configured;
}

/**
 * CSRF state for the round-trip. GitHub OAuth Apps do not document PKCE
 * support, so — like Notion — forgery protection is the random state sealed
 * (AES-256-GCM) into a short-lived user-bound cookie + exact redirect binding.
 */
export function createGitHubState(): string {
  return randomBytes(24).toString('base64url');
}

export function buildGitHubAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  scope?: string;
}): string {
  const url = new URL(GITHUB_AUTH_URL);
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('scope', params.scope || GITHUB_CONNECTOR_SCOPE);
  url.searchParams.set('state', params.state);
  return url.toString();
}

export interface GitHubTokenResponse {
  access_token: string;
  token_type?: string;
  scope?: string;
  error?: string;
  error_description?: string;
}

export function exchangeGitHubCode(params: {
  code: string;
  redirectUri: string;
}): Promise<GitHubTokenResponse> {
  return observeConnectorOperation('github', 'oauth-exchange', async () => {
    const cfg = getGitHubConfig();
    const res = await fetch(GITHUB_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        code: params.code,
        redirect_uri: params.redirectUri,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`github-token-${res.status}`);
    }
    const data = (await res.json()) as GitHubTokenResponse;
    if (!data.access_token || data.error) {
      throw new Error(`github-token-${data.error || 'invalid'}`);
    }
    return data;
  });
}

async function fetchGitHubAccountUnobserved(
  accessToken: string
): Promise<{ login: string | null; email: string | null }> {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': GITHUB_API_VERSION,
  };
  const res = await fetch(`${GITHUB_API_BASE}/user`, {
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`github-user-${res.status}`);
  }
  const user = (await res.json()) as { login?: string; email?: string | null };
  let email = typeof user.email === 'string' && user.email ? user.email : null;
  if (!email) {
    // Private inboxes: fall back to the verified primary address.
    try {
      const emailsRes = await fetch(`${GITHUB_API_BASE}/user/emails`, {
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
      if (emailsRes.ok) {
        const emails = (await emailsRes.json()) as {
          email?: string;
          primary?: boolean;
          verified?: boolean;
        }[];
        const chosen = Array.isArray(emails)
          ? emails.find((e) => e.primary && e.verified) || emails.find((e) => e.verified)
          : null;
        if (chosen?.email) email = chosen.email;
      }
    } catch {
      // Identity still binds via the login when the inbox stays private.
    }
  }
  return { login: typeof user.login === 'string' ? user.login : null, email };
}

export function fetchGitHubAccount(
  accessToken: string
): Promise<{ login: string | null; email: string | null }> {
  return observeConnectorOperation('github', 'read', () =>
    fetchGitHubAccountUnobserved(accessToken)
  );
}

export type GitHubStoredRecord = StoredConnectorRecord;

export async function getGitHubConnectorRecord(
  userId: string
): Promise<GitHubStoredRecord | null> {
  const cfg = getGitHubConfig();
  return getConnectorRecord(
    { supabaseUrl: cfg.supabaseUrl, serviceKey: cfg.serviceKey },
    userId,
    GITHUB_CONNECTOR_PROVIDER
  );
}

/**
 * Resolves the stored GitHub OAuth access token for API operations.
 * GitHub OAuth-App tokens do not expire and carry no refresh token, so this
 * decrypts the sealed token and opportunistically re-encrypts it under the
 * active `TOKEN_ENCRYPTION_KEY` via CAS if a key rotation is in progress.
 */
export async function resolveGitHubAccessToken(
  userId: string
): Promise<{ accessToken: string; record: GitHubStoredRecord } | null> {
  const record = await getGitHubConnectorRecord(userId);
  if (!record?.encrypted_access_token || !isTokenEncryptionConfigured()) return null;

  try {
    const opened = decryptSecretWithMetadata(record.encrypted_access_token);
    if (!opened.plaintext) return null;
    if (opened.needsReencryption) {
      const cfg = getGitHubConfig();
      if (cfg.serviceKey) {
        await rotateConnectorRecordSnapshot(
          { supabaseUrl: cfg.supabaseUrl, serviceKey: cfg.serviceKey },
          record
        ).catch(() => {});
      }
    }
    return { accessToken: opened.plaintext, record };
  } catch {
    return null;
  }
}

/**
 * Persists the GitHub connection. GitHub OAuth-App tokens do not expire and
 * have no refresh token: `expiresAt` is `null` and the refresh slot stores an
 * empty sealed value (honest "none"), never the access token itself.
 * `accountIdentity` stores the verified email, or the login when the inbox
 * is private.
 */
export async function upsertGitHubConnectorRecord(params: {
  userId: string;
  accountIdentity: string | null;
  scope: string;
  accessToken: string;
}): Promise<void> {
  const cfg = getGitHubConfig();
  await upsertConnectorRecord(
    { supabaseUrl: cfg.supabaseUrl, serviceKey: cfg.serviceKey },
    {
      userId: params.userId,
      provider: GITHUB_CONNECTOR_PROVIDER,
      accountEmail: params.accountIdentity,
      scope: params.scope,
      refreshToken: '',
      accessToken: params.accessToken,
      expiresAt: null,
    }
  );
}

/** Best-effort token revocation at GitHub, then authoritative local delete. */
async function deleteGitHubConnectorRecordUnobserved(userId: string): Promise<boolean> {
  const cfg = getGitHubConfig();
  try {
    const existing = await getGitHubConnectorRecord(userId);
    if (existing?.encrypted_access_token && isTokenEncryptionConfigured()) {
      const accessToken = decryptSecret(existing.encrypted_access_token);
      if (accessToken) {
        const basic = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64');
        await fetch(`${GITHUB_API_BASE}/applications/${encodeURIComponent(cfg.clientId)}/token`, {
          method: 'DELETE',
          headers: {
            Authorization: `Basic ${basic}`,
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ access_token: accessToken }),
          redirect: 'error',
          signal: AbortSignal.timeout(4000),
        }).catch(() => {});
      }
    }
  } catch {
    // Best-effort revocation; local row removal is authoritative for us.
  }
  return deleteConnectorRecord(
    { supabaseUrl: cfg.supabaseUrl, serviceKey: cfg.serviceKey },
    userId,
    GITHUB_CONNECTOR_PROVIDER
  );
}

export function deleteGitHubConnectorRecord(userId: string): Promise<boolean> {
  return observeConnectorOperation('github', 'revoke', () =>
    deleteGitHubConnectorRecordUnobserved(userId)
  );
}
