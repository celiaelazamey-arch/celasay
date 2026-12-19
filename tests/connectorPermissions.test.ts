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
import { createPendingDriveStep } from '@/lib/agentToolCheckpoint';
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
  it('delegates task ownership and status checks atomically to the database', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json(false)).mockResolvedValueOnce(Response.json(true));
    vi.stubGlobal('fetch', fetcher);
    expect((await POST(request({ provider: 'google_drive', decision: 'task_only' }))).status).toBe(400);
    const taskId = '11111111-1111-4111-8111-111111111111';
    expect((await POST(request({ provider: 'google_drive', decision: 'task_only', taskId }))).status).toBe(404);
    expect((await POST(request({ provider: 'google_drive', decision: 'task_only', taskId }))).status).toBe(200);
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ p_user_id: 'user-1', p_task_id: taskId, p_provider: 'google_drive' });
  });
  it('writes global policy for the authenticated user and reports failures', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 204 })).mockResolvedValueOnce(new Response(null, { status: 500 }));
    vi.stubGlobal('fetch', fetcher);
    expect((await POST(request({ provider: 'google_drive', decision: 'always_allow', user_id: 'other' }))).status).toBe(200);
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ user_id: 'user-1', provider: 'google_drive', task_id: null, permission_level: 'always_allow' });
    expect((await POST(request({ provider: 'google_drive', decision: 'always_allow' }))).status).toBe(502);
  });
  it('revokes all Drive grants for the authenticated user and reports write failures', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 204 })).mockResolvedValueOnce(new Response(null, { status: 500 }));
    vi.stubGlobal('fetch', fetcher);
    const body = { provider: 'google_drive', decision: 'revoke', user_id: 'other' };
    expect((await POST(request(body))).status).toBe(200);
    const [url, init] = fetcher.mock.calls[0];
    expect(new URL(url).searchParams.get('user_id')).toBe('eq.user-1');
    expect(new URL(url).searchParams.get('provider')).toBe('eq.google_drive');
    expect(init.method).toBe('DELETE');
    expect((await POST(request(body))).status).toBe(502);
  });
  it('records a checkpoint rejection for the authenticated owner and prevents replay', async () => {
    const owner = '11111111-1111-4111-8111-111111111111';
    const other = '22222222-2222-4222-8222-222222222222';
    const taskId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    vi.stubEnv('AGENT_CHECKPOINT_KEY', '783b84f54eac3a908b1d9efc2a469d1e424bf2c3adf551b08d02f75cbed961af');
    vi.mocked(requireUser).mockResolvedValue({ ok: true, user: { id: owner } });
    const checkpoint = createPendingDriveStep(owner, taskId);
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json('rejected')).mockResolvedValueOnce(Response.json('conflict'));
    vi.stubGlobal('fetch', fetcher);
    const body = { provider: 'google_drive', decision: 'reject', taskId, checkpoint, user_id: other };
    expect((await POST(request(body))).status).toBe(200);
    const [url, init] = fetcher.mock.calls[0];
    expect(String(url)).toContain('/rpc/decide_pending_drive_step');
    expect(JSON.parse(init.body)).toMatchObject({ p_user_id: owner, p_task_id: taskId, p_decision: 'reject' });
    expect((await POST(request(body))).status).toBe(409);
    vi.mocked(requireUser).mockResolvedValue({ ok: true, user: { id: other } });
    expect((await POST(request(body))).status).toBe(400);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('never calls the database for an invalid or absent rejection checkpoint', async () => {
    vi.stubEnv('AGENT_CHECKPOINT_KEY', '783b84f54eac3a908b1d9efc2a469d1e424bf2c3adf551b08d02f75cbed961af');
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    const taskId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    expect((await POST(request({ provider: 'google_drive', decision: 'reject', taskId }))).status).toBe(400);
    expect((await POST(request({ provider: 'google_drive', decision: 'reject', taskId, checkpoint: 'invalid' }))).status).toBe(400);
    vi.stubEnv('AGENT_CHECKPOINT_KEY', '');
    expect((await POST(request({ provider: 'google_drive', decision: 'reject', taskId, checkpoint: 'invalid' }))).status).toBe(503);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('derives displayed scopes from actual OAuth scope strings', () => {
    expect(googleConsentScopes('drive').map(x => x.scope)).toEqual(GOOGLE_DRIVE_OAUTH_SCOPES.split(' '));
    expect(googleConsentScopes('workspace').map(x => x.scope)).toEqual(GOOGLE_WORKSPACE_OAUTH_SCOPES.split(' '));
  });
});
