import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as drivePost } from '@/app/api/connectors/google-drive/route';
import { encryptSecret } from '@/lib/tokenEncryption';
import { TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';
import { GOOGLE_DRIVE_SYNC_MAX_BODY_BYTES } from '@/lib/bodyGuard';

const TEST_KEY_HEX = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function post(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/connectors/google-drive', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
      cookie: `sb-access-token=${TEST_ACCESS_TOKEN}`,
    },
    body: JSON.stringify(body),
  });
}

/**
 * A Supabase stub that only returns a session when the owner filter matches this
 * user. That mirrors the real gateway, where the filter is what enforces
 * ownership — so these tests fail if the route ever drops it.
 */
function stubSupabase(opts: { ownedSession?: boolean; files?: { path: string; content: string }[] }) {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);

    if (url.endsWith('/auth/v1/user')) return Response.json(TEST_USER);

    if (url.includes('/rest/v1/user_connectors')) {
      if (!init?.method || init.method === 'GET') {
        return Response.json([
          {
            user_id: TEST_USER.id,
            provider: 'google_drive',
            account_email: 'owner@example.com',
            scope: 'drive.file',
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

    if (url.includes('/rest/v1/agent_sessions')) {
      // The route must filter by user_id; if it does, an unowned id yields [].
      const owned = opts.ownedSession !== false && url.includes(`user_id=eq.${TEST_USER.id}`);
      return Response.json(owned ? [{ id: 'sess-1', title: 'مشروعي' }] : []);
    }

    if (url.includes('/rest/v1/workspace_files')) {
      return Response.json(opts.files ?? [{ path: '01-readme.md', content: '# hi' }]);
    }

    if (url === 'https://oauth2.googleapis.com/token') {
      return Response.json({ access_token: 'fresh-access-token', expires_in: 3600 });
    }
    if (url.includes('drive/v3/files') && !init?.method) {
      return Response.json({ files: [] });
    }
    // Folder resolution (ensureWorkspaceFolder) creates or reuses a folder first.
    if (url.includes('drive/v3/files') && init?.method === 'POST') {
      return Response.json({
        id: 'folder-123',
        webViewLink: 'https://drive.google.com/drive/folders/folder-123',
      });
    }
    if (url.includes('upload/drive/v3/files') && init?.method === 'POST') {
      return Response.json({ id: 'uploaded-1', name: '01 · 01-readme.md' });
    }
    throw new Error(`unstubbed call: ${init?.method || 'GET'} ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

describe('POST sync-project — full project backup to Drive', () => {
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

  it('requires a session id instead of guessing one', async () => {
    stubSupabase({});
    const res = await drivePost(post({ action: 'sync-project' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('session-id-required');
  });

  it("refuses another user's project with the same answer as a missing one", async () => {
    // The stub returns [] precisely because the owner filter does not match.
    stubSupabase({ ownedSession: false });
    const res = await drivePost(post({ action: 'sync-project', sessionId: 'someone-elses' }));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('project-not-found');
  });

  it('uploads the owner’s project files and reports the count', async () => {
    stubSupabase({
      ownedSession: true,
      files: [
        { path: 'a.md', content: 'a' },
        { path: 'b.md', content: 'b' },
      ],
    });
    const res = await drivePost(post({ action: 'sync-project', sessionId: 'sess-1' }));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.ok).toBe(true);
    expect(data.syncedCount).toBe(2);
    expect(data.folderUrl).toContain('folder-123');
  });

  it('accepts a multi-file browser sync larger than 1 MiB within the dedicated 10 MiB bound', async () => {
    stubSupabase({});
    const files = [
      { path: 'a.md', content: 'a'.repeat(550_000) },
      { path: 'b.md', content: 'b'.repeat(550_000) },
    ];
    const body = JSON.stringify({ action: 'sync', files });
    expect(new TextEncoder().encode(body).byteLength).toBeGreaterThan(1024 * 1024);
    expect(new TextEncoder().encode(body).byteLength).toBeLessThanOrEqual(GOOGLE_DRIVE_SYNC_MAX_BODY_BYTES);

    const res = await drivePost(post({ action: 'sync', files }));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.ok).toBe(true);
    expect(data.syncedCount).toBe(2);
  });

  it('returns 413 and cancels an over-limit sync stream before route-side sync work', async () => {
    const { calls } = stubSupabase({});
    let cancelStream!: () => void;
    const streamCancelled = new Promise<void>((resolve) => {
      cancelStream = resolve;
    });
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(GOOGLE_DRIVE_SYNC_MAX_BODY_BYTES + 1));
      },
      cancel() {
        cancelStream();
      },
    });
    const request = new NextRequest('http://localhost/api/connectors/google-drive', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
        cookie: `sb-access-token=${TEST_ACCESS_TOKEN}`,
      },
      body,
      duplex: 'half',
    } as ConstructorParameters<typeof NextRequest>[1]);

    const res = await drivePost(request);
    expect(res.status).toBe(413);
    expect((await res.json()).error).toBe('payload-too-large');
    await streamCancelled;
    expect(calls.some((url) => url.includes('/rest/v1/agent_sessions') || url.includes('/rest/v1/user_connectors'))).toBe(false);
  });

  it('keeps sync-project requests on the standard 1 MiB limit', async () => {
    const { calls } = stubSupabase({});
    const res = await drivePost(
      post({ action: 'sync-project', sessionId: 'sess-1', unused: 'x'.repeat(1024 * 1024) })
    );
    expect(res.status).toBe(413);
    expect((await res.json()).maxBytes).toBe(1024 * 1024);
    expect(calls.some((url) => url.includes('/rest/v1/agent_sessions'))).toBe(false);
  });

  it('reports an empty project instead of pretending it backed something up', async () => {
    stubSupabase({ ownedSession: true, files: [] });
    const res = await drivePost(post({ action: 'sync-project', sessionId: 'sess-1' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('project-has-no-files');
  });

  it('scopes the session lookup to the verified user id', async () => {
    const { calls } = stubSupabase({ ownedSession: true });
    await drivePost(post({ action: 'sync-project', sessionId: 'sess-1' }));
    const sessionCall = calls.find((u) => u.includes('/rest/v1/agent_sessions'));
    expect(sessionCall).toContain(`user_id=eq.${TEST_USER.id}`);
  });

  it.each(['sync', 'sync-project'])('blocks credential files before %s upload', async action => {
    const files = [{ path: 'private/.env', content: 'fixture' }];
    const { calls } = stubSupabase({files});
    const response = await drivePost(post({ action, files, sessionId: 'sess-1' }));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({error: 'charter-private-file'});
    expect(calls.some(url => /(^|\.)googleapis\.com$/.test(new URL(url).hostname))).toBe(false);
  });
});
