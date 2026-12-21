import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  decryptSecret,
  encryptSecret,
  isTokenEncryptionConfigured,
} from '@/lib/tokenEncryption';
import {
  GOOGLE_DRIVE_METADATA_SCOPE,
  GOOGLE_DRIVE_SCOPE,
  buildGoogleDriveAuthUrl,
  ensureWorkspaceFolder,
  getGoogleDriveConfig,
} from '@/lib/googleDriveConnector';
import { GET as driveGet, POST as drivePost } from '@/app/api/connectors/google-drive/route';
import {
  GDRIVE_OAUTH_COOKIE,
  GET as driveConnectGet,
} from '@/app/api/connectors/google-drive/connect/route';
import { GET as driveCallbackGet } from '@/app/api/connectors/google-drive/callback/route';
import { TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

const TEST_KEY_HEX = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('tokenEncryption (AES-256-GCM)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('encrypts and decrypts secrets with unique IVs and detects tampering', () => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', TEST_KEY_HEX);
    expect(isTokenEncryptionConfigured()).toBe(true);

    const c1 = encryptSecret('1//refresh-secret-token');
    const c2 = encryptSecret('1//refresh-secret-token');
    expect(c1).not.toBe(c2);
    expect(c1.startsWith('v1:')).toBe(true);
    expect(c1).not.toContain('refresh-secret-token');
    expect(decryptSecret(c1)).toBe('1//refresh-secret-token');

    const parts = c1.split(':');
    const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:AAAA`;
    expect(() => decryptSecret(tampered)).toThrow();
  });

  it('rejects missing or short encryption keys', () => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', 'too-short');
    expect(isTokenEncryptionConfigured()).toBe(false);
    expect(() => encryptSecret('abc')).toThrow();
  });
});

describe('Google Drive incremental consent connector', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://yqzhgogmtscoqejuxplv.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_test');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'google-client-id.apps.googleusercontent.com');
    vi.stubEnv('GOOGLE_CLIENT_SECRET', 'google-client-secret');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', TEST_KEY_HEX);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('builds OAuth URL requesting drive.file + metadata.readonly incremental scope + PKCE S256', () => {
    const authUrl = new URL(
      buildGoogleDriveAuthUrl({
        clientId: 'cid',
        redirectUri: 'https://celasay.vercel.app/api/connectors/google-drive/callback',
        state: 'state-123',
        codeChallenge: 'challenge-xyz',
      })
    );
    const scope = authUrl.searchParams.get('scope') || '';
    expect(scope).toContain(GOOGLE_DRIVE_SCOPE);
    expect(scope.split(' ')).toContain(GOOGLE_DRIVE_METADATA_SCOPE);
    expect(scope.split(' ')).not.toContain('https://www.googleapis.com/auth/drive');
    expect(authUrl.searchParams.get('access_type')).toBe('offline');
    expect(authUrl.searchParams.get('include_granted_scopes')).toBe('true');
    expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256');
  });

  it('fails closed 401 across all Google Drive connector routes when unauthenticated', async () => {
    const routes = [
      () => driveGet(new NextRequest('http://localhost/api/connectors/google-drive')),
      () =>
        drivePost(
          new NextRequest('http://localhost/api/connectors/google-drive', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'sync', files: [] }),
          })
        ),
      () =>
        driveConnectGet(
          new NextRequest('http://localhost/api/connectors/google-drive/connect')
        ),
      () =>
        driveCallbackGet(
          new NextRequest('http://localhost/api/connectors/google-drive/callback?code=c&state=s')
        ),
    ];

    for (const call of routes) {
      const res = await call();
      expect(res.status).toBe(401);
    }
  });

  it('connect -> callback exchanges PKCE code, stores AES-GCM encrypted refresh token, and syncs files', async () => {
    const storedRows: Record<string, unknown>[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/auth/v1/user')) {
          return Response.json(TEST_USER);
        }
        if (url === 'https://oauth2.googleapis.com/token') {
          return Response.json({
            access_token: 'goog-access-token',
            refresh_token: 'goog-refresh-token',
            expires_in: 3600,
            scope: GOOGLE_DRIVE_SCOPE,
          });
        }
        if (url === 'https://www.googleapis.com/oauth2/v2/userinfo') {
          return Response.json({ email: 'drive-owner@example.com' });
        }
        if (url.includes('/rest/v1/user_connectors') && init?.method === 'POST') {
          const parsed = JSON.parse(String(init.body)) as Record<string, unknown>;
          storedRows.push(parsed);
          return new Response('', { status: 201 });
        }
        if (url.includes('/rest/v1/user_connectors') && (!init?.method || init.method === 'GET')) {
          return Response.json(storedRows);
        }
        if (url.includes('/rest/v1/user_connectors') && init?.method === 'PATCH') {
          return new Response(null, { status: 204 });
        }
        if (url.includes('/rest/v1/user_connectors') && init?.method === 'DELETE') {
          storedRows.length = 0;
          return new Response(null, { status: 204 });
        }
        if (url.startsWith('https://www.googleapis.com/drive/v3/files') && init?.method === 'POST') {
          return Response.json({
            id: 'folder-123',
            webViewLink: 'https://drive.google.com/drive/folders/folder-123',
          });
        }
        if (url.startsWith('https://www.googleapis.com/drive/v3/files')) {
          return Response.json({ files: [] });
        }
        if (url.startsWith('https://www.googleapis.com/upload/drive/v3/files')) {
          return Response.json({
            id: 'file-1',
            name: 'index.html',
            mimeType: 'text/html',
            webViewLink: 'https://drive.google.com/file/d/file-1/view',
          });
        }
        if (url === 'https://oauth2.googleapis.com/revoke') {
          expect(url).not.toContain('?');
          expect(String(init?.body || '')).toBe('token=goog-refresh-token');
          return new Response('', { status: 200 });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      })
    );

    // 1. Start OAuth connect
    const connectRes = await driveConnectGet(
      new NextRequest('https://celasay.vercel.app/api/connectors/google-drive/connect', {
        headers: {
          Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
          'x-forwarded-proto': 'https',
          'x-forwarded-for': '10.2.0.1',
        },
      })
    );
    expect(connectRes.status).toBe(307);
    const redirectLocation = new URL(connectRes.headers.get('location') || '');
    expect(redirectLocation.hostname).toBe('accounts.google.com');
    const state = redirectLocation.searchParams.get('state') || '';
    const oauthCookie = connectRes.cookies.get(GDRIVE_OAUTH_COOKIE)?.value || '';
    expect(oauthCookie).toBeTruthy();

    // 2. Reject mismatched state (CSRF protection)
    const badCallback = await driveCallbackGet(
      new NextRequest(
        `https://celasay.vercel.app/api/connectors/google-drive/callback?code=abc&state=wrong-state`,
        {
          headers: {
            Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
            cookie: `${GDRIVE_OAUTH_COOKIE}=${oauthCookie}`,
          },
        }
      )
    );
    expect(badCallback.headers.get('location')).toContain('connector_error=invalid_oauth_state');

    // 3. Valid callback encrypts tokens into user_connectors
    const goodCallback = await driveCallbackGet(
      new NextRequest(
        `https://celasay.vercel.app/api/connectors/google-drive/callback?code=auth-code-1&state=${encodeURIComponent(
          state
        )}`,
        {
          headers: {
            Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
            cookie: `${GDRIVE_OAUTH_COOKIE}=${oauthCookie}`,
          },
        }
      )
    );
    expect(goodCallback.status).toBe(307);
    expect(goodCallback.headers.get('location')).toContain('connector_connected=google_drive');
    expect(storedRows).toHaveLength(1);
    expect(storedRows[0].account_email).toBe('drive-owner@example.com');
    expect(String(storedRows[0].encrypted_refresh_token)).not.toContain('goog-refresh-token');
    expect(decryptSecret(String(storedRows[0].encrypted_refresh_token))).toBe('goog-refresh-token');

    // 4. Status route never exposes tokens
    const statusRes = await driveGet(
      new NextRequest('https://celasay.vercel.app/api/connectors/google-drive?listFiles=1', {
        headers: { Authorization: `Bearer ${TEST_ACCESS_TOKEN}`, 'x-forwarded-for': '10.2.0.2' },
      })
    );
    expect(statusRes.status).toBe(200);
    const statusJson = await statusRes.json();
    expect(statusJson.connected).toBe(true);
    expect(statusJson.accountEmail).toBe('drive-owner@example.com');
    expect(JSON.stringify(statusJson)).not.toContain('goog-refresh-token');
    expect(JSON.stringify(statusJson)).not.toContain('goog-access-token');

    // 5. Sync workspace files to Google Drive
    const syncRes = await drivePost(
      new NextRequest('https://celasay.vercel.app/api/connectors/google-drive', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
          'Content-Type': 'application/json',
          'x-forwarded-for': '10.2.0.3',
        },
        body: JSON.stringify({
          action: 'sync',
          files: [{ path: 'index.html', content: '<h1>Hello</h1>' }],
        }),
      })
    );
    expect(syncRes.status).toBe(200);
    const syncJson = await syncRes.json();
    expect(syncJson.ok).toBe(true);
    expect(syncJson.syncedCount).toBe(1);

    // 6. Disconnect revokes & deletes connector row
    const discRes = await drivePost(
      new NextRequest('https://celasay.vercel.app/api/connectors/google-drive', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
          'Content-Type': 'application/json',
          'x-forwarded-for': '10.2.0.4',
        },
        body: JSON.stringify({ action: 'disconnect' }),
      })
    );
    expect(discRes.status).toBe(200);
    expect(storedRows).toHaveLength(0);
  });
});

describe('Pinned Drive folder (owner-chosen workspace root)', () => {
  const VALID_PIN = '1E019zdPvZPeYEgEFkyNx1bgDblBqigeY';

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://yqzhgogmtscoqejuxplv.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_test');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'google-client-id.apps.googleusercontent.com');
    vi.stubEnv('GOOGLE_CLIENT_SECRET', 'google-client-secret');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', TEST_KEY_HEX);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('is unset by default, so existing deployments keep auto-creating their folder', () => {
    expect(getGoogleDriveConfig().pinnedFolderId).toBeNull();
  });

  it('rejects a malformed value instead of silently redirecting the connector', () => {
    for (const bad of ['', '   ', '../../etc', "abc' or name = 'x", 'short', 'a'.repeat(101), '<script>']) {
      vi.stubEnv('GOOGLE_DRIVE_PINNED_FOLDER_ID', bad);
      expect(getGoogleDriveConfig().pinnedFolderId, `must reject: ${bad}`).toBeNull();
    }
  });

  it('ignores the platform pin even if it was previously cached by another account', async () => {
    vi.stubEnv('GOOGLE_DRIVE_PINNED_FOLDER_ID', VALID_PIN);
    vi.stubEnv('CELASAY_OWNER_ID', TEST_USER.id);
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ files: [{ id: 'personal-folder' }] }));
    vi.stubGlobal('fetch', fetchMock);
    const folder = await ensureWorkspaceFolder(TEST_ACCESS_TOKEN, VALID_PIN, 'other-account');
    expect(folder.id).toBe('personal-folder');
    expect(fetchMock.mock.calls[0][0]).not.toContain(VALID_PIN);
  });

  it('uses the pinned folder without searching for or creating another one', async () => {
    vi.stubEnv('GOOGLE_DRIVE_PINNED_FOLDER_ID', VALID_PIN);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    vi.stubEnv('CELASAY_OWNER_ID', TEST_USER.id);
    const folder = await ensureWorkspaceFolder(TEST_ACCESS_TOKEN, 'cached-folder-id', TEST_USER.id);

    expect(folder.id).toBe(VALID_PIN);
    expect(folder.webViewLink).toContain(encodeURIComponent(VALID_PIN));
    // The pin wins over the cached folder, and nothing is looked up or created.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses the pin via token probe when no owner identity is configured', async () => {
    vi.stubEnv('GOOGLE_DRIVE_PINNED_FOLDER_ID', VALID_PIN);
    vi.stubEnv('CELASAY_OWNER_ID', '');
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(`/files/${VALID_PIN}?`)) {
        return Response.json({
          id: VALID_PIN,
          trashed: false,
          webViewLink: 'https://drive.google.com/drive/folders/pinned-link',
        });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const folder = await ensureWorkspaceFolder(TEST_ACCESS_TOKEN, null, 'any-account');

    expect(folder.id).toBe(VALID_PIN);
    expect(folder.webViewLink).toBe('https://drive.google.com/drive/folders/pinned-link');
    // Exactly one call: the probe. No search, no create.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls through to folder search when the probe cannot see the pin', async () => {
    vi.stubEnv('GOOGLE_DRIVE_PINNED_FOLDER_ID', VALID_PIN);
    vi.stubEnv('CELASAY_OWNER_ID', '');
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(`/files/${VALID_PIN}?`)) {
        return new Response('not found', { status: 404 });
      }
      if (url.includes('/files?q=')) {
        return Response.json({ files: [{ id: 'found-folder' }] });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const folder = await ensureWorkspaceFolder(TEST_ACCESS_TOKEN, null, 'any-account');

    expect(folder.id).toBe('found-folder');
  });

  it('never probes the pin when a configured owner is someone else', async () => {
    vi.stubEnv('GOOGLE_DRIVE_PINNED_FOLDER_ID', VALID_PIN);
    vi.stubEnv('CELASAY_OWNER_ID', TEST_USER.id);
    const seen: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      seen.push(url);
      return Response.json({ files: [{ id: 'personal-folder' }] });
    });
    vi.stubGlobal('fetch', fetchMock);

    const folder = await ensureWorkspaceFolder(TEST_ACCESS_TOKEN, null, 'other-account');

    expect(folder.id).toBe('personal-folder');
    // Hard block: the pinned id is never sent to Drive at all.
    expect(seen.some((u) => u.includes(VALID_PIN))).toBe(false);
  });
});
