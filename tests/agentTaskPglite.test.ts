import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { NextRequest, NextResponse } from 'next/server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

vi.mock('@/lib/requireAuth', () => ({ requireUser: vi.fn() }));
vi.mock('@/lib/rateLimit', () => ({ enforceRateLimit: vi.fn(), clientKey: () => 'test-ip' }));
vi.mock('@/lib/agentAllowance', () => ({ admitAgent: vi.fn() }));
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import { admitAgent } from '@/lib/agentAllowance';
import { POST } from '@/app/api/agent/route';

const user = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
let db: PGlite;
function request(extra: Record<string, unknown> = {}) {
  return new NextRequest('http://localhost/api/agent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: 'build a page', apiSettings: { provider: 'builtin' }, ...extra }) });
}
beforeAll(async () => {
  db = new PGlite();
  await db.exec('create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users (id uuid primary key);');
  for (const f of readdirSync('supabase/migrations').filter(f => f.endsWith('.sql')).sort()) await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  await db.query('insert into auth.users(id) values ($1),($2)', [user, other]);
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.example');
  vi.mocked(requireUser).mockResolvedValue({ ok: true, user: { id: user } });
  vi.mocked(enforceRateLimit).mockResolvedValue({ ok: true, remaining: 10, retryAfterSec: 0 });
  vi.mocked(admitAgent).mockResolvedValue(null);
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!String(input).endsWith('/rest/v1/rpc/resolve_agent_task')) throw new Error('unexpected fetch');
    const body = JSON.parse(String(init?.body));
    const result = await db.query<{ id: string | null }>('select public.resolve_agent_task($1,$2,$3) id', [body.p_user_id, body.p_task_id, body.p_session_id]);
    return Response.json(result.rows[0].id);
  }));
}, 120_000);
afterAll(async () => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); await db.close(); });
it('creates, resumes and rejects closed or foreign tasks using the real database function', async () => {
  const first = await POST(request({ sessionId: 'sess-unsynced' }));
  expect(first.status).toBe(200);
  const id = first.headers.get('x-agent-task-id');
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  const next = await POST(request({ taskId: id }));
  expect(next.headers.get('x-agent-task-id')).toBe(id);
  vi.mocked(requireUser).mockResolvedValueOnce({ ok: true, user: { id: other } });
  expect((await POST(request({ taskId: id }))).status).toBe(404);
  await db.query("update public.tasks set status='completed' where id=$1", [id]);
  expect((await POST(request({ taskId: id }))).status).toBe(404);
  await db.query("insert into public.agent_sessions(id,title,user_id) values ('sess-foreign','test',$1)", [other]);
  expect((await POST(request({ sessionId: 'sess-foreign' }))).status).toBe(404);
  vi.mocked(requireUser).mockResolvedValueOnce({ ok: false, response: NextResponse.json({}, { status: 401 }) });
  expect((await POST(request())).status).toBe(401);
});
