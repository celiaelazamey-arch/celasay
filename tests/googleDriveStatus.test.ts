import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as driveStatusGet } from '@/app/api/connectors/google-drive/status/route';
import { GOOGLE_DRIVE_SCOPE } from '@/lib/googleDriveConnector';
import { TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

/**
 * F8 — unified connector contract for Google Drive.
 *
 * Cases covered (success / failure / deny-default / edge):
 *  1. unauthenticated → 401 (deny default, before any DB read)
 *  2. not configured     → ok:true, configured:false, connected:false
 *  3. configured + no row → ok:true, configured:true, connected:false
 *  4. connected           → connected:true with identity only
 *  5. upstream failure    → 503 status-unavailable (fail closed, honest)
 *  6. the response NEVER carries a token / refresh slot / encryption blob
 *  7. the contract keys match every other connector status route
 */

const TEST_KEY_HEX = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const authedReq = (path = 'http://localhost/api/connectors/google-drive/status') =>
  new NextRequest(path, { headers: { Authorization: `Bearer ${TEST_ACCESS_TOKEN}` } });

const unauthedReq = (path = 'http://localhost/api/connectors/google-drive/status') =>
  new NextRequest(path);

function stubConfigured(on: boolean) {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://yqzhgogmtscoqejuxplv.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', on ? 'sb_secret_test' : '');
  vi.stubEnv('GOOGLE_CLIENT_ID', on ? 'google-client-id.apps.googleusercontent.com' : '');
  vi.stubEnv('GOOGLE_CLIENT_SECRET', on ? 'google-client-secret' : '');
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', on ? TEST_KEY_HEX : '');
}

/** Stub the Supabase user lookup so requireUser resolves to TEST_USER. */
function stubUserOk() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: TEST_USER.id, email: TEST_USER.email }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`unexpected fetch: ${url}`);
    })
  );
}

/** Stub user lookup + an empty connector store (configured, never connected). */
function stubUserOkEmptyStore() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: TEST_USER.id, email: TEST_USER.email }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('user_connectors')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`unexpected fetch: ${url}`);
    })
  );
}

describe('Google Drive status endpoint (unified contract)', () => {
  beforeEach(() => {
    stubConfigured(true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('fails closed with 401 when unauthenticated (no DB read attempted)', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const res = await driveStatusGet(unauthedReq());
    expect(res.status).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('reports configured:false honestly when Google/encryption env is missing', async () => {
    stubConfigured(false);
    stubUserOk();
    const res = await driveStatusGet(authedReq());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      ok: true,
      configured: false,
      connected: false,
      scope: GOOGLE_DRIVE_SCOPE,
      accountEmail: null,
      updatedAt: null,
    });
  });

  it('reports connected:false when configured but the user never connected', async () => {
    stubUserOkEmptyStore();
    const res = await driveStatusGet(authedReq());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.configured).toBe(true);
    expect(body.connected).toBe(false);
  });

  it('returns identity only when a connector row exists — never a token', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: TEST_USER.id, email: TEST_USER.email }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('user_connectors')) {
          return new Response(
            JSON.stringify([
              {
                user_id: TEST_USER.id,
                provider: 'google_drive',
                account_email: 'owner@example.com',
                scope: GOOGLE_DRIVE_SCOPE,
                updated_at: '2026-12-05T20:00:00.000Z',
                access_token: 'v1:should:never:leak',
                refresh_token: 'v1:should:never:leak',
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        throw new Error(`unexpected fetch: ${url}`);
      })
    );

    const res = await driveStatusGet(authedReq());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.connected).toBe(true);
    expect(body.accountEmail).toBe('owner@example.com');
    expect(body.updatedAt).toBe('2026-12-05T20:00:00.000Z');

    const raw = JSON.stringify(body);
    expect(raw).not.toContain('v1:should');
    expect(raw).not.toContain('access_token');
    expect(raw).not.toContain('refresh_token');
  });

  it('fails closed with 503 when the connector store is unreachable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: TEST_USER.id, email: TEST_USER.email }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        throw new Error('store down');
      })
    );

    const res = await driveStatusGet(authedReq());
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toEqual({ ok: false, error: 'status-unavailable' });
  });

  it('emits the same contract keys as the other connector status routes', async () => {
    stubUserOkEmptyStore();
    const res = await driveStatusGet(authedReq());
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(
      ['accountEmail', 'configured', 'connected', 'ok', 'scope', 'updatedAt'].sort()
    );
    expect(res.headers.get('Cache-Control')).toContain('no-store');
  });
});
