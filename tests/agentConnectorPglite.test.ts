import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
vi.mock('@/lib/requireAuth', () => ({ requireUser: vi.fn(async () => ({ ok: true, user: { id: '11111111-1111-4111-8111-111111111111' } })) }));
vi.mock('@/lib/rateLimit', () => ({ enforceRateLimit: vi.fn(async () => ({ ok: true })) }));
vi.mock('@/lib/csrfGuard', () => ({ checkCookieSameOrigin: vi.fn(() => ({ ok: true })) }));
import { POST as savePermission } from '@/app/api/integrations/permissions/route';
vi.mock('@/lib/googleDriveConnector', () => ({ getDriveConnectorRecord: vi.fn(), resolveValidDriveAccessToken: vi.fn(), listDriveWorkspaceFiles: vi.fn() }));
import { getDriveConnectorRecord, resolveValidDriveAccessToken, listDriveWorkspaceFiles } from '@/lib/googleDriveConnector';
import { executeListDriveWorkspaceFilesForAgent } from '@/lib/agentConnectorExecutor';
import { createPendingDriveStep, openPendingDriveStep } from '@/lib/agentToolCheckpoint';

const user = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const task = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const task2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const record = { user_id: user, provider: 'google_drive', account_email: 'a@example.com', scope: '', encrypted_refresh_token: 'encrypted', encrypted_access_token: null, access_token_expires_at: null, drive_folder_id: 'folder', updated_at: '' };
let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec('create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users (id uuid primary key);');
  for (const f of readdirSync('supabase/migrations').filter(f => f.endsWith('.sql')).sort()) await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  await db.query('insert into auth.users(id) values ($1),($2)', [user, other]);
  await db.query('insert into public.tasks(id,user_id) values ($1,$3),($2,$3)', [task, task2, user]);
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key'); vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.example');
  vi.stubEnv('AGENT_CHECKPOINT_KEY', '783b84f54eac3a908b1d9efc2a469d1e424bf2c3adf551b08d02f75cbed961af');
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname === '/rest/v1/connector_tool_permissions' && init?.method === 'DELETE') {
      const owner = url.searchParams.get('user_id');
      const provider = url.searchParams.get('provider');
      if (!owner?.startsWith('eq.') || !provider?.startsWith('eq.')) throw new Error('missing scoped filters');
      await db.query('delete from public.connector_tool_permissions where user_id=$1 and provider=$2', [owner.slice(3), provider.slice(3)]);
      return new Response(null, { status: 204 });
    }
    if (url.pathname.endsWith('/rest/v1/rpc/decide_pending_drive_step')) {
      const p = JSON.parse(String(init?.body));
      const r = await db.query<{ result: string }>('select public.decide_pending_drive_step($1,$2,$3,$4,$5) result', [p.p_user_id, p.p_task_id, p.p_step_id, p.p_expires_ms, p.p_decision]);
      return Response.json(r.rows[0].result);
    }
    if (!url.pathname.endsWith('/rest/v1/rpc/can_run_google_drive_agent_tool')) throw new Error('unexpected fetch');
    const p = JSON.parse(String(init?.body));
    const r = await db.query<{ allowed: boolean }>('select public.can_run_google_drive_agent_tool($1,$2) allowed', [p.p_user_id, p.p_task_id]);
    return Response.json(r.rows[0].allowed);
  }));
  vi.mocked(getDriveConnectorRecord).mockResolvedValue(record);
  vi.mocked(resolveValidDriveAccessToken).mockResolvedValue({ accessToken: 'test-value', record });
  vi.mocked(listDriveWorkspaceFiles).mockResolvedValue([{ id: 'f1', name: 'file', mimeType: 'text/plain' }]);
}, 120_000);
afterAll(async () => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); await db.close(); });
it('enforces task-only, global, owner and active status before accessing Google', async () => {
  expect((await executeListDriveWorkspaceFilesForAgent(user, task)).ok).toBe(false);
  expect(resolveValidDriveAccessToken).not.toHaveBeenCalled();
  await db.query("select public.approve_connector_for_task($1,$2,'google_drive')", [user, task]);
  expect((await executeListDriveWorkspaceFilesForAgent(user, task)).ok).toBe(true);
  expect((await executeListDriveWorkspaceFilesForAgent(user, task2)).ok).toBe(false);
  expect((await executeListDriveWorkspaceFilesForAgent(other, task)).ok).toBe(false);
  expect(resolveValidDriveAccessToken).toHaveBeenCalledTimes(1);
  await db.query("insert into public.connector_tool_permissions(user_id,provider,permission_level) values ($1,'google_drive','always_allow')", [user]);
  expect((await executeListDriveWorkspaceFilesForAgent(user, task2)).ok).toBe(true);
  await db.query("update public.tasks set status='completed' where id=$1", [task]);
  expect((await executeListDriveWorkspaceFilesForAgent(user, task)).ok).toBe(false);
  expect(resolveValidDriveAccessToken).toHaveBeenCalledTimes(2);
  expect(listDriveWorkspaceFiles).toHaveBeenCalledTimes(2);
});

it('revokes global and task grants, leaving another user untouched and rejecting the next tool call', async () => {
  await db.query("insert into public.tasks(id,user_id) values ($1,$2)", ['cccccccc-cccc-4ccc-8ccc-cccccccccccc', other]);
  await db.query("insert into public.connector_tool_permissions(user_id,provider,permission_level) values ($1,'google_drive','always_allow')", [other]);
  await db.query("select public.approve_connector_for_task($1,$2,'google_drive')", [user, task2]);
  const response = await savePermission(new NextRequest('https://example.test/api/integrations/permissions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'google_drive', decision: 'revoke' }),
  }));
  expect(response.status).toBe(200);
  expect((await db.query('select user_id from public.connector_tool_permissions')).rows).toEqual([{ user_id: other }]);
  vi.mocked(resolveValidDriveAccessToken).mockClear();
  expect(await executeListDriveWorkspaceFilesForAgent(user, task2)).toMatchObject({ ok: false, code: 'PERMISSION_REQUIRED' });
  expect(resolveValidDriveAccessToken).not.toHaveBeenCalled();
});

it('records rejection atomically and rejects replay without contacting Google', async () => {
  const checkpoint = createPendingDriveStep(user, task2);
  const step = openPendingDriveStep(checkpoint, user, task2)!;
  await db.query('select public.register_pending_drive_context($1,$2,$3,$4,$5)', [user, task2, step.stepId, step.expiresAt, 'encrypted-context']);
  const request = () => new NextRequest('https://example.test/api/integrations/permissions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'google_drive', decision: 'reject', taskId: task2, checkpoint }),
  });
  vi.mocked(resolveValidDriveAccessToken).mockClear();
  expect((await savePermission(request())).status).toBe(200);
  expect((await savePermission(request())).status).toBe(409);
  const data = await db.query<{ contexts: unknown[]; decisions: Array<{ decision: string }> }>(
    'select drive_step_contexts contexts, drive_step_decisions decisions from public.tasks where id=$1', [task2]);
  expect(data.rows[0].contexts).toEqual([]);
  expect(data.rows[0].decisions.some(item => item.decision === 'reject')).toBe(true);
  expect(resolveValidDriveAccessToken).not.toHaveBeenCalled();
});
