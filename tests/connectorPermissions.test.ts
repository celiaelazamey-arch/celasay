import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

vi.mock('@/lib/requireAuth', () => ({ requireUser: vi.fn() }));
vi.mock('@/lib/rateLimit', () => ({ enforceRateLimit: vi.fn() }));
vi.mock('@/lib/csrfGuard', () => ({ checkCookieSameOrigin: vi.fn() }));
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import { checkCookieSameOrigin } from '@/lib/csrfGuard';
import { POST } from '@/app/api/integrations/permissions/route';
import { googleConsentScopes } from '@/lib/integrationConsent';
import { GOOGLE_DRIVE_OAUTH_SCOPES, GOOGLE_WORKSPACE_OAUTH_SCOPES } from '@/lib/googleOAuthScopes';

function request(body: unknown) {
  return new NextRequest('https://example.com/api/integrations/permissions', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
}
beforeEach(() => {
  vi.mocked(requireUser).mockResolvedValue({ ok: true, user: { id: 'user-1' } });
  vi.mocked(enforceRateLimit).mockResolvedValue({ ok: true, retryAfterSec: 0, remaining: 29 });
  vi.mocked(checkCookieSameOrigin).mockReturnValue({ ok: true });
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-key');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe('connector execution permissions', () => {
  it('rejects unauthenticated and CSRF requests', async () => {
    vi.mocked(requireUser).mockResolvedValueOnce({ ok: false, response: NextResponse.json({}, { status: 401 }) });
    expect((await POST(request({}))).status).toBe(401);
    vi.mocked(checkCookieSameOrigin).mockReturnValueOnce({ ok: false, reason: 'origin-mismatch' });
    expect((await POST(request({}))).status).toBe(403);
  });
  it('validates decisions and does not persist skip', async () => {
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    expect((await POST(request({ provider: 'other', decision: 'always_allow' }))).status).toBe(400);
    expect((await POST(request({ provider: 'google_drive', decision: 'bogus' }))).status).toBe(400);
    expect((await POST(request({ provider: 'google_drive', decision: 'skip' }))).status).toBe(200);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('fails closed when task ownership cannot be checked', async () => {
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    expect((await POST(request({ provider: 'google_drive', decision: 'task_only' }))).status).toBe(400);
    const response = await POST(request({ provider: 'google_drive', decision: 'task_only', taskId: 'task-123' }));
    expect(response.status).toBe(503);
    expect((await response.json()).error).toBe('task-ownership-unavailable');
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('writes global policy for the authenticated user and reports failures', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 204 })).mockResolvedValueOnce(new Response(null, { status: 500 }));
    vi.stubGlobal('fetch', fetcher);
    expect((await POST(request({ provider: 'google_drive', decision: 'always_allow', user_id: 'other' }))).status).toBe(200);
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ user_id: 'user-1', provider: 'google_drive', task_id: null, permission_level: 'always_allow' });
    expect((await POST(request({ provider: 'google_drive', decision: 'always_allow' }))).status).toBe(502);
  });
  it('derives displayed scopes from actual OAuth scope strings', () => {
    expect(googleConsentScopes('drive').map(x => x.scope)).toEqual(GOOGLE_DRIVE_OAUTH_SCOPES.split(' '));
    expect(googleConsentScopes('workspace').map(x => x.scope)).toEqual(GOOGLE_WORKSPACE_OAUTH_SCOPES.split(' '));
  });
});
