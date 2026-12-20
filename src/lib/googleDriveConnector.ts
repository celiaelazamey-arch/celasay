import { createHash, randomBytes } from 'node:crypto';
import { buildHeaders } from '@/app/api/supabase/route';
import {
  classifyConnectorFailure,
  observeConnectorOperation,
  recordConnectorMetric,
} from '@/lib/connectorMetrics';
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
import { sanitizeWorkspacePath } from '@/lib/workspace';

export type { StoredConnectorRecord };

export const GOOGLE_DRIVE_PROVIDER = 'google_drive';
/** Incremental Consent: app-created & user-selected files only (non-restricted). */
export const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
/**
 * Metadata-only read (names, types, links, timestamps — never file content).
 * Owner-approved 2026-12-20: the semantic indexer must list the owner's
 * pinned workspace folder, whose files were uploaded through the Drive UI
 * and are therefore invisible under drive.file alone. Existing connections
 * need one re-consent to pick this scope up.
 */
export const GOOGLE_DRIVE_METADATA_SCOPE =
  'https://www.googleapis.com/auth/drive.metadata.readonly';
export const GOOGLE_USERINFO_EMAIL_SCOPE = 'https://www.googleapis.com/auth/userinfo.email';
export const GOOGLE_DRIVE_OAUTH_SCOPES = `${GOOGLE_DRIVE_SCOPE} ${GOOGLE_DRIVE_METADATA_SCOPE} ${GOOGLE_USERINFO_EMAIL_SCOPE}`;

/**
 * Optional Google Workspace upgrade. The Drive-only grant remains the default;
 * users explicitly choose this larger least-privilege grant from the Workspace
 * card. Gmail can read mail and create drafts, and Celasay deliberately has no
 * send API/action. Google defines the minimum draft-capable `gmail.compose`
 * scope broadly enough to send too; this provider-level limit is documented.
 * Calendar, Docs, Sheets, and Slides are read-only.
 */
export const GOOGLE_GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export const GOOGLE_GMAIL_COMPOSE_SCOPE = 'https://www.googleapis.com/auth/gmail.compose';
export const GOOGLE_CALENDAR_READONLY_SCOPE =
  'https://www.googleapis.com/auth/calendar.events.readonly';
export const GOOGLE_DOCS_READONLY_SCOPE =
  'https://www.googleapis.com/auth/documents.readonly';
export const GOOGLE_SHEETS_READONLY_SCOPE =
  'https://www.googleapis.com/auth/spreadsheets.readonly';
export const GOOGLE_SLIDES_READONLY_SCOPE =
  'https://www.googleapis.com/auth/presentations.readonly';
export const GOOGLE_WORKSPACE_SCOPES = [
  GOOGLE_GMAIL_READONLY_SCOPE,
  GOOGLE_GMAIL_COMPOSE_SCOPE,
  GOOGLE_CALENDAR_READONLY_SCOPE,
  GOOGLE_DOCS_READONLY_SCOPE,
  GOOGLE_SHEETS_READONLY_SCOPE,
  GOOGLE_SLIDES_READONLY_SCOPE,
] as const;
export const GOOGLE_WORKSPACE_OAUTH_SCOPES = [
  GOOGLE_DRIVE_SCOPE,
  GOOGLE_DRIVE_METADATA_SCOPE,
  GOOGLE_USERINFO_EMAIL_SCOPE,
  ...GOOGLE_WORKSPACE_SCOPES,
].join(' ');
export const GOOGLE_DRIVE_WORKSPACE_FOLDER = 'Celasay Arena Workspace';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';
const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_DRIVE_API = 'https://www.googleapis.com/drive/v3';
const GOOGLE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const UPSTREAM_TIMEOUT_MS = 8000;

export interface GoogleDriveConfig {
  clientId: string;
  clientSecret: string;
  supabaseUrl: string;
  serviceKey: string;
  configured: boolean;
  /**
   * Optional fixed folder the owner has chosen as the workspace root.
   *
   * Unset by default: the connector keeps auto-creating and using
   * `Celasay Arena Workspace` exactly as before. When set, the connector reads
   * and writes in this folder instead of creating one, which lets an owner point
   * the system at a folder they already organise themselves.
   */
  pinnedFolderId: string | null;
}

export function getGoogleDriveConfig(): GoogleDriveConfig {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  // Only an unambiguous Drive folder id is accepted. Anything else is treated as
  // unset, so a malformed value can never redirect the connector silently.
  const rawPinned = (process.env.GOOGLE_DRIVE_PINNED_FOLDER_ID || '').trim();
  const pinnedFolderId = /^[A-Za-z0-9_-]{10,100}$/.test(rawPinned) ? rawPinned : null;

  return {
    clientId,
    clientSecret,
    supabaseUrl,
    serviceKey,
    configured: Boolean(
      clientId && clientSecret && serviceKey && isTokenEncryptionConfigured()
    ),
    pinnedFolderId,
  };
}

export function isGoogleDriveConfigured(): boolean {
  return getGoogleDriveConfig().configured;
}

export function createPkceAndState(): {
  state: string;
  codeVerifier: string;
  codeChallenge: string;
} {
  const state = randomBytes(24).toString('base64url');
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
  return { state, codeVerifier, codeChallenge };
}

export function buildGoogleDriveAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  loginHint?: string;
  /** Defaults to the narrow Drive grant; the Workspace upgrade passes its explicit scope set. */
  scopes?: string;
}): string {
  const url = new URL(GOOGLE_AUTH_URL);
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', params.scopes || GOOGLE_DRIVE_OAUTH_SCOPES);
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', params.state);
  if (params.loginHint) {
    url.searchParams.set('login_hint', params.loginHint);
  }
  return url.toString();
}

export interface GoogleTokenPayload {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
}

async function exchangeGoogleDriveCodeUnobserved(params: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<GoogleTokenPayload> {
  const cfg = getGoogleDriveConfig();
  const body = new URLSearchParams({
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    code: params.code,
    code_verifier: params.codeVerifier,
    redirect_uri: params.redirectUri,
    grant_type: 'authorization_code',
  });
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    redirect: 'error',
  });
  const data = (await res.json().catch(() => null)) as
    | (GoogleTokenPayload & { error?: string; error_description?: string })
    | null;
  if (!res.ok || !data?.access_token) {
    throw new Error(data?.error_description || data?.error || `token-exchange-${res.status}`);
  }
  return data;
}

export function exchangeGoogleDriveCode(params: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<GoogleTokenPayload> {
  return observeConnectorOperation('google-drive', 'oauth-exchange', () =>
    exchangeGoogleDriveCodeUnobserved(params)
  );
}

async function refreshGoogleDriveTokenUnobserved(refreshToken: string): Promise<GoogleTokenPayload> {
  const cfg = getGoogleDriveConfig();
  const body = new URLSearchParams({
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    redirect: 'error',
  });
  const data = (await res.json().catch(() => null)) as
    | (GoogleTokenPayload & { error?: string; error_description?: string })
    | null;
  if (!res.ok || !data?.access_token) {
    throw new Error(data?.error_description || data?.error || `token-refresh-${res.status}`);
  }
  return data;
}

export function refreshGoogleDriveToken(refreshToken: string): Promise<GoogleTokenPayload> {
  return observeConnectorOperation('google-drive', 'refresh', () =>
    refreshGoogleDriveTokenUnobserved(refreshToken)
  );
}

export async function fetchGoogleUserEmail(accessToken: string): Promise<string | null> {
  const started = Date.now();
  try {
    const res = await fetch(GOOGLE_USERINFO_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(4000),
      redirect: 'error',
    });
    if (!res.ok) {
      recordConnectorMetric(
        'google-drive',
        res.status === 429 ? 'rate-limited' : 'failure',
        Date.now() - started
      );
      return null;
    }
    const data = (await res.json()) as { email?: string };
    recordConnectorMetric('google-drive', 'success', Date.now() - started);
    return typeof data?.email === 'string' ? data.email : null;
  } catch (error) {
    recordConnectorMetric(
      'google-drive',
      classifyConnectorFailure(error, 'read'),
      Date.now() - started
    );
    return null;
  }
}

/**
 * True only when an owner identity is CONFIGURED and this user is not it.
 * When no owner identity is configured, the pinned folder is not reachable
 * by configuration alone: ensureWorkspaceFolderUnobserved admits it only
 * after probing with the caller's own token, and Drive refuses tokens that
 * neither own nor are shared into the folder — so one account can never be
 * routed into another's pinned folder by id alone.
 */
function pinnedFolderHardBlocked(userId: string): boolean {
  const owner = process.env.CELASAY_OWNER_ID?.trim();
  return Boolean(owner && userId !== owner);
}

export async function getDriveConnectorRecord(
  userId: string
): Promise<StoredConnectorRecord | null> {
  const cfg = getGoogleDriveConfig();
  const record = await getConnectorRecord(
    { supabaseUrl: cfg.supabaseUrl, serviceKey: cfg.serviceKey },
    userId,
    GOOGLE_DRIVE_PROVIDER
  );
  if (record?.drive_folder_id && record.drive_folder_id === cfg.pinnedFolderId &&
      pinnedFolderHardBlocked(userId)) return { ...record, drive_folder_id: null };
  return record;
}

export async function upsertDriveConnectorRecord(params: {
  userId: string;
  accountEmail?: string | null;
  scope: string;
  refreshToken: string;
  accessToken: string;
  expiresInSec?: number;
  driveFolderId?: string | null;
}): Promise<void> {
  const cfg = getGoogleDriveConfig();
  const expiresAt = new Date(
    Date.now() + Math.max(60, (params.expiresInSec || 3600) - 60) * 1000
  ).toISOString();
  await upsertConnectorRecord(
    { supabaseUrl: cfg.supabaseUrl, serviceKey: cfg.serviceKey },
    {
      userId: params.userId,
      provider: GOOGLE_DRIVE_PROVIDER,
      accountEmail: params.accountEmail ?? null,
      scope: params.scope,
      refreshToken: params.refreshToken,
      accessToken: params.accessToken,
      expiresAt,
      ...(params.driveFolderId !== undefined
        ? { extra: { drive_folder_id: params.driveFolderId } }
        : {}),
    }
  );
}

export async function updateDriveFolderCache(
  userId: string,
  folderId: string
): Promise<void> {
  const cfg = getGoogleDriveConfig();
  if (!cfg.serviceKey) return;
  await fetch(
    `${cfg.supabaseUrl}/rest/v1/user_connectors?user_id=eq.${encodeURIComponent(
      userId
    )}&provider=eq.${GOOGLE_DRIVE_PROVIDER}`,
    {
      method: 'PATCH',
      headers: buildHeaders(cfg.serviceKey),
      body: JSON.stringify({
        drive_folder_id: folderId,
        updated_at: new Date().toISOString(),
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    }
  ).catch(() => {});
}

async function deleteDriveConnectorRecordUnobserved(userId: string): Promise<void> {
  const cfg = getGoogleDriveConfig();
  if (!cfg.serviceKey) return;

  try {
    const existing = await getDriveConnectorRecord(userId);
    if (existing?.encrypted_refresh_token && isTokenEncryptionConfigured()) {
      const refresh = decryptSecret(existing.encrypted_refresh_token);
      await fetch(GOOGLE_REVOKE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: refresh }).toString(),
        signal: AbortSignal.timeout(4000),
        redirect: 'error',
      }).catch(() => {});
    }
  } catch {
    // Best-effort token revocation; always remove local row.
  }

  const ok = await deleteConnectorRecord(
    { supabaseUrl: cfg.supabaseUrl, serviceKey: cfg.serviceKey },
    userId,
    GOOGLE_DRIVE_PROVIDER
  );
  if (!ok) {
    throw new Error('supabase-delete-failed');
  }
}

export function deleteDriveConnectorRecord(userId: string): Promise<void> {
  return observeConnectorOperation('google-drive', 'revoke', () =>
    deleteDriveConnectorRecordUnobserved(userId)
  );
}

export async function resolveValidDriveAccessToken(
  userId: string
): Promise<{ accessToken: string; record: StoredConnectorRecord } | null> {
  const record = await getDriveConnectorRecord(userId);
  if (!record) return null;

  if (
    record.encrypted_access_token &&
    record.access_token_expires_at &&
    new Date(record.access_token_expires_at).getTime() > Date.now() + 60_000
  ) {
    try {
      const opened = decryptSecretWithMetadata(record.encrypted_access_token);
      if (opened.needsReencryption) {
        const cfg = getGoogleDriveConfig();
        if (cfg.serviceKey) {
          await rotateConnectorRecordSnapshot(
            { supabaseUrl: cfg.supabaseUrl, serviceKey: cfg.serviceKey },
            record
          ).catch(() => {});
        }
      }
      return { accessToken: opened.plaintext, record };
    } catch {
      // Fall through to refresh token exchange.
    }
  }

  const refreshToken = decryptSecret(record.encrypted_refresh_token);
  const refreshed = await refreshGoogleDriveToken(refreshToken);
  const nextRefresh = refreshed.refresh_token || refreshToken;
  await upsertDriveConnectorRecord({
    userId,
    accountEmail: record.account_email,
    scope: refreshed.scope || record.scope,
    refreshToken: nextRefresh,
    accessToken: refreshed.access_token,
    expiresInSec: refreshed.expires_in,
    driveFolderId: record.drive_folder_id,
  });

  return { accessToken: refreshed.access_token, record };
}

export interface DriveFileSummary {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
}

async function ensureWorkspaceFolderUnobserved(
  accessToken: string,
  cachedFolderId: string | null | undefined,
  userId: string
): Promise<{ id: string; webViewLink: string }> {
  // A folder pinned by the owner wins over everything: the system must use the
  // folder they chose, not one it once created for itself.
  //
  // Owner gate (owner-approved 2026-12-20): a CONFIGURED CELASAY_OWNER_ID that
  // does not match the caller hard-blocks the pin — multi-account deployments
  // keep the strict guard and never even probe. When no owner identity is
  // configured (or the caller IS the owner), the pin is admitted only after a
  // probe with the caller's own token proves the folder is visible to that
  // token; Drive refuses tokens that neither own nor are shared into the
  // folder, so the probe cannot route one account into another's folder.
  const pinned = getGoogleDriveConfig().pinnedFolderId;
  const ownerEnv = process.env.CELASAY_OWNER_ID?.trim();
  const hardBlocked = Boolean(ownerEnv && userId !== ownerEnv);
  if (hardBlocked && cachedFolderId === pinned) cachedFolderId = null;
  if (pinned && !hardBlocked) {
    if (ownerEnv && userId === ownerEnv) {
      return {
        id: pinned,
        webViewLink: `https://drive.google.com/drive/folders/${encodeURIComponent(pinned)}`,
      };
    }
    const probe = await fetch(
      `${GOOGLE_DRIVE_API}/files/${encodeURIComponent(pinned)}?fields=id,trashed,webViewLink`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        redirect: 'error',
      }
    ).catch(() => null);
    if (probe?.ok) {
      const f = (await probe.json()) as {
        id?: string;
        trashed?: boolean;
        webViewLink?: string;
      };
      if (f.id && !f.trashed) {
        return {
          id: f.id,
          webViewLink:
            f.webViewLink || `https://drive.google.com/drive/folders/${encodeURIComponent(f.id)}`,
        };
      }
    }
    // Probe failed: this token cannot see the pinned folder — fall through to
    // the caller's own cached/search/created folder exactly as before.
  }

  if (cachedFolderId) {
    const check = await fetch(
      `${GOOGLE_DRIVE_API}/files/${encodeURIComponent(
        cachedFolderId
      )}?fields=id,trashed,webViewLink`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        redirect: 'error',
      }
    ).catch(() => null);
    if (check?.ok) {
      const f = (await check.json()) as { id?: string; trashed?: boolean; webViewLink?: string };
      if (f.id && !f.trashed) {
        return {
          id: f.id,
          webViewLink:
            f.webViewLink || `https://drive.google.com/drive/folders/${encodeURIComponent(f.id)}`,
        };
      }
    }
  }

  const q = `name = '${GOOGLE_DRIVE_WORKSPACE_FOLDER}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const searchRes = await fetch(
    `${GOOGLE_DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,webViewLink)&pageSize=1`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      redirect: 'error',
    }
  );
  if (searchRes.ok) {
    const data = (await searchRes.json()) as {
      files?: { id: string; webViewLink?: string }[];
    };
    const found = data.files?.[0];
    if (found?.id && found.id !== pinned) {
      return {
        id: found.id,
        webViewLink:
          found.webViewLink ||
          `https://drive.google.com/drive/folders/${encodeURIComponent(found.id)}`,
      };
    }
  }

  const createRes = await fetch(`${GOOGLE_DRIVE_API}/files?fields=id,webViewLink`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: GOOGLE_DRIVE_WORKSPACE_FOLDER,
      mimeType: 'application/vnd.google-apps.folder',
    }),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    redirect: 'error',
  });
  if (!createRes.ok) {
    throw new Error(`drive-folder-create-${createRes.status}`);
  }
  const created = (await createRes.json()) as { id: string; webViewLink?: string };
  return {
    id: created.id,
    webViewLink:
      created.webViewLink ||
      `https://drive.google.com/drive/folders/${encodeURIComponent(created.id)}`,
  };
}

export function ensureWorkspaceFolder(
  accessToken: string,
  cachedFolderId: string | null | undefined,
  userId: string
): Promise<{ id: string; webViewLink: string }> {
  return observeConnectorOperation('google-drive', 'read', () =>
    ensureWorkspaceFolderUnobserved(accessToken, cachedFolderId, userId)
  );
}

async function listDriveWorkspaceFilesUnobserved(
  accessToken: string,
  folderId: string
): Promise<DriveFileSummary[]> {
  const safeFolder = folderId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeFolder) return [];
  const q = `'${safeFolder}' in parents and trashed = false`;
  const res = await fetch(
    `${GOOGLE_DRIVE_API}/files?q=${encodeURIComponent(
      q
    )}&fields=files(id,name,mimeType,modifiedTime,webViewLink)&orderBy=modifiedTime desc&pageSize=30`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      redirect: 'error',
    }
  );
  if (!res.ok) {
    throw new Error(`drive-list-${res.status}`);
  }
  const data = (await res.json()) as { files?: DriveFileSummary[] };
  return Array.isArray(data.files) ? data.files : [];
}

export function listDriveWorkspaceFiles(
  accessToken: string,
  folderId: string
): Promise<DriveFileSummary[]> {
  return observeConnectorOperation('google-drive', 'read', () =>
    listDriveWorkspaceFilesUnobserved(accessToken, folderId)
  );
}

function contentTypeForPath(path: string): string {
  if (/\.html?$/i.test(path)) return 'text/html; charset=utf-8';
  if (/\.css$/i.test(path)) return 'text/css; charset=utf-8';
  if (/\.(?:js|mjs|cjs|ts|tsx|jsx)$/i.test(path)) return 'text/javascript; charset=utf-8';
  if (/\.json$/i.test(path)) return 'application/json; charset=utf-8';
  if (/\.md$/i.test(path)) return 'text/markdown; charset=utf-8';
  return 'text/plain; charset=utf-8';
}

async function syncWorkspaceFilesToDriveUnobserved(
  accessToken: string,
  folderId: string,
  files: { path: string; content: string }[]
): Promise<DriveFileSummary[]> {
  const sanitized = files
    .map((f) => {
      const cleanPath = sanitizeWorkspacePath(f.path);
      if (!cleanPath) return null;
      return { path: cleanPath, content: f.content.slice(0, 300_000) };
    })
    .filter((f): f is { path: string; content: string } => f !== null)
    .slice(0, 50);

  const existing = await listDriveWorkspaceFiles(accessToken, folderId);
  const existingByName = new Map(existing.map((f) => [f.name, f.id]));
  const synced: DriveFileSummary[] = [];

  for (const file of sanitized) {
    const existingId = existingByName.get(file.path);
    const boundary = `celasay_${randomBytes(12).toString('hex')}`;
    const metadata = existingId
      ? { name: file.path }
      : { name: file.path, parents: [folderId] };
    const multipartBody = [
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      JSON.stringify(metadata),
      `--${boundary}`,
      `Content-Type: ${contentTypeForPath(file.path)}`,
      '',
      file.content,
      `--${boundary}--`,
    ].join('\r\n');

    const endpoint = existingId
      ? `${GOOGLE_UPLOAD_API}/files/${encodeURIComponent(existingId)}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink`
      : `${GOOGLE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink`;

    const res = await fetch(endpoint, {
      method: existingId ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      redirect: 'error',
    });
    if (!res.ok) {
      throw new Error(`drive-upload-${res.status}`);
    }
    const uploaded = (await res.json()) as DriveFileSummary;
    synced.push(uploaded);
  }

  return synced;
}

export function syncWorkspaceFilesToDrive(
  accessToken: string,
  folderId: string,
  files: { path: string; content: string }[]
): Promise<DriveFileSummary[]> {
  return observeConnectorOperation('google-drive', 'write', () =>
    syncWorkspaceFilesToDriveUnobserved(accessToken, folderId, files)
  );
}
