import { buildHeaders } from '@/app/api/supabase/route';
import {
  canDecryptWithActiveKeyOnly,
  decryptSecretWithMetadata,
  encryptSecret,
  isTokenEncryptionConfigured,
  reencryptSecretIfNeeded,
} from '@/lib/tokenEncryption';

const UPSTREAM_TIMEOUT_MS = 8000;

/**
 * Shared `user_connectors` data access for ALL connectors (S3 refactor).
 *
 * Every provider stores its tokens the same way: AES-256-GCM (`v1:iv:tag:ct`),
 * keyed by (user_id, provider), with presence-only reads. Centralizing this
 * means a new connector cannot fork the storage contract or leak raw tokens.
 */

export interface StoredConnectorRecord {
  user_id: string;
  provider: string;
  account_email: string | null;
  scope: string;
  encrypted_refresh_token: string;
  encrypted_access_token: string | null;
  access_token_expires_at: string | null;
  drive_folder_id?: string | null;
  updated_at: string;
}

export interface ConnectorStoreEnv {
  supabaseUrl: string;
  serviceKey: string;
}

const SELECT_FIELDS =
  'user_id,provider,account_email,scope,encrypted_refresh_token,encrypted_access_token,access_token_expires_at,drive_folder_id,updated_at';

export async function getConnectorRecord(
  env: ConnectorStoreEnv,
  userId: string,
  provider: string
): Promise<StoredConnectorRecord | null> {
  if (!env.serviceKey) return null;
  const res = await fetch(
    `${env.supabaseUrl}/rest/v1/user_connectors?select=${SELECT_FIELDS}&user_id=eq.${encodeURIComponent(
      userId
    )}&provider=eq.${encodeURIComponent(provider)}&limit=1`,
    {
      headers: buildHeaders(env.serviceKey),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    }
  );
  if (!res.ok) {
    throw new Error(`supabase-read-${res.status}`);
  }
  const rows = (await res.json()) as StoredConnectorRecord[];
  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

export async function upsertConnectorRecord(
  env: ConnectorStoreEnv,
  params: {
    userId: string;
    provider: string;
    accountEmail?: string | null;
    scope: string;
    refreshToken: string;
    accessToken: string;
    /** Explicit expiry; `null` means the provider issues non-expiring tokens. */
    expiresAt: string | null;
    /** Provider-specific columns (e.g. `drive_folder_id`) merged into the row. */
    extra?: Record<string, unknown>;
  }
): Promise<void> {
  if (!env.serviceKey) throw new Error('supabase-not-configured');

  const row = {
    user_id: params.userId,
    provider: params.provider,
    account_email: params.accountEmail ?? null,
    scope: params.scope,
    encrypted_refresh_token: encryptSecret(params.refreshToken),
    encrypted_access_token: encryptSecret(params.accessToken),
    access_token_expires_at: params.expiresAt,
    ...(params.extra ?? {}),
    updated_at: new Date().toISOString(),
  };

  const res = await fetch(`${env.supabaseUrl}/rest/v1/user_connectors?on_conflict=user_id,provider`, {
    method: 'POST',
    headers: {
      ...buildHeaders(env.serviceKey),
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

/** Refresh only the token fields of the exact snapshot; never insert a deleted row. */
export async function updateConnectorTokensSnapshot(
  env: ConnectorStoreEnv,
  snapshot: StoredConnectorRecord,
  tokens: { refreshToken: string; accessToken: string; expiresAt: string }
): Promise<StoredConnectorRecord | null> {
  if (!env.serviceKey) throw new Error('supabase-not-configured');
  const accessFilter = snapshot.encrypted_access_token === null
    ? 'encrypted_access_token=is.null'
    : `encrypted_access_token=eq.${encodeURIComponent(snapshot.encrypted_access_token)}`;
  const query = [
    `select=${SELECT_FIELDS}`,
    `user_id=eq.${encodeURIComponent(snapshot.user_id)}`,
    `provider=eq.${encodeURIComponent(snapshot.provider)}`,
    `updated_at=eq.${encodeURIComponent(snapshot.updated_at)}`,
    `encrypted_refresh_token=eq.${encodeURIComponent(snapshot.encrypted_refresh_token)}`,
    accessFilter,
  ].join('&');
  const res = await fetch(`${env.supabaseUrl}/rest/v1/user_connectors?${query}`, {
    method: 'PATCH',
    headers: { ...buildHeaders(env.serviceKey), Prefer: 'return=representation' },
    body: JSON.stringify({
      encrypted_refresh_token: encryptSecret(tokens.refreshToken),
      encrypted_access_token: encryptSecret(tokens.accessToken),
      access_token_expires_at: tokens.expiresAt,
      updated_at: new Date().toISOString(),
    }),
    redirect: 'error', signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`supabase-write-${res.status}`);
  const rows: unknown = await res.json();
  if (!Array.isArray(rows)) throw new Error('supabase-invalid-response');
  return rows[0] ?? null;
}

/** Removes the stored row; reports whether the delete actually succeeded. */
export async function deleteConnectorRecord(
  env: ConnectorStoreEnv,
  userId: string,
  provider: string
): Promise<boolean> {
  if (!env.serviceKey) return false;
  try {
    const res = await fetch(
      `${env.supabaseUrl}/rest/v1/user_connectors?user_id=eq.${encodeURIComponent(
        userId
      )}&provider=eq.${encodeURIComponent(provider)}`,
      {
        method: 'DELETE',
        headers: buildHeaders(env.serviceKey),
        redirect: 'error',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

export type ConnectorRotationSkipReason =
  | null
  | 'already-current'
  | 'concurrent-modification-or-delete';

export interface ConnectorKeyRotationOutcome {
  found: boolean;
  rotated: boolean;
  skippedReason: ConnectorRotationSkipReason;
}

/**
 * Compare-And-Swap (CAS) key rotation on a specific `StoredConnectorRecord`
 * snapshot:
 *
 * - Uses `PATCH` (SQL `UPDATE`, never `INSERT`/`UPSERT`), so a concurrently
 *   disconnected/deleted row is NEVER recreated.
 * - Pins `updated_at`, `encrypted_refresh_token`, and `encrypted_access_token`
 *   in the `WHERE` query predicates so if a concurrent OAuth refresh or
 *   reconnect wrote newer tokens after this snapshot was read, 0 rows match and
 *   the newer tokens are NEVER overwritten.
 */
export async function rotateConnectorRecordSnapshot(
  env: ConnectorStoreEnv,
  snapshot: Pick<
    StoredConnectorRecord,
    'user_id' | 'provider' | 'encrypted_refresh_token' | 'encrypted_access_token' | 'updated_at'
  >
): Promise<ConnectorKeyRotationOutcome> {
  if (!env.serviceKey) throw new Error('supabase-not-configured');

  const refreshRotation = reencryptSecretIfNeeded(snapshot.encrypted_refresh_token);
  const accessRotation =
    typeof snapshot.encrypted_access_token === 'string' && snapshot.encrypted_access_token.length > 0
      ? reencryptSecretIfNeeded(snapshot.encrypted_access_token)
      : null;

  const needsWrite = refreshRotation.rotated || Boolean(accessRotation?.rotated);
  if (!needsWrite) {
    return { found: true, rotated: false, skippedReason: 'already-current' };
  }

  const patchBody: Record<string, unknown> = {
    encrypted_refresh_token: refreshRotation.ciphertext,
    encrypted_access_token: accessRotation
      ? accessRotation.ciphertext
      : snapshot.encrypted_access_token,
    updated_at: new Date().toISOString(),
  };

  const accessCasFilter =
    snapshot.encrypted_access_token === null
      ? 'encrypted_access_token=is.null'
      : `encrypted_access_token=eq.${encodeURIComponent(snapshot.encrypted_access_token)}`;

  const casQuery = [
    'select=user_id,provider',
    `user_id=eq.${encodeURIComponent(snapshot.user_id)}`,
    `provider=eq.${encodeURIComponent(snapshot.provider)}`,
    `updated_at=eq.${encodeURIComponent(snapshot.updated_at)}`,
    `encrypted_refresh_token=eq.${encodeURIComponent(snapshot.encrypted_refresh_token)}`,
    accessCasFilter,
  ].join('&');

  const res = await fetch(`${env.supabaseUrl}/rest/v1/user_connectors?${casQuery}`, {
    method: 'PATCH',
    headers: {
      ...buildHeaders(env.serviceKey),
      Prefer: 'return=representation',
    },
    body: JSON.stringify(patchBody),
    redirect: 'error',
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`supabase-write-${res.status}`);
  }

  const updated = (await res.json()) as Array<{ user_id: string; provider: string }>;
  if (!Array.isArray(updated) || updated.length === 0) {
    return {
      found: true,
      rotated: false,
      skippedReason: 'concurrent-modification-or-delete',
    };
  }

  return { found: true, rotated: true, skippedReason: null };
}

/**
 * Fetches the current `(userId, provider)` row and rotates its tokens to the
 * active `TOKEN_ENCRYPTION_KEY` under CAS concurrency protection.
 */
export async function rotateConnectorRecordTokens(
  env: ConnectorStoreEnv,
  userId: string,
  provider: string
): Promise<ConnectorKeyRotationOutcome> {
  if (!env.serviceKey) throw new Error('supabase-not-configured');
  const record = await getConnectorRecord(env, userId, provider);
  if (!record) {
    return { found: false, rotated: false, skippedReason: null };
  }
  return rotateConnectorRecordSnapshot(env, record);
}

export interface DormantConnectorSweepReport {
  scannedCount: number;
  rotatedCount: number;
  alreadyCurrentCount: number;
  casSkippedCount: number;
  failedCount: number;
  complete: boolean;
}

const ROTATION_PAGE_FIELDS =
  'user_id,provider,encrypted_refresh_token,encrypted_access_token,updated_at';

interface ConnectorPageCursor {
  userId: string;
  provider: string;
}

/**
 * Builds deterministic keyset cursor query on `(user_id, provider)` so
 * concurrent connector disconnects (`DELETE`) never shift page offsets or skip
 * boundary rows mid-sweep.
 */
function buildKeysetPageQuery(pageSize: number, cursor: ConnectorPageCursor | null): string {
  const parts = [
    `select=${ROTATION_PAGE_FIELDS}`,
    'order=user_id.asc,provider.asc',
    `limit=${pageSize}`,
  ];
  if (cursor) {
    const uid = encodeURIComponent(cursor.userId);
    const prv = encodeURIComponent(cursor.provider);
    parts.push(`or=(user_id.gt.${uid},and(user_id.eq.${uid},provider.gt.${prv}))`);
  }
  return parts.join('&');
}

/**
 * Sweeps stored `user_connectors` rows (including dormant accounts that have
 * not initiated live traffic during the rotation window) and re-encrypts any
 * row still sealed under `TOKEN_ENCRYPTION_KEY_PREVIOUS` using CAS-guarded PATCH
 * and keyset cursor pagination.
 */
export async function sweepAndRotateDormantConnectors(
  env: ConnectorStoreEnv,
  options?: { pageSize?: number; maxPages?: number }
): Promise<DormantConnectorSweepReport> {
  if (!env.serviceKey) throw new Error('supabase-not-configured');
  if (!isTokenEncryptionConfigured()) throw new Error('token-encryption-not-configured');
  const pageSize = Math.max(1, Math.min(options?.pageSize ?? 100, 500));
  const maxPages = Math.max(1, options?.maxPages ?? 100);

  let scannedCount = 0;
  let rotatedCount = 0;
  let alreadyCurrentCount = 0;
  let casSkippedCount = 0;
  let failedCount = 0;
  let complete = false;
  let cursor: ConnectorPageCursor | null = null;

  for (let page = 0; page < maxPages; page += 1) {
    const query = buildKeysetPageQuery(pageSize, cursor);
    const res = await fetch(`${env.supabaseUrl}/rest/v1/user_connectors?${query}`, {
      headers: buildHeaders(env.serviceKey),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`supabase-read-${res.status}`);
    }
    const rows = (await res.json()) as Array<
      Pick<
        StoredConnectorRecord,
        'user_id' | 'provider' | 'encrypted_refresh_token' | 'encrypted_access_token' | 'updated_at'
      >
    >;
    if (!Array.isArray(rows) || rows.length === 0) {
      complete = true;
      break;
    }

    for (const row of rows) {
      scannedCount += 1;
      try {
        const outcome = await rotateConnectorRecordSnapshot(env, row);
        if (outcome.rotated) {
          rotatedCount += 1;
        } else if (outcome.skippedReason === 'already-current') {
          alreadyCurrentCount += 1;
        } else if (outcome.skippedReason === 'concurrent-modification-or-delete') {
          casSkippedCount += 1;
        }
      } catch {
        failedCount += 1;
      }
    }

    const lastRow = rows[rows.length - 1];
    cursor = { userId: lastRow.user_id, provider: lastRow.provider };

    if (rows.length < pageSize) {
      complete = true;
      break;
    }
  }

  return {
    scannedCount,
    rotatedCount,
    alreadyCurrentCount,
    casSkippedCount,
    failedCount,
    complete,
  };
}

export interface PreviousKeyRetirementCheck {
  /**
   * True ONLY if every row in `user_connectors` (active AND dormant) was
   * scanned completely and authenticates strictly under the active
   * `TOKEN_ENCRYPTION_KEY` alone (`stillRequiresPreviousKeyRows === 0` and
   * `unreadableRows === 0`).
   */
  safeToRemovePreviousKey: boolean;
  totalRows: number;
  activeKeyReadyRows: number;
  stillRequiresPreviousKeyRows: number;
  unreadableRows: number;
  complete: boolean;
}

/**
 * Pre-retirement verification gate: confirms that 100% of stored connector rows
 * (including dormant users) decrypt under the active `TOKEN_ENCRYPTION_KEY`
 * WITHOUT falling back to `TOKEN_ENCRYPTION_KEY_PREVIOUS`. Operators must NOT
 * remove `TOKEN_ENCRYPTION_KEY_PREVIOUS` until `safeToRemovePreviousKey === true`.
 */
export async function verifyAllConnectorsRotatedToActiveKey(
  env: ConnectorStoreEnv,
  options?: { pageSize?: number; maxPages?: number }
): Promise<PreviousKeyRetirementCheck> {
  if (!env.serviceKey) throw new Error('supabase-not-configured');
  if (!isTokenEncryptionConfigured()) throw new Error('token-encryption-not-configured');
  const pageSize = Math.max(1, Math.min(options?.pageSize ?? 100, 500));
  const maxPages = Math.max(1, options?.maxPages ?? 100);

  let totalRows = 0;
  let activeKeyReadyRows = 0;
  let stillRequiresPreviousKeyRows = 0;
  let unreadableRows = 0;
  let complete = false;
  let cursor: ConnectorPageCursor | null = null;

  for (let page = 0; page < maxPages; page += 1) {
    const query = buildKeysetPageQuery(pageSize, cursor);
    const res = await fetch(`${env.supabaseUrl}/rest/v1/user_connectors?${query}`, {
      headers: buildHeaders(env.serviceKey),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`supabase-read-${res.status}`);
    }
    const rows = (await res.json()) as Array<
      Pick<
        StoredConnectorRecord,
        'user_id' | 'provider' | 'encrypted_refresh_token' | 'encrypted_access_token' | 'updated_at'
      >
    >;
    if (!Array.isArray(rows) || rows.length === 0) {
      complete = true;
      break;
    }

    for (const row of rows) {
      totalRows += 1;
      const hasAccess =
        typeof row.encrypted_access_token === 'string' && row.encrypted_access_token.length > 0;
      const refreshActiveOk = canDecryptWithActiveKeyOnly(row.encrypted_refresh_token);
      const accessActiveOk = hasAccess
        ? canDecryptWithActiveKeyOnly(row.encrypted_access_token!)
        : true;

      if (refreshActiveOk && accessActiveOk) {
        activeKeyReadyRows += 1;
        continue;
      }

      // Check whether the row is readable via TOKEN_ENCRYPTION_KEY_PREVIOUS vs corrupted.
      try {
        decryptSecretWithMetadata(row.encrypted_refresh_token);
        if (hasAccess) {
          decryptSecretWithMetadata(row.encrypted_access_token!);
        }
        stillRequiresPreviousKeyRows += 1;
      } catch {
        unreadableRows += 1;
      }
    }

    const lastRow = rows[rows.length - 1];
    cursor = { userId: lastRow.user_id, provider: lastRow.provider };

    if (rows.length < pageSize) {
      complete = true;
      break;
    }
  }

  return {
    safeToRemovePreviousKey:
      complete && stillRequiresPreviousKeyRows === 0 && unreadableRows === 0,
    totalRows,
    activeKeyReadyRows,
    stillRequiresPreviousKeyRows,
    unreadableRows,
    complete,
  };
}
