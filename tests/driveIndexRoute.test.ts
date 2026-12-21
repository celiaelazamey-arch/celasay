import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as driveGet, POST as drivePost } from '@/app/api/connectors/google-drive/route';
import { encryptSecret } from '@/lib/tokenEncryption';
import { GOOGLE_DRIVE_METADATA_SCOPE, GOOGLE_DRIVE_SCOPE } from '@/lib/googleDriveConnector';
import { TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

const TEST_KEY_HEX = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const LISTED_FILES = [
  {
    id: 'd1',
    name: 'تقرير المبيعات الشهري.pdf',
    mimeType: 'application/pdf',
    modifiedTime: '2026-12-01T00:00:00.000Z',
    webViewLink: 'https://drive.google.com/file/d1',
  },
];

interface Captured {
  upserts: Record<string, unknown>[][];
  rpcBodies: Record<string, unknown>[];
  driveCalls: string[];
}

function stubDrive(
  opts: { indexTableMissing?: boolean; rpcMissing?: boolean; scope?: string } = {}
): Captured {
  const captured: Captured = { upserts: [], rpcBodies: [], driveCalls: [] };
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);

    if (url.endsWith('/auth/v1/user')) return Response.json(TEST_USER);

    // Every Drive/upload call is counted: the metadata gate must stop before any.
    if (/googleapis\.com\/(?:upload\/)?drive\//.test(url)) captured.driveCalls.push(url);

    if (url.includes('/rest/v1/user_connectors')) {
      if (!init?.method || init.method === 'GET') {
        return Response.json([
          {
            user_id: TEST_USER.id,
            provider: 'google_drive',
            account_email: 'owner@example.com',
            scope: opts.scope ?? `${GOOGLE_DRIVE_SCOPE} ${GOOGLE_DRIVE_METADATA_SCOPE}`,
            encrypted_refresh_token: encryptSecret('real-refresh-token'),
            encrypted_access_token: null,
            access_token_expires_at: null,
            drive_folder_id: 'folder-123',
            updated_at: new Date().toISOString(),
          },
        ]);
      }
      return new Response(null, { status: 204 });
    }

    if (url.includes('/rest/v1/drive_file_index')) {
      if (opts.indexTableMissing) {
        return Response.json({ code: 'PGRST205', message: 'Could not find the table' }, { status: 404 });
      }
      captured.upserts.push(JSON.parse(String(init?.body)) as Record<string, unknown>[]);
      return new Response(null, { status: 201 });
    }

    if (url.includes('/rest/v1/rpc/match_drive_files')) {
      if (opts.rpcMissing) return new Response('not found', { status: 404 });
      captured.rpcBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Response.json([
        {
          drive_file_id: 'd1',
          name: 'تقرير المبيعات الشهري.pdf',
          mime_type: 'application/pdf',
          web_view_link: 'https://drive.google.com/file/d1',
          excerpt: '',
          source: 'drive-metadata',
          similarity: 0.81,
        },
      ]);
    }

    if (url === 'https://oauth2.googleapis.com/token') {
      return Response.json({ access_token: 'fresh-access-token', expires_in: 3600 });
    }

    // cached-folder check inside ensureWorkspaceFolder
    if (url.includes('drive/v3/files/folder-123')) {
      return Response.json({ id: 'folder-123', webViewLink: 'https://drive.google.com/drive/folders/folder-123' });
    }

    // folder listing
    if (url.includes('drive/v3/files?') && !init?.method) {
      return Response.json({ files: LISTED_FILES });
    }

    throw new Error(`unstubbed call: ${init?.method || 'GET'} ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return captured;
}

function authed(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {}
): NextRequest {
  return new NextRequest(url, {
    method: init.method,
    body: init.body,
    headers: {
      Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
      cookie: `sb-access-token=${TEST_ACCESS_TOKEN}`,
      ...(init.headers ?? {}),
    },
  });
}

function post(body: unknown): NextRequest {
  return authed('http://localhost/api/connectors/google-drive', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('Google Drive semantic index route', () => {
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

  it('index-drive lists the app workspace folder and upserts metadata rows', async () => {
    const captured = stubDrive();
    const res = await drivePost(post({ action: 'index-drive' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.listedCount).toBe(1);
    expect(body.indexedCount).toBe(1);
    expect(body.indexAvailable).toBe(true);

    expect(captured.upserts).toHaveLength(1);
    const [row] = captured.upserts[0];
    expect(row.user_id).toBe(TEST_USER.id);
    expect(row.drive_file_id).toBe('d1');
    expect(row.source).toBe('drive-metadata');
    expect(row.excerpt).toBe('');
    expect(JSON.parse(String(row.embedding))).toHaveLength(128);
  });

  it('index-drive says indexAvailable:false when the migration is not applied yet', async () => {
    stubDrive({ indexTableMissing: true });
    const res = await drivePost(post({ action: 'index-drive' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    // المزامنة نفسها لم تفشل — الفهرس غائب ويُعلَن، لا نجاح صامت.
    expect(body.ok).toBe(true);
    expect(body.indexAvailable).toBe(false);
    expect(body.indexedCount).toBe(0);
  });

  it('indexSearch queries the RPC scoped to the authenticated user only', async () => {
    const captured = stubDrive();
    const res = await driveGet(
      authed('http://localhost/api/connectors/google-drive?indexSearch=' +
        encodeURIComponent('ملخص مبيعات هذا الشهر'))
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.indexAvailable).toBe(true);
    expect(body.matches).toHaveLength(1);
    expect(body.matches[0].driveFileId).toBe('d1');
    expect(body.matches[0].similarity).toBeCloseTo(0.81);

    expect(captured.rpcBodies).toHaveLength(1);
    expect(captured.rpcBodies[0].p_user_id).toBe(TEST_USER.id);
  });

  it('indexSearch reports unavailable instead of inventing empty success', async () => {
    stubDrive({ rpcMissing: true });
    const res = await driveGet(
      authed('http://localhost/api/connectors/google-drive?indexSearch=عقد')
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.indexAvailable).toBe(false);
    expect(body.matches).toEqual([]);
  });

  it('rejects unauthenticated indexing', async () => {
    stubDrive();
    const req = new NextRequest('http://localhost/api/connectors/google-drive', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'index-drive' }),
    });
    const res = await drivePost(req);
    expect(res.status).toBe(401);
  });

  it('index-drive refuses a drive.file-only grant with 409 drive-metadata-scope-required before any Drive call', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      const captured = stubDrive({ scope: GOOGLE_DRIVE_SCOPE });
      const res = await drivePost(post({ action: 'index-drive' }));
      expect(res.status).toBe(409);
      expect(res.headers.get('Cache-Control')).toContain('private, no-store');
      const body = await res.json();
      expect(body).toEqual({
        ok: false,
        connected: true,
        error: 'drive-metadata-scope-required',
        reconnectUrl: '/api/connectors/google-drive/connect',
      });
      expect(captured.driveCalls).toEqual([]);
      expect(captured.upserts).toEqual([]);
      const audit = info.mock.calls
        .map((call) => String(call[0]))
        .find((line) => line.includes('drive-indexed'));
      expect(audit).toBeTruthy();
      expect(JSON.parse(audit as string)).toMatchObject({
        component: 'google-drive',
        action: 'drive-indexed',
        outcome: 'denied',
      });
    } finally {
      info.mockRestore();
    }
  });

  it('GET reports requiresReconsent:true for a drive.file-only grant and keeps the stored scope visible', async () => {
    const captured = stubDrive({ scope: GOOGLE_DRIVE_SCOPE });
    const res = await driveGet(authed('http://localhost/api/connectors/google-drive'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.connected).toBe(true);
    expect(body.requiresReconsent).toBe(true);
    expect(body.scope).toBe(GOOGLE_DRIVE_SCOPE);
    expect(captured.driveCalls).toEqual([]);
  });

  it('GET reports requiresReconsent:false once drive.metadata.readonly is granted', async () => {
    stubDrive();
    const res = await driveGet(authed('http://localhost/api/connectors/google-drive'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.connected).toBe(true);
    expect(body.requiresReconsent).toBe(false);
  });
});
