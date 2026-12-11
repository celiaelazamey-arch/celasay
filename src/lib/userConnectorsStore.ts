import { buildHeaders } from '@/app/api/supabase/route';
import { encryptSecret, reencryptSecretIfNeeded } from '@/lib/tokenEncryption';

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

export interface ConnectorKeyRotationOutcome {
  found: boolean;
  rotated: boolean;
}

/**
 * Controlled `TOKEN_ENCRYPTION_KEY` rotation helper:
 * decrypts stored refresh/access tokens (accepting `TOKEN_ENCRYPTION_KEY_PREVIOUS`)
 * and re-seals them under the active `TOKEN_ENCRYPTION_KEY` with fresh 96-bit IVs
 * when needed. Performs zero writes if the row is already encrypted under the
 * active key.
 */
export async function rotateConnectorRecordTokens(
  env: ConnectorStoreEnv,
  userId: string,
  provider: string
): Promise<ConnectorKeyRotationOutcome> {
  if (!env.serviceKey) throw new Error('supabase-not-configured');
  const record = await getConnectorRecord(env, userId, provider);
  if (!record) {
    return { found: false, rotated: false };
  }

  const refreshRotation = reencryptSecretIfNeeded(record.encrypted_refresh_token);
  const accessRotation =
    typeof record.encrypted_access_token === 'string' && record.encrypted_access_token.length > 0
      ? reencryptSecretIfNeeded(record.encrypted_access_token)
      : null;

  const needsWrite = refreshRotation.rotated || Boolean(accessRotation?.rotated);
  if (!needsWrite) {
    return { found: true, rotated: false };
  }

  const patchBody: Record<string, unknown> = {
    encrypted_refresh_token: refreshRotation.ciphertext,
    encrypted_access_token: accessRotation ? accessRotation.ciphertext : record.encrypted_access_token,
    updated_at: new Date().toISOString(),
  };

  const res = await fetch(
    `${env.supabaseUrl}/rest/v1/user_connectors?user_id=eq.${encodeURIComponent(
      userId
    )}&provider=eq.${encodeURIComponent(provider)}`,
    {
      method: 'PATCH',
      headers: {
        ...buildHeaders(env.serviceKey),
        Prefer: 'return=minimal',
      },
      body: JSON.stringify(patchBody),
      redirect: 'error',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    }
  );
  if (!res.ok) {
    throw new Error(`supabase-write-${res.status}`);
  }

  return { found: true, rotated: true };
}
