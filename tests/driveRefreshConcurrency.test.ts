import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resolveValidDriveAccessToken } from '@/lib/googleDriveConnector';
import { decryptSecret, encryptSecret } from '@/lib/tokenEncryption';
import type { StoredConnectorRecord } from '@/lib/userConnectorsStore';

// Deterministic HTTP simulation, NOT an independent PostgreSQL concurrency test.
const user = '11111111-1111-4111-8111-111111111111';
let row: StoredConnectorRecord | null;
let exchanges: Array<(response: Response) => void>;
let entered: () => void;
let countExpected: number;
let ready: Promise<void>;
function waitForExchanges(count: number) {
  countExpected = count;
  ready = new Promise<void>(resolve => { entered = resolve; });
}
function token(value: string) { return Response.json({ access_token: value, expires_in: 3600 }); }
beforeEach(() => {
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'secret');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.example');
  vi.stubEnv('GOOGLE_CLIENT_ID', 'client'); vi.stubEnv('GOOGLE_CLIENT_SECRET', 'secret');
  row = { user_id: user, provider: 'google_drive', account_email: 'a@example.com', scope: 'original',
    encrypted_refresh_token: encryptSecret('refresh'), encrypted_access_token: encryptSecret('expired'),
    access_token_expires_at: '2000-01-01T00:00:00.000Z', drive_folder_id: 'folder', updated_at: '2020-01-01T00:00:00.000Z' };
  exchanges = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname === 'oauth2.googleapis.com') {
      return new Promise<Response>(resolve => { exchanges.push(resolve); if (exchanges.length === countExpected) entered(); });
    }
    if (url.pathname !== '/rest/v1/user_connectors') throw new Error('unexpected request');
    if (!init?.method || init.method === 'GET') return Response.json(row ? [row] : []);
    if (init.method !== 'PATCH') throw new Error('refresh must not upsert');
    const p = url.searchParams;
    const matches = row && p.get('user_id') === `eq.${row.user_id}` && p.get('provider') === `eq.${row.provider}` &&
      p.get('updated_at') === `eq.${row.updated_at}` && p.get('encrypted_refresh_token') === `eq.${row.encrypted_refresh_token}` &&
      p.get('encrypted_access_token') === (row.encrypted_access_token === null ? 'is.null' : `eq.${row.encrypted_access_token}`);
    if (!matches || !row) return Response.json([]);
    row = { ...row, ...JSON.parse(String(init.body)) };
    return Response.json([row]);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('does not recreate a connector deleted while Google responds', async () => {
  waitForExchanges(1); const run = resolveValidDriveAccessToken(user); await ready;
  row = null; exchanges[0](token('new'));
  await expect(run).rejects.toThrow('CONNECTOR_DISCONNECTED'); expect(row).toBeNull();
});
it('uses the winner after CAS mismatch without overwriting folder or scope', async () => {
  waitForExchanges(2); const a = resolveValidDriveAccessToken(user); const b = resolveValidDriveAccessToken(user); await ready;
  exchanges[0](token('winner')); expect((await a)?.accessToken).toBe('winner');
  row = { ...row!, drive_folder_id: 'new-folder', scope: 'new-scope' };
  exchanges[1](token('loser')); const result = await b;
  expect(result?.accessToken).toBe('winner'); expect(result?.record.drive_folder_id).toBe('new-folder');
  expect(row!.scope).toBe('new-scope'); expect(decryptSecret(row!.encrypted_access_token!)).toBe('winner');
});
it('recovers a winner saved before a concurrent invalid_grant', async () => {
  waitForExchanges(2); const a = resolveValidDriveAccessToken(user); const b = resolveValidDriveAccessToken(user); await ready;
  exchanges[0](token('winner')); await a;
  exchanges[1](Response.json({ error: 'invalid_grant' }, { status: 400 }));
  expect((await b)?.accessToken).toBe('winner');
});
it('preserves the provider error when reread is still expired', async () => {
  waitForExchanges(1); const run = resolveValidDriveAccessToken(user); await ready;
  exchanges[0](Response.json({ error: 'invalid_grant' }, { status: 400 }));
  await expect(run).rejects.toThrow('invalid_grant');
});
it('fails closed on a CAS conflict with no usable newer token', async () => {
  waitForExchanges(1); const run = resolveValidDriveAccessToken(user); await ready;
  row = { ...row!, updated_at: '2021-01-01T00:00:00.000Z', drive_folder_id: 'changed' };
  exchanges[0](token('new')); await expect(run).rejects.toThrow('CONNECTOR_REFRESH_CONFLICT');
  expect(row!.drive_folder_id).toBe('changed');
});
it('keeps pinned-folder isolation on the record returned by refresh', async () => {
  vi.stubEnv('GOOGLE_DRIVE_PINNED_FOLDER_ID', 'pinnedFolder123');
  vi.stubEnv('CELASAY_OWNER_ID', 'someone-else');
  row = { ...row!, drive_folder_id: 'pinnedFolder123' };
  waitForExchanges(1); const run = resolveValidDriveAccessToken(user); await ready;
  exchanges[0](token('new'));
  expect((await run)?.record.drive_folder_id).toBeNull();
  expect(row!.drive_folder_id).toBe('pinnedFolder123');
});
