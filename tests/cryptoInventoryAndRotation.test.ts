import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openSealedOAuthState, sealOAuthState } from '../src/lib/connectorAuth';
import {
  deleteDropboxConnectorRecord,
  resolveDropboxAccessToken,
} from '../src/lib/connectors/dropbox';
import { EVIDENCE_PROVENANCE_ALGORITHM } from '../src/lib/evidenceProvenance';
import { sha256Hex } from '../src/lib/executionProof';
import { resolveValidDriveAccessToken } from '../src/lib/googleDriveConnector';
import {
  canDecryptWithActiveKeyOnly,
  decryptSecret,
  decryptSecretWithMetadata,
  encryptSecret,
  isTokenEncryptionConfigured,
  isTokenEncryptionPreviousKeyConfigured,
  parseStrict32ByteKey,
  reencryptSecretIfNeeded,
  validateTokenEncryptionKeyFormat,
} from '../src/lib/tokenEncryption';
import {
  rotateConnectorRecordSnapshot,
  rotateConnectorRecordTokens,
  sweepAndRotateDormantConnectors,
  upsertConnectorRecord,
  verifyAllConnectorsRotatedToActiveKey,
  type StoredConnectorRecord,
} from '../src/lib/userConnectorsStore';

const ROOT = process.cwd();
const INVENTORY_DOC = join(ROOT, 'docs/CRYPTO-INVENTORY.md');

/** Helper to evaluate PostgREST `col=eq.val` / `col=is.null` filters in mock Supabase. */
function matchesPostgrestQuery(row: StoredConnectorRecord, url: string): boolean {
  const queryStart = url.indexOf('?');
  if (queryStart === -1) return true;
  const params = new URLSearchParams(url.slice(queryStart + 1));
  for (const [col, expr] of params.entries()) {
    if (col === 'select' || col === 'order' || col === 'limit' || col === 'offset' || col === 'on_conflict') {
      continue;
    }
    const actual = (row as unknown as Record<string, unknown>)[col];
    if (expr === 'is.null') {
      if (actual !== null && actual !== undefined) return false;
    } else if (expr.startsWith('eq.')) {
      const expected = expr.slice(3);
      if (String(actual ?? '') !== expected) return false;
    }
  }
  return true;
}

function walkFiles(dir: string, exts: Set<string>): string[] {
  const found: string[] = [];
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (exts.has(entry.name.slice(entry.name.lastIndexOf('.')))) {
        found.push(full);
      }
    }
  }
  return found.sort();
}

describe('Gate 1 — Crypto Inventory completeness & PQC scope boundaries', () => {
  it('documents every src/ file that uses cryptographic or CSPRNG primitives in docs/CRYPTO-INVENTORY.md', () => {
    expect(existsSync(INVENTORY_DOC)).toBe(true);
    const doc = readFileSync(INVENTORY_DOC, 'utf8');
    const tableLines = doc
      .split('\n')
      .filter((line) => line.trimStart().startsWith('|'))
      .join('\n');

    const cryptoUsagePattern =
      /(?:from\s+['"](?:node:)?crypto['"]|crypto\.subtle\.|crypto\??\.randomUUID|crypto\??\.getRandomValues)/;

    const srcFiles = walkFiles(join(ROOT, 'src'), new Set(['.ts', '.tsx']));
    const undocumented: string[] = [];
    let observedCount = 0;

    for (const fullPath of srcFiles) {
      const text = readFileSync(fullPath, 'utf8');
      if (cryptoUsagePattern.test(text)) {
        observedCount += 1;
        const relPath = relative(ROOT, fullPath).replace(/\\/g, '/');
        if (!tableLines.includes(`\`${relPath}\``)) {
          undocumented.push(relPath);
        }
      }
    }

    expect(observedCount).toBeGreaterThanOrEqual(20);
    expect(
      undocumented,
      `Undocumented crypto call sites in src/: ${undocumented.join(', ')}`
    ).toEqual([]);
  });

  it('preserves AES-256-GCM for stored tokens, forbids custom API-route ciphers, keeps SHA-256 & ECDSA intact, and marks PQ-TLS unmeasured', async () => {
    const tokenEncSrc = readFileSync(join(ROOT, 'src/lib/tokenEncryption.ts'), 'utf8');
    expect(tokenEncSrc).toContain("'aes-256-gcm'");
    expect(tokenEncSrc.toLowerCase()).not.toContain('ml-kem');

    // Step 2: No custom encryption wrapper inside src/app/api/** route handlers.
    const apiFiles = walkFiles(join(ROOT, 'src/app/api'), new Set(['.ts', '.tsx']));
    const customApiCipherHits: string[] = [];
    const rawCipherPattern =
      /(?:createCipheriv|createDecipheriv|crypto\.subtle\.encrypt|crypto\.subtle\.decrypt)/;
    for (const file of apiFiles) {
      const content = readFileSync(file, 'utf8');
      if (rawCipherPattern.test(content)) {
        customApiCipherHits.push(relative(ROOT, file));
      }
    }
    expect(customApiCipherHits).toEqual([]);

    // Step 5: Evidence provenance ECDSA_P256_SHA256 and audit SHA-256 remain untouched.
    expect(EVIDENCE_PROVENANCE_ALGORITHM).toBe('ECDSA_P256_SHA256');
    const digest = await sha256Hex('celasay-audit-chain-anchor');
    expect(digest).toMatch(/^[0-9a-f]{64}$/);

    // Platform & upstream TLS peers + explicit UNMEASURED PQ-TLS boundary.
    const doc = readFileSync(INVENTORY_DOC, 'utf8');
    for (const peer of [
      'celasay.vercel.app',
      'supabase.co',
      'upstash.io',
      'api.openai.com',
      'generativelanguage.googleapis.com',
      'openrouter.ai',
      'googleapis.com',
      'github.com',
      'api.notion.com',
      'api.linear.app',
      'api.dropboxapi.com',
      'api.vercel.com',
    ]) {
      expect(doc).toContain(peer);
    }
    expect(doc).toContain('غير مقيس');
    expect(doc).toContain('UNMEASURED');
  });
});

describe('Gate 2 — Secret non-storage & CI workflow log protection', () => {
  it('keeps all secret keys empty in .env.example and blocks secret interpolation inside CI run scripts', () => {
    const envExample = readFileSync(join(ROOT, '.env.example'), 'utf8');
    const requiredEmptySecrets = [
      'SUPABASE_SERVICE_ROLE_KEY',
      'UPSTASH_REDIS_REST_TOKEN',
      'GEMINI_API_KEY',
      'OPENAI_API_KEY',
      'OPENROUTER_API_KEY',
      'BATTLE_VOTE_SECRET',
      'BATTLE_VOTE_SECRET_PREVIOUS',
      'VERCEL_TOKEN',
      'DEPLOY_CONSENT_SECRET',
      'PURGE_TOKEN_SECRET',
      'TOKEN_ENCRYPTION_KEY',
      'TOKEN_ENCRYPTION_KEY_PREVIOUS',
      'GOOGLE_CLIENT_SECRET',
      'GITHUB_CLIENT_SECRET',
      'NOTION_CLIENT_SECRET',
      'LINEAR_CLIENT_SECRET',
      'DROPBOX_CLIENT_SECRET',
      'CRON_SECRET',
      'SENTINEL_SECRET',
    ];
    for (const keyName of requiredEmptySecrets) {
      expect(envExample, `${keyName} must be present and empty in .env.example`).toMatch(
        new RegExp(`^${keyName}=$`, 'm')
      );
    }

    // CI verify workflow must not inject production/encryption/model secrets.
    const ciYaml = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
    expect(ciYaml).not.toContain('secrets.TOKEN_ENCRYPTION_KEY');
    expect(ciYaml).not.toContain('secrets.TOKEN_ENCRYPTION_KEY_PREVIOUS');
    expect(ciYaml).not.toContain('secrets.SUPABASE_SERVICE_ROLE_KEY');
    expect(ciYaml).not.toContain('secrets.VERCEL_TOKEN');
    expect(ciYaml).not.toContain('secrets.OPENAI_API_KEY');
    expect(ciYaml).not.toContain('secrets.GEMINI_API_KEY');
    expect(ciYaml).not.toContain('secrets.OPENROUTER_API_KEY');

    // Across all GitHub workflows, secrets must only bind via env:/with:, never inside run: shell blocks.
    const workflowDir = join(ROOT, '.github/workflows');
    for (const wfName of readdirSync(workflowDir).filter((f) => f.endsWith('.yml'))) {
      const wfText = readFileSync(join(workflowDir, wfName), 'utf8');
      const lines = wfText.split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('#')) continue;
        if (trimmed.includes('${{') && trimmed.includes('secrets.')) {
          expect(
            /^[A-Za-z0-9_-]+:\s*\$\{\{\s*secrets\.[A-Z0-9_]+\s*\}\}$/.test(trimmed),
            `Unsafe secret interpolation in ${wfName}: ${trimmed}`
          ).toBe(true);
        }
      }
    }
  });

  it('never leaks key material or plaintext tokens in error messages or format reports', () => {
    const rawKey = randomBytes(32).toString('hex');
    const prevKey = randomBytes(32).toString('hex');
    const secretToken = 'oauth-refresh-ultra-sensitive-token-value-998877';

    vi.stubEnv('TOKEN_ENCRYPTION_KEY', rawKey);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', prevKey);

    try {
      const report = validateTokenEncryptionKeyFormat();
      expect(JSON.stringify(report)).not.toContain(rawKey);

      const sealed = encryptSecret(secretToken);
      expect(sealed).not.toContain(secretToken);
      expect(sealed).not.toContain(rawKey);

      const badPayload = `${sealed.slice(0, -4)}AAAA`;
      let caughtMessage = '';
      try {
        decryptSecret(badPayload);
      } catch (err) {
        caughtMessage = err instanceof Error ? err.message : String(err);
      }
      expect(caughtMessage.length).toBeGreaterThan(0);
      expect(caughtMessage).not.toContain(rawKey);
      expect(caughtMessage).not.toContain(prevKey);
      expect(caughtMessage).not.toContain(secretToken);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('Gate 3 — Decoded 32-byte key validation, forward rotation & operational rollback', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('enforces canonical 32-byte decoded hex/base64 format, rejects periodic repeating patterns, and never claims post-hoc randomness proof', () => {
    expect(validateTokenEncryptionKeyFormat('')).toMatchObject({
      configured: false,
      validStrict32ByteKey: false,
      cryptographicRandomnessProven: false,
      reason: 'unconfigured',
    });

    expect(validateTokenEncryptionKeyFormat('short-key')).toMatchObject({
      configured: false,
      validStrict32ByteKey: false,
      cryptographicRandomnessProven: false,
      reason: 'too-short',
    });

    // All-identical hex bytes -> rejected
    expect(validateTokenEncryptionKeyFormat('a'.repeat(64))).toMatchObject({
      configured: true,
      encoding: 'hex-32-bytes',
      decodedBytes: 32,
      hasTrivialPattern: true,
      validStrict32ByteKey: false,
      cryptographicRandomnessProven: false,
      reason: 'trivial-pattern-or-placeholder',
    });

    // Periodic 8-byte pattern ('0123456789abcdef' x 4) -> high char variety yet ZERO randomness; must be rejected!
    const periodicHex = '0123456789abcdef'.repeat(4);
    expect(validateTokenEncryptionKeyFormat(periodicHex)).toMatchObject({
      configured: true,
      encoding: 'hex-32-bytes',
      decodedBytes: 32,
      hasTrivialPattern: true,
      validStrict32ByteKey: false,
      cryptographicRandomnessProven: false,
      reason: 'trivial-pattern-or-placeholder',
    });
    expect(() => parseStrict32ByteKey(periodicHex)).toThrow(
      'Encryption key exhibits a trivial repeating or placeholder byte pattern.'
    );

    // Arbitrary UTF-8 passphrase -> not raw 32-byte encoded key
    const passphrase = 'arbitrary-human-passphrase-2026-not-32-raw-bytes';
    expect(validateTokenEncryptionKeyFormat(passphrase)).toMatchObject({
      configured: true,
      encoding: 'legacy-passphrase-sha256',
      decodedBytes: null,
      validStrict32ByteKey: false,
      cryptographicRandomnessProven: false,
      reason: 'legacy-passphrase-not-raw-32-bytes',
    });
    expect(() => parseStrict32ByteKey(passphrase)).toThrow(
      'Encryption key must decode to exactly 32 bytes'
    );

    // CSPRNG 32-byte hex & base64 -> valid 32-byte format, while STILL honestly reporting cryptographicRandomnessProven: false
    const csprngBytes = randomBytes(32);
    const hexReport = validateTokenEncryptionKeyFormat(csprngBytes.toString('hex'));
    expect(hexReport).toEqual({
      configured: true,
      meetsMinimumLength: true,
      encoding: 'hex-32-bytes',
      decodedBytes: 32,
      hasTrivialPattern: false,
      validStrict32ByteKey: true,
      cryptographicRandomnessProven: false,
      reason: 'valid-32-byte-encoded-key',
    });
    expect(parseStrict32ByteKey(csprngBytes.toString('hex')).equals(csprngBytes)).toBe(true);

    const b64Report = validateTokenEncryptionKeyFormat(csprngBytes.toString('base64'));
    expect(b64Report).toEqual({
      configured: true,
      meetsMinimumLength: true,
      encoding: 'base64-32-bytes',
      decodedBytes: 32,
      hasTrivialPattern: false,
      validStrict32ByteKey: true,
      cryptographicRandomnessProven: false,
      reason: 'valid-32-byte-encoded-key',
    });
    expect(parseStrict32ByteKey(csprngBytes.toString('base64')).equals(csprngBytes)).toBe(true);
  });

  it('supports forward dual-key rotation AND safe env rollback (swapping K_old/K_new without breaking rows written during cutover)', () => {
    const keyOld = '4f9c2e71a8b306d5e1f4902bc7385ad6190ef24cb87a3d56718293a4b5c6d7e8';
    const keyNew = '9a8b7c6d5e4f30211928374655647382c1d2e3f405162738495a6b7c8d9e0f12';
    const keyUnrelated = '7766554433221100ffeeddccbbaa9988123456789abcdef0fedcba9876543210';

    // Stage 0: Initial state under keyOld.
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', keyOld);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '');
    expect(isTokenEncryptionConfigured()).toBe(true);
    expect(isTokenEncryptionPreviousKeyConfigured()).toBe(false);
    const dormantOldCiphertext = encryptSecret('dormant-token-from-k-old');
    const soonRotatedCiphertext = encryptSecret('active-token-from-k-old');

    // Stage 1: Cutover to keyNew (keyOld as decryption-only predecessor).
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', keyNew);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', keyOld);
    expect(isTokenEncryptionPreviousKeyConfigured()).toBe(true);
    expect(canDecryptWithActiveKeyOnly(dormantOldCiphertext)).toBe(false);

    const rotatedDuringCutover = reencryptSecretIfNeeded(soonRotatedCiphertext);
    expect(rotatedDuringCutover.rotated).toBe(true);
    expect(canDecryptWithActiveKeyOnly(rotatedDuringCutover.ciphertext)).toBe(true);

    const newlyConnectedDuringCutover = encryptSecret('new-token-minted-under-k-new');
    expect(canDecryptWithActiveKeyOnly(newlyConnectedDuringCutover)).toBe(true);

    // Proof of rollback hazard on legacy single-key code: reverting to keyOld WITHOUT keyNew in PREVIOUS breaks cutover rows!
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', keyOld);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '');
    expect(() => decryptSecret(newlyConnectedDuringCutover)).toThrow(
      'Unable to authenticate encrypted token.'
    );
    expect(() => decryptSecret(rotatedDuringCutover.ciphertext)).toThrow(
      'Unable to authenticate encrypted token.'
    );

    // Documented safe rollback on dual-key code: TOKEN_ENCRYPTION_KEY = keyOld, TOKEN_ENCRYPTION_KEY_PREVIOUS = keyNew.
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', keyOld);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', keyNew);
    expect(decryptSecretWithMetadata(dormantOldCiphertext)).toEqual({
      plaintext: 'dormant-token-from-k-old',
      keySlot: 'current',
      needsReencryption: false,
    });
    expect(decryptSecretWithMetadata(newlyConnectedDuringCutover)).toEqual({
      plaintext: 'new-token-minted-under-k-new',
      keySlot: 'previous',
      needsReencryption: true,
    });
    expect(decryptSecretWithMetadata(rotatedDuringCutover.ciphertext)).toEqual({
      plaintext: 'active-token-from-k-old',
      keySlot: 'previous',
      needsReencryption: true,
    });

    // Re-seal the cutover rows back to keyOld, then safely remove keyNew!
    const rolledBackNew = reencryptSecretIfNeeded(newlyConnectedDuringCutover);
    const rolledBackRotated = reencryptSecretIfNeeded(rotatedDuringCutover.ciphertext);
    expect(rolledBackNew.rotated).toBe(true);
    expect(rolledBackRotated.rotated).toBe(true);

    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '');
    expect(decryptSecret(dormantOldCiphertext)).toBe('dormant-token-from-k-old');
    expect(decryptSecret(rolledBackNew.ciphertext)).toBe('new-token-minted-under-k-new');
    expect(decryptSecret(rolledBackRotated.ciphertext)).toBe('active-token-from-k-old');

    // Unrelated key never authenticates.
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', keyUnrelated);
    const rogueCiphertext = encryptSecret('rogue');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', keyNew);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', keyOld);
    expect(() => decryptSecret(rogueCiphertext)).toThrow('Unable to authenticate encrypted token.');
  });
});

describe('Gate 4 — Connector Restore/Disconnect/Reconnect, CAS concurrency, and dormant sweep before removing previous key', () => {
  const KEY_OLD = '4f9c2e71a8b306d5e1f4902bc7385ad6190ef24cb87a3d56718293a4b5c6d7e8';
  const KEY_NEW = '9a8b7c6d5e4f30211928374655647382c1d2e3f405162738495a6b7c8d9e0f12';
  const SUPABASE_URL = 'https://test-project.supabase.co';
  const SERVICE_KEY = 'test-service-role-key-for-rotation';
  const USER_ID = '22222222-2222-4222-8222-222222222222';

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE_URL);
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', SERVICE_KEY);
    vi.stubEnv('DROPBOX_CLIENT_ID', 'dbx-client-id');
    vi.stubEnv('DROPBOX_CLIENT_SECRET', 'dbx-client-secret');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'goog-client-id');
    vi.stubEnv('GOOGLE_CLIENT_SECRET', 'goog-client-secret');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('restores active Dropbox & Google Drive connectors during rotation, re-encrypts via CAS PATCH, and survives retiring the old key', async () => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', KEY_OLD);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '');

    const futureIso = new Date(Date.now() + 3_600_000).toISOString();
    const rows = new Map<string, StoredConnectorRecord>([
      [
        `${USER_ID}:dropbox`,
        {
          user_id: USER_ID,
          provider: 'dropbox',
          account_email: 'owner@example.com',
          scope: 'account_info.read',
          encrypted_refresh_token: encryptSecret('dbx-old-refresh-token'),
          encrypted_access_token: encryptSecret('dbx-old-access-token'),
          access_token_expires_at: futureIso,
          updated_at: '2026-12-10T10:00:00.000Z',
        },
      ],
      [
        `${USER_ID}:google_drive`,
        {
          user_id: USER_ID,
          provider: 'google_drive',
          account_email: 'owner@example.com',
          scope: 'https://www.googleapis.com/auth/drive.file',
          encrypted_refresh_token: encryptSecret('gdrive-old-refresh-token'),
          encrypted_access_token: encryptSecret('gdrive-old-access-token'),
          access_token_expires_at: futureIso,
          drive_folder_id: 'folder-123',
          updated_at: '2026-12-10T10:00:00.000Z',
        },
      ],
    ]);

    let patchCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method || 'GET').toUpperCase();
        if (url.includes('/rest/v1/user_connectors') && method === 'GET') {
          const matched = [...rows.values()].filter((r) => matchesPostgrestQuery(r, url));
          return new Response(JSON.stringify(matched), { status: 200 });
        }
        if (url.includes('/rest/v1/user_connectors') && method === 'PATCH') {
          patchCalls += 1;
          const body = JSON.parse(String(init?.body || '{}')) as Partial<StoredConnectorRecord>;
          const updated: Array<{ user_id: string; provider: string }> = [];
          for (const [k, existing] of rows.entries()) {
            if (matchesPostgrestQuery(existing, url)) {
              rows.set(k, { ...existing, ...body });
              updated.push({ user_id: existing.user_id, provider: existing.provider });
            }
          }
          return new Response(JSON.stringify(updated), { status: 200 });
        }
        return new Response('unexpected', { status: 500 });
      })
    );

    vi.stubEnv('TOKEN_ENCRYPTION_KEY', KEY_NEW);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', KEY_OLD);

    const dbxResolved = await resolveDropboxAccessToken(USER_ID);
    expect(dbxResolved?.accessToken).toBe('dbx-old-access-token');

    const driveResolved = await resolveValidDriveAccessToken(USER_ID);
    expect(driveResolved?.accessToken).toBe('gdrive-old-access-token');
    expect(patchCalls).toBe(2);

    const secondPass = await rotateConnectorRecordTokens(
      { supabaseUrl: SUPABASE_URL, serviceKey: SERVICE_KEY },
      USER_ID,
      'dropbox'
    );
    expect(secondPass).toEqual({
      found: true,
      rotated: false,
      skippedReason: 'already-current',
    });
    expect(patchCalls).toBe(2);

    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '');
    const dbxAfterRetire = await resolveDropboxAccessToken(USER_ID);
    const driveAfterRetire = await resolveValidDriveAccessToken(USER_ID);
    expect(dbxAfterRetire?.accessToken).toBe('dbx-old-access-token');
    expect(driveAfterRetire?.accessToken).toBe('gdrive-old-access-token');
  });

  it('prevents concurrent re-encryption from overwriting a freshly refreshed token or resurrecting a disconnected connector (CAS guard)', async () => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', KEY_OLD);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '');

    const staleSnapshot: StoredConnectorRecord = {
      user_id: USER_ID,
      provider: 'dropbox',
      account_email: 'owner@example.com',
      scope: 'account_info.read',
      encrypted_refresh_token: encryptSecret('stale-rt-v1'),
      encrypted_access_token: encryptSecret('stale-at-v1'),
      access_token_expires_at: '2026-12-11T20:00:00.000Z',
      updated_at: '2026-12-11T19:00:00.000Z',
    };

    // Cutover to KEY_NEW + KEY_OLD.
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', KEY_NEW);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', KEY_OLD);

    // Race 1: Before staleSnapshot's re-encryption PATCH runs, a concurrent OAuth refresh wrote v2 tokens!
    const refreshedRowInDb: StoredConnectorRecord = {
      ...staleSnapshot,
      encrypted_refresh_token: encryptSecret('freshly-rotated-rt-v2-DO-NOT-CLOBBER'),
      encrypted_access_token: encryptSecret('freshly-rotated-at-v2-DO-NOT-CLOBBER'),
      updated_at: '2026-12-11T19:00:02.000Z',
    };
    let currentDbRow: StoredConnectorRecord | null = refreshedRowInDb;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method || 'GET').toUpperCase();
        if (url.includes('/rest/v1/user_connectors') && method === 'PATCH') {
          if (currentDbRow && matchesPostgrestQuery(currentDbRow, url)) {
            const body = JSON.parse(String(init?.body || '{}')) as Partial<StoredConnectorRecord>;
            currentDbRow = { ...currentDbRow, ...body };
            return new Response(
              JSON.stringify([{ user_id: currentDbRow.user_id, provider: currentDbRow.provider }]),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify([]), { status: 200 });
        }
        return new Response('unexpected', { status: 500 });
      })
    );

    const race1Outcome = await rotateConnectorRecordSnapshot(
      { supabaseUrl: SUPABASE_URL, serviceKey: SERVICE_KEY },
      staleSnapshot
    );
    expect(race1Outcome).toEqual({
      found: true,
      rotated: false,
      skippedReason: 'concurrent-modification-or-delete',
    });
    // Freshly refreshed v2 tokens MUST remain untouched in DB!
    expect(decryptSecret(currentDbRow!.encrypted_refresh_token)).toBe(
      'freshly-rotated-rt-v2-DO-NOT-CLOBBER'
    );
    expect(decryptSecret(currentDbRow!.encrypted_access_token!)).toBe(
      'freshly-rotated-at-v2-DO-NOT-CLOBBER'
    );

    // Race 2: Concurrent user disconnect deleted the row before staleSnapshot's PATCH ran.
    currentDbRow = null;
    const race2Outcome = await rotateConnectorRecordSnapshot(
      { supabaseUrl: SUPABASE_URL, serviceKey: SERVICE_KEY },
      staleSnapshot
    );
    expect(race2Outcome).toEqual({
      found: true,
      rotated: false,
      skippedReason: 'concurrent-modification-or-delete',
    });
    // Deleted row MUST remain null (never recreated)!
    expect(currentDbRow).toBeNull();
  });

  it('blocks removing TOKEN_ENCRYPTION_KEY_PREVIOUS while dormant rows exist, sweeps dormant rows, and then certifies safe retirement', async () => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', KEY_OLD);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '');

    const dormantRow1: StoredConnectorRecord = {
      user_id: '11111111-1111-4111-8111-111111111111',
      provider: 'github',
      account_email: 'dormant1@example.com',
      scope: 'read:user',
      encrypted_refresh_token: encryptSecret(''),
      encrypted_access_token: encryptSecret('dormant-gh-token-1'),
      access_token_expires_at: null,
      updated_at: '2026-11-01T00:00:00.000Z',
    };
    const dormantRow2: StoredConnectorRecord = {
      user_id: '33333333-3333-4333-8333-333333333333',
      provider: 'notion',
      account_email: 'dormant2@example.com',
      scope: 'notion',
      encrypted_refresh_token: encryptSecret('dormant-notion-rt-2'),
      encrypted_access_token: encryptSecret('dormant-notion-at-2'),
      access_token_expires_at: null,
      updated_at: '2026-11-05T00:00:00.000Z',
    };

    // Cutover to KEY_NEW + KEY_OLD, with 1 active row already on KEY_NEW and 2 dormant rows still on KEY_OLD.
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', KEY_NEW);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', KEY_OLD);

    const activeRow: StoredConnectorRecord = {
      user_id: USER_ID,
      provider: 'linear',
      account_email: 'active@example.com',
      scope: 'read',
      encrypted_refresh_token: encryptSecret('active-linear-rt'),
      encrypted_access_token: encryptSecret('active-linear-at'),
      access_token_expires_at: '2026-12-12T00:00:00.000Z',
      updated_at: '2026-12-11T19:00:00.000Z',
    };

    const dbRows = [dormantRow1, activeRow, dormantRow2];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method || 'GET').toUpperCase();
        const params = new URLSearchParams(url.slice(url.indexOf('?') + 1));

        if (url.includes('/rest/v1/user_connectors') && method === 'GET') {
          const sorted = [...dbRows].sort((a, b) =>
            `${a.user_id}:${a.provider}`.localeCompare(`${b.user_id}:${b.provider}`)
          );
          const offset = Number(params.get('offset') || '0');
          const limit = Number(params.get('limit') || sorted.length);
          const page = sorted
            .filter((r) => matchesPostgrestQuery(r, url))
            .slice(offset, offset + limit);
          return new Response(JSON.stringify(page), { status: 200 });
        }
        if (url.includes('/rest/v1/user_connectors') && method === 'PATCH') {
          const body = JSON.parse(String(init?.body || '{}')) as Partial<StoredConnectorRecord>;
          const updated: Array<{ user_id: string; provider: string }> = [];
          for (let i = 0; i < dbRows.length; i += 1) {
            if (matchesPostgrestQuery(dbRows[i], url)) {
              dbRows[i] = { ...dbRows[i], ...body };
              updated.push({ user_id: dbRows[i].user_id, provider: dbRows[i].provider });
            }
          }
          return new Response(JSON.stringify(updated), { status: 200 });
        }
        return new Response('unexpected', { status: 500 });
      })
    );

    const env = { supabaseUrl: SUPABASE_URL, serviceKey: SERVICE_KEY };

    // Before sweep: retirement gate MUST block removing TOKEN_ENCRYPTION_KEY_PREVIOUS!
    const preCheck = await verifyAllConnectorsRotatedToActiveKey(env, { pageSize: 2 });
    expect(preCheck).toEqual({
      safeToRemovePreviousKey: false,
      totalRows: 3,
      activeKeyReadyRows: 1,
      stillRequiresPreviousKeyRows: 2,
      unreadableRows: 0,
      complete: true,
    });

    // Sweep dormant rows across pages.
    const sweepReport = await sweepAndRotateDormantConnectors(env, { pageSize: 2 });
    expect(sweepReport).toEqual({
      scannedCount: 3,
      rotatedCount: 2,
      alreadyCurrentCount: 1,
      casSkippedCount: 0,
      failedCount: 0,
      complete: true,
    });

    // Post-sweep retirement check: 100% of rows authenticate under KEY_NEW alone!
    const postCheck = await verifyAllConnectorsRotatedToActiveKey(env, { pageSize: 2 });
    expect(postCheck).toEqual({
      safeToRemovePreviousKey: true,
      totalRows: 3,
      activeKeyReadyRows: 3,
      stillRequiresPreviousKeyRows: 0,
      unreadableRows: 0,
      complete: true,
    });

    // Retire TOKEN_ENCRYPTION_KEY_PREVIOUS and verify every dormant + active row decrypts cleanly.
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '');
    expect(decryptSecret(dbRows[0].encrypted_access_token!)).toBe('dormant-gh-token-1');
    expect(decryptSecret(dbRows[1].encrypted_access_token!)).toBe('active-linear-at');
    expect(decryptSecret(dbRows[2].encrypted_refresh_token)).toBe('dormant-notion-rt-2');
  });

  it('disconnects an old-key connector during rotation (revoking upstream + deleting row) and reconnects cleanly under the new key', async () => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', KEY_OLD);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '');

    let storedRow: StoredConnectorRecord | null = {
      user_id: USER_ID,
      provider: 'dropbox',
      account_email: 'owner@example.com',
      scope: 'account_info.read',
      encrypted_refresh_token: encryptSecret('dbx-legacy-rt'),
      encrypted_access_token: encryptSecret('dbx-legacy-at-to-revoke'),
      access_token_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
      updated_at: new Date().toISOString(),
    };

    const inFlightCookie = sealOAuthState({
      state: 'pkce-state-before-cutover',
      userId: USER_ID,
      exp: Date.now() + 300_000,
      codeVerifier: 'pkce-verifier-xyz-987654321',
    });

    const revokedBearerHeaders: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method || 'GET').toUpperCase();
        if (url === 'https://api.dropboxapi.com/2/auth/token/revoke') {
          const authHeader =
            (init?.headers as Record<string, string> | undefined)?.Authorization || '';
          revokedBearerHeaders.push(authHeader);
          return new Response('{}', { status: 200 });
        }
        if (url.includes('/rest/v1/user_connectors') && method === 'GET') {
          return new Response(JSON.stringify(storedRow ? [storedRow] : []), { status: 200 });
        }
        if (url.includes('/rest/v1/user_connectors') && method === 'DELETE') {
          storedRow = null;
          return new Response(null, { status: 204 });
        }
        if (url.includes('/rest/v1/user_connectors') && method === 'POST') {
          storedRow = JSON.parse(String(init?.body || '{}')) as StoredConnectorRecord;
          return new Response(null, { status: 201 });
        }
        return new Response('unexpected', { status: 500 });
      })
    );

    vi.stubEnv('TOKEN_ENCRYPTION_KEY', KEY_NEW);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', KEY_OLD);

    const deleted = await deleteDropboxConnectorRecord(USER_ID);
    expect(deleted).toBe(true);
    expect(revokedBearerHeaders).toEqual(['Bearer dbx-legacy-at-to-revoke']);
    expect(storedRow).toBeNull();

    const unsealedState = openSealedOAuthState(inFlightCookie, {
      state: 'pkce-state-before-cutover',
      userId: USER_ID,
      requireCodeVerifier: true,
    });
    expect(unsealedState?.codeVerifier).toBe('pkce-verifier-xyz-987654321');

    await upsertConnectorRecord(
      { supabaseUrl: SUPABASE_URL, serviceKey: SERVICE_KEY },
      {
        userId: USER_ID,
        provider: 'dropbox',
        accountEmail: 'owner@example.com',
        scope: 'account_info.read',
        refreshToken: 'dbx-reconnected-rt-v2',
        accessToken: 'dbx-reconnected-at-v2',
        expiresAt: new Date(Date.now() + 7_200_000).toISOString(),
      }
    );
    expect(storedRow).not.toBeNull();

    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '');
    expect(decryptSecret(storedRow!.encrypted_refresh_token)).toBe('dbx-reconnected-rt-v2');
    expect(decryptSecret(storedRow!.encrypted_access_token!)).toBe('dbx-reconnected-at-v2');
  });
});
