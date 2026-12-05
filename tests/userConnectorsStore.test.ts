import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  deleteConnectorRecord,
  getConnectorRecord,
  upsertConnectorRecord,
} from '../src/lib/userConnectorsStore';

const KEY = 'd'.repeat(64);
const ENV = { supabaseUrl: 'https://test-project.supabase.co', serviceKey: 'svc-key' };

interface FetchCall {
  url: string;
  init?: RequestInit;
}

function stubStoreFetch(options: { rows?: unknown[]; deleteOk?: boolean; capture?: FetchCall[] }) {
  const capture = options.capture ?? [];
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    capture.push({ url, init });
    const method = init?.method || 'GET';
    if (method === 'GET') {
      return new Response(JSON.stringify(options.rows ?? []), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (method === 'DELETE') {
      return new Response(null, { status: options.deleteOk === false ? 500 : 204 });
    }
    return new Response('', { status: 201 });
  });
  vi.stubGlobal('fetch', mock);
  return { mock, capture };
}

describe('userConnectorsStore — shared connector storage', () => {
  beforeEach(() => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', KEY);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('returns the row for the (user, provider) pair only', async () => {
    const capture: FetchCall[] = [];
    stubStoreFetch({
      rows: [{ user_id: 'u-1', provider: 'notion', account_email: 'a@b.c' }],
      capture,
    });
    const row = await getConnectorRecord(ENV, 'u-1', 'notion');
    expect(row?.provider).toBe('notion');
    expect(capture[0].url).toContain('user_id=eq.u-1');
    expect(capture[0].url).toContain('provider=eq.notion');
  });

  it('stores tokens encrypted (v1:iv:tag:ct) with merge-duplicates upsert', async () => {
    const capture: FetchCall[] = [];
    stubStoreFetch({ capture });
    await upsertConnectorRecord(ENV, {
      userId: 'u-1',
      provider: 'github',
      accountEmail: 'a@b.c',
      scope: 'read:user',
      refreshToken: 'PLAIN-RT-1',
      accessToken: 'PLAIN-AT-2',
      expiresAt: null,
    });
    const write = capture.find((c) => c.init?.method === 'POST');
    expect(write).toBeDefined();
    expect(write?.url).toContain('on_conflict=user_id,provider');
    expect((write?.init?.headers as Record<string, string>)['Prefer']).toContain('merge-duplicates');
    const body = JSON.parse(String(write?.init?.body)) as Record<string, string | null>;
    expect(body.provider).toBe('github');
    expect(body.access_token_expires_at).toBeNull();
    expect(body.encrypted_access_token).not.toContain('PLAIN-AT-2');
    expect(body.encrypted_refresh_token).not.toContain('PLAIN-RT-1');
    expect(String(body.encrypted_access_token).startsWith('v1:')).toBe(true);
  });

  it('merges provider-specific extras into the row', async () => {
    const capture: FetchCall[] = [];
    stubStoreFetch({ capture });
    await upsertConnectorRecord(ENV, {
      userId: 'u-1',
      provider: 'google_drive',
      scope: 'drive.file',
      refreshToken: 'rt',
      accessToken: 'at',
      expiresAt: '2026-12-05T00:00:00Z',
      extra: { drive_folder_id: 'folder-9' },
    });
    const body = JSON.parse(String(capture[0].init?.body)) as Record<string, string>;
    expect(body.drive_folder_id).toBe('folder-9');
  });

  it('reports the true delete outcome', async () => {
    stubStoreFetch({ deleteOk: true });
    expect(await deleteConnectorRecord(ENV, 'u-1', 'notion')).toBe(true);
    stubStoreFetch({ deleteOk: false });
    expect(await deleteConnectorRecord(ENV, 'u-1', 'notion')).toBe(false);
    expect(await deleteConnectorRecord({ supabaseUrl: ENV.supabaseUrl, serviceKey: '' }, 'u-1', 'notion')).toBe(false);
  });
});
