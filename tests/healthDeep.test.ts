import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as healthGet } from '../src/app/api/health/route';
import { stubSupabaseAuth, TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';
import { DEFAULT_SUPABASE_PROJECT_REF, DEFAULT_SUPABASE_URL } from '../src/lib/supabaseConfig';

function deepRequest(token?: string): NextRequest {
  return new NextRequest('http://localhost/api/health?deep=true', {
    method: 'GET',
    headers: {
      'x-forwarded-for': '10.0.0.5',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
}

/** 64-hex test key — satisfies the ≥16 requirement without being a real secret. */
const TEST_TOKEN_KEY = 'a'.repeat(64);

function stubConfiguredDriveEnv() {
  vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client-id.apps.googleusercontent.com');
  vi.stubEnv('GOOGLE_CLIENT_SECRET', 'test-google-secret');
  vi.stubEnv('NOTION_CLIENT_ID', 'test-notion-client-id');
  vi.stubEnv('NOTION_CLIENT_SECRET', 'test-notion-secret');
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', TEST_TOKEN_KEY);
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
  vi.stubEnv('BATTLE_VOTE_SECRET', 'test-dedicated-battle-vote-secret-at-least-32-chars');
}

describe('/api/health?deep=true (admin-gated deep probe)', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test-project.supabase.co');
    vi.stubEnv('ADMIN_USER_IDS', '');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('KV_REST_API_TOKEN', '');
    vi.stubEnv('GOOGLE_CLIENT_ID', '');
    vi.stubEnv('GOOGLE_CLIENT_SECRET', '');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', '');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
    vi.stubEnv('BATTLE_VOTE_SECRET', '');
    vi.stubEnv('BATTLE_VOTE_SECRET_PREVIOUS', '');
    const authFetch = stubSupabaseAuth('valid');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/auth/v1/health')) {
          return new Response('ok', { status: 200 });
        }
        return authFetch(input, init);
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('keeps the plain liveness probe unauthenticated', async () => {
    const res = await healthGet(new NextRequest('http://localhost/api/health'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.status).toBe('healthy');
    expect(data.deep).toBeUndefined();
    expect(data.commitSha === null || typeof data.commitSha === 'string').toBe(true);
  });

  it('exposes validated lowercase commitSha from VERCEL_GIT_COMMIT_SHA and rejects non-hex values', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '515969E4AE98DFE36ACD13E8A3F585FF5A348768');
    const okRes = await healthGet(new NextRequest('http://localhost/api/health'));
    expect((await okRes.json()).commitSha).toBe('515969e4ae98dfe36acd13e8a3f585ff5a348768');

    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'secret-leak-not-a-sha!');
    const badRes = await healthGet(new NextRequest('http://localhost/api/health'));
    const badData = await badRes.json();
    expect(badData.commitSha).toBeNull();
    expect(JSON.stringify(badData)).not.toContain('secret-leak');
  });

  it('rejects unauthenticated deep requests with 401', async () => {
    const res = await healthGet(deepRequest());
    expect(res.status).toBe(401);
  });

  it('rejects non-admin users with 403', async () => {
    const res = await healthGet(deepRequest(TEST_ACCESS_TOKEN));
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error).toBe('forbidden');
  });

  it.each([[200, 'ok'], [403, 'denied'], [503, 'error']] as const)(
    'checks the approved database with a zero-row HEAD (%s) only for admins', async (status, state) => {
      const ref = 'a'.repeat(20);
      const origin = `https://${ref}.supabase.co`;
      vi.stubEnv('CELASAY_APPROVED_PROJECT_REF', ref);
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', origin);
      vi.stubEnv('SUPABASE_URL', origin);
      const key = `sb_secret_${crypto.randomUUID()}`;
      vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', key);
      const probe = vi.fn<(url: RequestInfo | URL, init?: RequestInit) => Response>(() =>
        new Response(null, { status, headers: { 'content-range': '*/*' } }));
      const fallback = fetch;
      vi.stubGlobal('fetch', async (url: RequestInfo | URL, init?: RequestInit) =>
        String(url).includes('/rest/v1/agent_sessions') ? probe(url, init) : fallback(url, init));
      expect((await healthGet(deepRequest(TEST_ACCESS_TOKEN))).status).toBe(403);
      expect(probe).not.toHaveBeenCalled();
      vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
      const data = await (await healthGet(deepRequest(TEST_ACCESS_TOKEN))).json();
      expect(data.tenant.workspaceRead).toBe(state);
      expect(probe).toHaveBeenCalledExactlyOnceWith(`${origin}/rest/v1/agent_sessions?select=id,user_id&limit=0`,
        expect.objectContaining({ method: 'HEAD', redirect: 'error', cache: 'no-store',
          headers: { apikey: key, 'Content-Type': 'application/json' } }));
      expect(JSON.stringify(data)).not.toContain(key);
      expect(JSON.stringify(data)).not.toContain(origin);
    });

  it('probes through SUPABASE_URL when the approved pin is the default project and NEXT_PUBLIC_SUPABASE_URL is unset', async () => {
    // الربط المخالف: projectStatus() يعتمد الافتراضي عند غياب NEXT_PUBLIC،
    // وresolveServiceEnv يقبل SUPABASE_URL — فالمسبار وحده كان يشترط
    // NEXT_PUBLIC تحديدًا فيعود «unconfigured» رغم اكتمال بيئة الخدمة.
    vi.stubEnv('CELASAY_APPROVED_PROJECT_REF', DEFAULT_SUPABASE_PROJECT_REF);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_URL', DEFAULT_SUPABASE_URL);
    const key = `sb_secret_${crypto.randomUUID()}`;
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', key);
    const probe = vi.fn<(url: RequestInfo | URL, init?: RequestInit) => Response>(() =>
      new Response(null, { status: 200, headers: { 'content-range': '*/*' } }));
    const fallback = fetch;
    vi.stubGlobal('fetch', async (url: RequestInfo | URL, init?: RequestInit) =>
      String(url).includes('/rest/v1/agent_sessions') ? probe(url, init) : fallback(url, init));
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    const data = await (await healthGet(deepRequest(TEST_ACCESS_TOKEN))).json();
    expect(data.tenant.project).toBe('approved');
    expect(data.tenant.workspaceRead).toBe('ok');
    expect(probe).toHaveBeenCalledExactlyOnceWith(
      `${DEFAULT_SUPABASE_URL}/rest/v1/agent_sessions?select=id,user_id&limit=0`,
      expect.objectContaining({ method: 'HEAD', headers: { apikey: key, 'Content-Type': 'application/json' } }),
    );
    expect(JSON.stringify(data)).not.toContain(key);
  });

  it('stays unconfigured when neither explicit service URL is set, even for the default pin', async () => {
    // الإصلاح لا يخترع عنوانًا افتراضيًا للبوابة: بلا NEXT_PUBLIC وبلا
    // SUPABASE_URL لا بيئةَ خدمة صريحة، والحالة الصادقة هي unconfigured.
    vi.stubEnv('CELASAY_APPROVED_PROJECT_REF', DEFAULT_SUPABASE_PROJECT_REF);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_URL', '');
    const probe = vi.fn<(url: RequestInfo | URL, init?: RequestInit) => Response>(() =>
      new Response(null, { status: 200, headers: { 'content-range': '*/*' } }));
    const fallback = fetch;
    vi.stubGlobal('fetch', async (url: RequestInfo | URL, init?: RequestInit) =>
      String(url).includes('/rest/v1/agent_sessions') ? probe(url, init) : fallback(url, init));
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    const data = await (await healthGet(deepRequest(TEST_ACCESS_TOKEN))).json();
    expect(data.tenant.project).toBe('approved');
    expect(data.tenant.workspaceRead).toBe('unconfigured');
    expect(probe).not.toHaveBeenCalled();
  });

  it('answers the admin with connectivity states only — no secrets', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    stubConfiguredDriveEnv();
    const res = await healthGet(deepRequest(TEST_ACCESS_TOKEN));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.deep).toBe(true);
    expect(data.tenant.workspaceRead).toBe('not-approved');
    expect(data.checks.supabase).toBe('ok');
    expect(data.checks.redis).toBe('disabled');
    expect(typeof data.latencyMs).toBe('number');
    expect(data.checks.config).toEqual({
      googleClientId: true,
      googleClientSecret: true,
      supabaseServiceKey: true,
      tokenEncryption: true,
      tokenEncryptionPreviousKey: false,
      driveConfigured: true,
      drivePinnedFolder: false,
      notionClientId: true,
      notionClientSecret: true,
      githubConfigured: false,
      linearConfigured: false,
      dropboxConfigured: false,
      battleReceiptSigning: true,
      battleReceiptPreviousKey: false,
    });
    const raw = JSON.stringify(data);
    expect(raw).not.toContain('sb_publishable_test');
    expect(raw).not.toContain('test-project.supabase.co');
    expect(raw).not.toContain('test-google-secret');
    expect(raw).not.toContain('test-notion-secret');
    expect(raw).not.toContain(TEST_TOKEN_KEY);
    expect(raw).not.toContain('test-dedicated-battle-vote-secret-at-least-32-chars');
    expect(raw).not.toContain('ADMIN_USER_IDS');
  });

  it('does not silently enable battleReceiptSigning from TOKEN_ENCRYPTION_KEY when BATTLE_VOTE_SECRET is unset', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    stubConfiguredDriveEnv();
    vi.stubEnv('BATTLE_VOTE_SECRET', '');
    vi.stubEnv('BATTLE_VOTE_SECRET_PREVIOUS', 'previous-battle-secret-with-at-least-32-characters');
    const res = await healthGet(deepRequest(TEST_ACCESS_TOKEN));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.checks.config.tokenEncryption).toBe(true);
    expect(data.checks.config.battleReceiptSigning).toBe(false);
    expect(data.checks.config.battleReceiptPreviousKey).toBe(false);
  });

  it('reports a verification-only Battle predecessor by presence, never value', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    stubConfiguredDriveEnv();
    const previous = 'previous-battle-secret-with-at-least-32-characters';
    vi.stubEnv('BATTLE_VOTE_SECRET_PREVIOUS', previous);
    const res = await healthGet(deepRequest(TEST_ACCESS_TOKEN));
    expect(res.status).toBe(200);
    const raw = await res.text();
    expect(JSON.parse(raw).checks.config.battleReceiptPreviousKey).toBe(true);
    expect(raw).not.toContain(previous);
  });

  it('reports a decryption-only TOKEN_ENCRYPTION_KEY_PREVIOUS by presence, never value', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    stubConfiguredDriveEnv();
    const previous = '9f8e7d6c5b4a392817263544536271809f8e7d6c5b4a39281726354453627180';
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', previous);
    const res = await healthGet(deepRequest(TEST_ACCESS_TOKEN));
    expect(res.status).toBe(200);
    const raw = await res.text();
    expect(JSON.parse(raw).checks.config.tokenEncryptionPreviousKey).toBe(true);
    expect(raw).not.toContain(previous);
  });

  it('pinpoints the exact missing variable (booleans only)', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    stubConfiguredDriveEnv();
    vi.stubEnv('GOOGLE_CLIENT_SECRET', ''); // ← the only failure
    const res = await healthGet(deepRequest(TEST_ACCESS_TOKEN));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.checks.config).toEqual({
      googleClientId: true,
      googleClientSecret: false,
      supabaseServiceKey: true,
      tokenEncryption: true,
      tokenEncryptionPreviousKey: false,
      driveConfigured: false,
      drivePinnedFolder: false,
      notionClientId: true,
      notionClientSecret: true,
      githubConfigured: false,
      linearConfigured: false,
      dropboxConfigured: false,
      battleReceiptSigning: true,
      battleReceiptPreviousKey: false,
    });
    const raw = JSON.stringify(data);
    expect(raw).not.toContain('test-google-secret');
    expect(raw).not.toContain(TEST_TOKEN_KEY);
  });

  it('flags a too-short TOKEN_ENCRYPTION_KEY as unconfigured', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    stubConfiguredDriveEnv();
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', 'short'); // < 16 chars
    const res = await healthGet(deepRequest(TEST_ACCESS_TOKEN));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.checks.config.tokenEncryption).toBe(false);
    expect(data.checks.config.driveConfigured).toBe(false);
    const raw = JSON.stringify(data);
    expect(raw).not.toContain('short');
  });

  it('reports supabase error state without leaking details', async () => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    stubConfiguredDriveEnv();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/auth/v1/health')) {
          return new Response('down', { status: 503 });
        }
        return stubSupabaseAuth('valid')(input, init);
      })
    );
    const res = await healthGet(deepRequest(TEST_ACCESS_TOKEN));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.checks.supabase).toBe('error');
  });
});
