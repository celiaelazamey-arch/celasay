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
  assessTokenEncryptionKeyStrength,
  decryptSecret,
  decryptSecretWithMetadata,
  encryptSecret,
  isTokenEncryptionConfigured,
  isTokenEncryptionPreviousKeyConfigured,
  reencryptSecretIfNeeded,
} from '../src/lib/tokenEncryption';
import {
  rotateConnectorRecordTokens,
  upsertConnectorRecord,
  type StoredConnectorRecord,
} from '../src/lib/userConnectorsStore';

const ROOT = process.cwd();
const INVENTORY_DOC = join(ROOT, 'docs/CRYPTO-INVENTORY.md');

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

  it('preserves AES-256-GCM for stored tokens, forbids custom API-route ciphers, and keeps SHA-256 & ECDSA provenance intact', async () => {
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

    // Platform & upstream TLS peers + honest unmeasured PQ status in inventory.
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

  it('never leaks key material or plaintext tokens in error messages or strength reports', () => {
    const rawKey = randomBytes(32).toString('hex');
    const prevKey = randomBytes(32).toString('hex');
    const secretToken = 'oauth-refresh-ultra-sensitive-token-value-998877';

    vi.stubEnv('TOKEN_ENCRYPTION_KEY', rawKey);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', prevKey);

    try {
      const report = assessTokenEncryptionKeyStrength();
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

describe('Gate 3 — TOKEN_ENCRYPTION_KEY strength audit & dual-key rotation primitives', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('distinguishes genuine 256-bit random keys from weak, short, or placeholder values', () => {
    expect(assessTokenEncryptionKeyStrength('').reason).toBe('unconfigured');
    expect(assessTokenEncryptionKeyStrength('short-key').reason).toBe('too-short');
    expect(assessTokenEncryptionKeyStrength('a'.repeat(64))).toMatchObject({
      configured: true,
      meetsMinimumLength: true,
      strongRandom256Bit: false,
      reason: 'placeholder-or-repeated',
    });
    expect(
      assessTokenEncryptionKeyStrength('change-me-production-key-0123456789abcdef')
    ).toMatchObject({
      configured: true,
      strongRandom256Bit: false,
      reason: 'placeholder-or-repeated',
    });

    const strongHex = '4f9c2e71a8b306d5e1f4902bc7385ad6190ef24cb87a3d56019ef42cb87a3d91';
    const strongReport = assessTokenEncryptionKeyStrength(strongHex);
    expect(strongReport).toMatchObject({
      configured: true,
      meetsMinimumLength: true,
      strongRandom256Bit: true,
      reason: 'strong-256bit',
    });
    expect(strongReport.entropyBits).toBeGreaterThanOrEqual(128);
  });

  it('decrypts old tokens via TOKEN_ENCRYPTION_KEY_PREVIOUS while encrypting new and rotated tokens strictly with the active key', () => {
    const keyOld = '1029384756abcdef1029384756abcdef1029384756abcdef1029384756abcdef';
    const keyNew = 'fedcba6543210987fedcba6543210987fedcba6543210987fedcba6543210987';
    const keyUnrelated = '99887766554433221100ffeeddccbbaa99887766554433221100ffeeddccbbaa';

    // Phase A: Seal under old key before rotation.
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', keyOld);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '');
    expect(isTokenEncryptionConfigured()).toBe(true);
    expect(isTokenEncryptionPreviousKeyConfigured()).toBe(false);
    const legacyCiphertext = encryptSecret('refresh-token-v1-legacy');

    // Phase B: Cutover to keyNew with keyOld in TOKEN_ENCRYPTION_KEY_PREVIOUS.
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', keyNew);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', keyOld);
    expect(isTokenEncryptionPreviousKeyConfigured()).toBe(true);

    // Same key in both slots is ignored as a non-distinct predecessor.
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', keyNew);
    expect(isTokenEncryptionPreviousKeyConfigured()).toBe(false);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', keyOld);

    const legacyOpened = decryptSecretWithMetadata(legacyCiphertext);
    expect(legacyOpened).toEqual({
      plaintext: 'refresh-token-v1-legacy',
      keySlot: 'previous',
      needsReencryption: true,
    });

    const freshCiphertext = encryptSecret('refresh-token-v2-fresh');
    expect(decryptSecretWithMetadata(freshCiphertext)).toEqual({
      plaintext: 'refresh-token-v2-fresh',
      keySlot: 'current',
      needsReencryption: false,
    });
    expect(reencryptSecretIfNeeded(freshCiphertext)).toEqual({
      ciphertext: freshCiphertext,
      rotated: false,
    });

    const rotated = reencryptSecretIfNeeded(legacyCiphertext);
    expect(rotated.rotated).toBe(true);
    expect(rotated.ciphertext).not.toBe(legacyCiphertext);

    // Phase C: Retire TOKEN_ENCRYPTION_KEY_PREVIOUS — rotated & fresh survive; unrotated fails closed.
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '');
    expect(decryptSecret(freshCiphertext)).toBe('refresh-token-v2-fresh');
    expect(decryptSecret(rotated.ciphertext)).toBe('refresh-token-v1-legacy');
    expect(() => decryptSecret(legacyCiphertext)).toThrow('Unable to authenticate encrypted token.');

    // Ciphertext from an unrelated key never authenticates even during rotation.
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', keyUnrelated);
    const rogueCiphertext = encryptSecret('rogue-token');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', keyNew);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', keyOld);
    expect(() => decryptSecret(rogueCiphertext)).toThrow('Unable to authenticate encrypted token.');
  });
});

describe('Gate 4 — Connector Restore, Disconnect, and Reconnect across key rotation', () => {
  const KEY_OLD = '11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff';
  const KEY_NEW = 'ffeeddccbbaa00998877665544332211ffeeddccbbaa00998877665544332211';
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

  it('restores active Dropbox & Google Drive connectors during rotation, re-encrypts stored tokens to the new key, and survives retiring the old key', async () => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', KEY_OLD);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '');

    const futureIso = new Date(Date.now() + 3_600_000).toISOString();
    const rows = new Map<string, StoredConnectorRecord>([
      [
        'dropbox',
        {
          user_id: USER_ID,
          provider: 'dropbox',
          account_email: 'owner@example.com',
          scope: 'account_info.read',
          encrypted_refresh_token: encryptSecret('dbx-old-refresh-token'),
          encrypted_access_token: encryptSecret('dbx-old-access-token'),
          access_token_expires_at: futureIso,
          updated_at: new Date().toISOString(),
        },
      ],
      [
        'google_drive',
        {
          user_id: USER_ID,
          provider: 'google_drive',
          account_email: 'owner@example.com',
          scope: 'https://www.googleapis.com/auth/drive.file',
          encrypted_refresh_token: encryptSecret('gdrive-old-refresh-token'),
          encrypted_access_token: encryptSecret('gdrive-old-access-token'),
          access_token_expires_at: futureIso,
          drive_folder_id: 'folder-123',
          updated_at: new Date().toISOString(),
        },
      ],
    ]);

    let patchCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method || 'GET').toUpperCase();
        const providerMatch = url.match(/provider=eq\.([a-z_]+)/);
        const provider = providerMatch?.[1] || '';

        if (url.includes('/rest/v1/user_connectors') && method === 'GET') {
          const row = rows.get(provider);
          return new Response(JSON.stringify(row ? [row] : []), { status: 200 });
        }
        if (url.includes('/rest/v1/user_connectors') && method === 'PATCH') {
          patchCalls += 1;
          const body = JSON.parse(String(init?.body || '{}')) as Partial<StoredConnectorRecord>;
          const existing = rows.get(provider);
          if (existing) {
            rows.set(provider, { ...existing, ...body });
          }
          return new Response(null, { status: 204 });
        }
        return new Response('unexpected', { status: 500 });
      })
    );

    // Cutover to KEY_NEW with KEY_OLD as predecessor.
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', KEY_NEW);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', KEY_OLD);

    const dbxResolved = await resolveDropboxAccessToken(USER_ID);
    expect(dbxResolved?.accessToken).toBe('dbx-old-access-token');

    const driveResolved = await resolveValidDriveAccessToken(USER_ID);
    expect(driveResolved?.accessToken).toBe('gdrive-old-access-token');
    expect(patchCalls).toBe(2);

    // Both rows are now sealed under KEY_NEW; a second rotation check is a 0-write no-op.
    const secondPass = await rotateConnectorRecordTokens(
      { supabaseUrl: SUPABASE_URL, serviceKey: SERVICE_KEY },
      USER_ID,
      'dropbox'
    );
    expect(secondPass).toEqual({ found: true, rotated: false });
    expect(patchCalls).toBe(2);

    // Retire KEY_OLD completely — both connectors still restore cleanly under KEY_NEW alone!
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '');
    const dbxAfterRetire = await resolveDropboxAccessToken(USER_ID);
    const driveAfterRetire = await resolveValidDriveAccessToken(USER_ID);
    expect(dbxAfterRetire?.accessToken).toBe('dbx-old-access-token');
    expect(driveAfterRetire?.accessToken).toBe('gdrive-old-access-token');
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

    // In-flight OAuth state cookie issued seconds BEFORE rotation cutover.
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

    // Cutover to KEY_NEW + KEY_OLD as predecessor.
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', KEY_NEW);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', KEY_OLD);

    // 1) Disconnect: decrypts legacy token via KEY_OLD, revokes at Dropbox, deletes row.
    const deleted = await deleteDropboxConnectorRecord(USER_ID);
    expect(deleted).toBe(true);
    expect(revokedBearerHeaders).toEqual(['Bearer dbx-legacy-at-to-revoke']);
    expect(storedRow).toBeNull();

    // 2) Reconnect: in-flight OAuth state cookie unseals via KEY_OLD, and new row seals under KEY_NEW.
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

    // Retire KEY_OLD — newly reconnected tokens decrypt cleanly under KEY_NEW alone!
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '');
    expect(decryptSecret(storedRow!.encrypted_refresh_token)).toBe('dbx-reconnected-rt-v2');
    expect(decryptSecret(storedRow!.encrypted_access_token!)).toBe('dbx-reconnected-at-v2');
  });
});
