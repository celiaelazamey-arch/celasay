import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as drivePost } from '@/app/api/connectors/google-drive/route';
import { POST as notionDisconnect } from '@/app/api/connectors/notion/disconnect/route';
import { POST as githubDisconnect } from '@/app/api/connectors/github/disconnect/route';
import { POST as githubOperations } from '@/app/api/connectors/github/operations/route';
import { POST as linearDisconnect } from '@/app/api/connectors/linear/disconnect/route';
import { POST as dropboxDisconnect } from '@/app/api/connectors/dropbox/disconnect/route';
import { resetRateLimits } from '@/lib/rateLimit';
import { stubSupabaseAuth, TEST_ACCESS_TOKEN } from './helpers/authStub';

const routes = [
  ['google-drive', drivePost, { action: 'disconnect' }],
  ['notion', notionDisconnect, {}],
  ['github', githubDisconnect, {}],
  ['github/operations', githubOperations, { action: 'create_issue' }],
  ['linear', linearDisconnect, {}],
  ['dropbox', dropboxDisconnect, {}],
] as const;

function request(path: string, body: unknown, cookieSession: boolean): NextRequest {
  return new NextRequest(`http://localhost/api/connectors/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
      ...(cookieSession
        ? { Cookie: `sb-example-auth-token=${TEST_ACCESS_TOKEN}`, Origin: 'https://evil.example' }
        : {}),
    },
    body: JSON.stringify(body),
  });
}

describe('connector mutation CSRF boundary', () => {
  beforeEach(() => {
    resetRateLimits();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test-project.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
    vi.stubEnv('GOOGLE_CLIENT_ID', '');
    vi.stubEnv('NOTION_CLIENT_ID', '');
    vi.stubEnv('GITHUB_OAUTH_CLIENT_ID', '');
    vi.stubEnv('LINEAR_CLIENT_ID', '');
    vi.stubEnv('DROPBOX_CLIENT_ID', '');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each(routes)('%s rejects a foreign origin when browser auth cookies are present', async (path, route, body) => {
    stubSupabaseAuth('valid');
    const response = await route(request(path, body, true));
    expect(response.status).toBe(403);
    expect((await response.json()).error).toBe('csrf-origin-mismatch');
  });

  it.each(routes)('%s does not impose browser CSRF headers on bearer-only clients', async (path, route, body) => {
    stubSupabaseAuth('valid');
    const response = await route(request(path, body, false));
    expect(response.status).not.toBe(403);
  });
});
