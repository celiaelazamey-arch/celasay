import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import {
  measureSignupOpen,
  resetSignupProbe,
  signupClosedNotice,
} from '../src/lib/signupState';
import { fetchSignupState } from '../tools/checkAuthConfig.mjs';
import { GET as healthGet } from '@/app/api/health/route';
import { resetSubsystemStateCache } from '@/lib/subsystemStatus';
import { resetCacheMetrics } from '@/lib/agentMetrics';
import { resetConnectorMetrics } from '@/lib/connectorMetrics';

/**
 * [2] Self-signup is measured, not assumed: the public `/auth/v1/settings`
 * endpoint (no management token) decides `signupOpen`, health exposes it with
 * a warning while signups are closed, and `tools/checkAuthConfig.mjs` gives
 * the owner a three-way exit code — open / closed-or-broken / untested-live.
 */

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

beforeEach(() => {
  resetSignupProbe();
  resetSubsystemStateCache();
  resetCacheMetrics();
  resetConnectorMetrics();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://probe.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_probe_fixture');
  vi.stubEnv('ADMIN_USER_IDS', '');
  vi.stubEnv('CRON_SECRET', '');
  vi.stubEnv('SENTINEL_SECRET', '');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
  vi.stubEnv('KV_REST_API_URL', '');
  vi.stubEnv('KV_REST_API_TOKEN', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetSignupProbe();
  resetSubsystemStateCache();
});

describe('measureSignupOpen — public settings probe with a TTL cache', () => {
  it('reads disable_signup and inverts it (open ⇄ closed)', async () => {
    const fetchMock = vi.fn(async () => json({ disable_signup: false, external: { google: true } }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(measureSignupOpen()).resolves.toBe(true);

    resetSignupProbe();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ disable_signup: true, external: { google: true } }))
    );
    await expect(measureSignupOpen()).resolves.toBe(false);
  });

  it('stays null — never guesses — on HTTP errors, junk payloads and network failures', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ message: 'boom' }, 500)));
    await expect(measureSignupOpen()).resolves.toBeNull();

    resetSignupProbe();
    vi.stubGlobal('fetch', vi.fn(async () => json({ something: 'else' })));
    await expect(measureSignupOpen()).resolves.toBeNull();

    resetSignupProbe();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network down');
      })
    );
    await expect(measureSignupOpen()).resolves.toBeNull();
  });

  it('does not probe at all without a url (no default, no guess)', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(measureSignupOpen()).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('serves the TTL cache instead of re-probing on every health hit', async () => {
    const fetchMock = vi.fn(async () => json({ disable_signup: true }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(measureSignupOpen()).resolves.toBe(false);
    await expect(measureSignupOpen()).resolves.toBe(false);
    await expect(measureSignupOpen()).resolves.toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('tools/checkAuthConfig.mjs — three-way owner check', () => {
  it('exit-state open when disable_signup=false', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ disable_signup: false })));
    await expect(fetchSignupState()).resolves.toMatchObject({ state: 'open' });
  });

  it('exit-state closed when disable_signup=true', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ disable_signup: true })));
    await expect(fetchSignupState()).resolves.toMatchObject({ state: 'closed' });
  });

  it('exit-state untested-live without an environment', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchSignupState()).resolves.toMatchObject({ state: 'untested-live' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('exit-state unreachable on HTTP errors and junk payloads', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({}, 503)));
    await expect(fetchSignupState()).resolves.toMatchObject({ state: 'unreachable' });

    vi.stubGlobal('fetch', vi.fn(async () => json({ nope: true })));
    await expect(fetchSignupState()).resolves.toMatchObject({ state: 'unreachable' });
  });
});

describe('GET /api/health — signupOpen is exposed with a warning while closed', () => {
  const healthRequest = () =>
    new NextRequest('http://localhost/api/health', { headers: { 'x-forwarded-for': '10.9.0.9' } });

  function stubAllFetch(disableSignup: boolean) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/auth/v1/settings')) {
          return json({ disable_signup: disableSignup, external: { google: true } });
        }
        if (url.includes('/rest/v1/')) return json([], 200, { 'Content-Range': '0-0/0' });
        throw new Error(`unexpected-fetch: ${url}`);
      })
    );
  }

  it('reports signupOpen:false and a warning while signups are closed', async () => {
    stubAllFetch(true);
    const res = await healthGet(healthRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.checks.signupOpen).toBe(false);
    expect(body.warnings).toContain(signupClosedNotice());
  });

  it('reports signupOpen:true with no signup warning once signups are open', async () => {
    stubAllFetch(false);
    const res = await healthGet(healthRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.checks.signupOpen).toBe(true);
    expect(body.warnings).toEqual([]);
  });

  it('reports signupOpen:null — not a warning — when nothing can be measured', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    const res = await healthGet(healthRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.checks.signupOpen).toBeNull();
    expect(body.warnings).toEqual([]);
  });
});
