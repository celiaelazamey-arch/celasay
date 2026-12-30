import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as dropboxCallback } from '@/app/api/connectors/dropbox/callback/route';
import { GET as githubCallback } from '@/app/api/connectors/github/callback/route';
import { GET as googleDriveCallback } from '@/app/api/connectors/google-drive/callback/route';
import { GET as linearCallback } from '@/app/api/connectors/linear/callback/route';
import { GET as notionCallback } from '@/app/api/connectors/notion/callback/route';
import { resetRateLimits } from '@/lib/rateLimit';
import { stubSupabaseAuth, TEST_ACCESS_TOKEN } from './helpers/authStub';

/**
 * The provider-error branch of every connector callback used to reflect the
 * provider's raw `error` text into `?connector_error=` (sliced to 120 chars).
 * It now redirects with a CLOSED code only — denial →
 * `invalid_oauth_state`, anything else → the provider's `connect_failed`
 * code — and the raw text must appear nowhere in the redirect target.
 * The branch sits after the configured check, so every provider is stubbed
 * fully configured here (`configured` needs id+secret+service key+token key).
 */
const CASES = [
  ['dropbox', dropboxCallback, 'dropbox_connect_failed'],
  ['github', githubCallback, 'github_connect_failed'],
  ['google-drive', googleDriveCallback, 'google_drive_connect_failed'],
  ['linear', linearCallback, 'linear_connect_failed'],
  ['notion', notionCallback, 'notion_connect_failed'],
] as const;

let ipCounter = 0;
function callbackRequest(slug: string, query: string): NextRequest {
  ipCounter += 1;
  return new NextRequest(`http://localhost/api/connectors/${slug}/callback?${query}`, {
    headers: {
      'x-forwarded-for': `10.7.0.${ipCounter}`,
      Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
    },
  });
}

describe('connector callback provider-error closure', () => {
  beforeEach(() => {
    resetRateLimits();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test-project.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', 'a'.repeat(64));
    for (const name of [
      'DROPBOX_CLIENT_ID', 'DROPBOX_CLIENT_SECRET',
      'GITHUB_CLIENT_ID', 'GITHUB_OAUTH_CLIENT_ID', 'GITHUB_CLIENT_SECRET',
      'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET',
      'LINEAR_CLIENT_ID', 'LINEAR_CLIENT_SECRET',
      'NOTION_CLIENT_ID', 'NOTION_CLIENT_SECRET',
    ]) {
      vi.stubEnv(name, `test-${name.toLowerCase()}`);
    }
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each(CASES)('%s maps a provider denial to the closed invalid_oauth_state code', async (slug, callbackGet) => {
    stubSupabaseAuth('valid');
    const marker = 'RAWPROVIDERDETAIL';
    const res = await callbackGet(
      callbackRequest(slug, `error=access_denied&error_description=${marker}`)
    );
    expect(res.status).toBe(307);
    expect(res.headers.get('cache-control')).toContain('no-store');
    const location = res.headers.get('location') || '';
    expect(location).toContain('/?connector_error=invalid_oauth_state');
    expect(location).not.toContain(marker);
    expect(location).not.toContain('access_denied');
  });

  it.each(CASES)('%s maps other provider errors to its closed connect_failed code', async (slug, callbackGet, failedCode) => {
    stubSupabaseAuth('valid');
    const marker = 'RAWPROVIDERDETAIL';
    const res = await callbackGet(
      callbackRequest(slug, `error=server_error&error_description=${marker}`)
    );
    expect(res.status).toBe(307);
    const location = res.headers.get('location') || '';
    expect(location).toContain(`/?connector_error=${failedCode}`);
    expect(location).not.toContain(marker);
    expect(location).not.toContain('server_error');
  });
});
