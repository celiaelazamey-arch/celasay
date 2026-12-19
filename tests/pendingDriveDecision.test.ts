import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
const owner = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const task = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const rejected = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const allowed = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
let db: PGlite;
const decide = async (user: string, step: string, action: string, expiry = Date.now() + 120_000) =>
  (await db.query<{ result: string }>('select public.decide_pending_drive_step($1,$2,$3,$4,$5) result', [user, task, step, expiry, action])).rows[0].result;
beforeAll(async () => {
  db = new PGlite();
  await db.exec('create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users (id uuid primary key)');
  for (const f of readdirSync('supabase/migrations').filter(f => f.endsWith('.sql')).sort()) await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  await db.query('insert into auth.users values ($1),($2)', [owner, other]);
  await db.query('insert into public.tasks(id,user_id) values ($1,$2)', [task, owner]);
}, 120_000);
afterAll(async () => { await db.close(); });
describe('pending step decisions — transactional primitive, no tool execution', () => {
  it('restricts RPC execution and checks owner, activity and expiration', async () => {
    const access = await db.query<{ anon: boolean; authenticated: boolean; service: boolean }>(`select
      has_function_privilege('anon','public.decide_pending_drive_step(uuid,uuid,uuid,bigint,text)','execute') anon,
      has_function_privilege('authenticated','public.decide_pending_drive_step(uuid,uuid,uuid,bigint,text)','execute') authenticated,
      has_function_privilege('service_role','public.decide_pending_drive_step(uuid,uuid,uuid,bigint,text)','execute') service`);
    expect(access.rows[0]).toEqual({ anon: false, authenticated: false, service: true });
    expect(await decide(other, allowed, 'allow')).toBe('unavailable');
    expect(await decide(owner, allowed, 'allow', Date.now() - 1)).toBe('expired');
    expect(await decide(owner, allowed, 'allow', Date.now() + 700_000)).toBe('expired');
  });
  it('persists rejection without approval and forbids replay as allow', async () => {
    const register = 'select public.register_pending_drive_context($1,$2,$3,$4,$5) result';
    expect((await db.query<{ result: string }>(register, [owner, task, rejected, Date.now() + 120_000, 'sealed-context'])).rows[0].result).toBe('registered');
    expect((await db.query<{ result: object }>('select public.load_pending_drive_context($1,$2,$3) result', [owner, task, rejected])).rows[0].result).toEqual({ status: 'unavailable' });
    expect(await decide(owner, rejected, 'reject')).toBe('rejected');
    const contexts = await db.query<{ data: unknown[] }>('select drive_step_contexts data from public.tasks where id=$1', [task]);
    expect(contexts.rows[0].data).toEqual([]);
    expect(await decide(owner, rejected, 'allow')).toBe('conflict');
    expect((await db.query('select * from public.connector_tool_permissions where user_id=$1', [owner])).rows).toHaveLength(0);
  });
  it('records approval atomically and forbids reusing the identifier', async () => {
    const register = 'select public.register_pending_drive_context($1,$2,$3,$4,$5) result';
    expect((await db.query<{ result: string }>(register, [other, task, allowed, Date.now() + 120_000, 'sealed-context'])).rows[0].result).toBe('unavailable');
    expect((await db.query<{ result: string }>(register, [owner, task, allowed, Date.now() + 120_000, 'sealed-context'])).rows[0].result).toBe('registered');
    expect((await db.query<{ result: string }>(register, [owner, task, allowed, Date.now() + 120_000, 'sealed-context'])).rows[0].result).toBe('conflict');
    expect(await decide(owner, allowed, 'allow')).toBe('consumed');
    expect((await db.query<{ result: object }>('select public.load_pending_drive_context($1,$2,$3) result', [owner, task, allowed])).rows[0].result).toEqual({ status: 'ready', context_ciphertext: 'sealed-context' });
    expect(await decide(owner, allowed, 'allow')).toBe('conflict');
    expect((await db.query('select * from public.connector_tool_permissions where user_id=$1 and task_id=$2', [owner, task])).rows).toHaveLength(1);
    const lease1 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const lease2 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    const claim = async (lease: string) => (await db.query<{ result: string }>('select public.claim_pending_drive_step($1,$2,$3,$4) result', [owner, task, allowed, lease])).rows[0].result;
    const finish = async (lease: string, success: boolean) => (await db.query<{ result: string }>('select public.finish_pending_drive_step($1,$2,$3,$4,$5,$6) result', [owner, task, allowed, lease, success, success ? 'encrypted-fixture' : null])).rows[0].result;
    expect(await claim(lease1)).toBe('claimed');
    expect(await claim(lease2)).toBe('busy');
    expect(await finish(lease2, true)).toBe('conflict');
    // Simulate a crashed worker by expiring only its lease, not the checkpoint.
    await db.query(`update public.tasks set drive_step_decisions = (
      select jsonb_agg(case when item->>'step_id'=$2 then jsonb_set(item,'{lease_until_ms}','0'::jsonb) else item end)
      from jsonb_array_elements(drive_step_decisions) item) where id=$1`, [task, allowed]);
    expect(await claim(lease2)).toBe('claimed');
    expect(await finish(lease1, true)).toBe('conflict');
    expect(await finish(lease2, false)).toBe('retryable_failed');
    await db.query('delete from public.connector_tool_permissions where user_id=$1 and task_id=$2', [owner, task]);
    expect(await claim(lease1)).toBe('permission_required');
    expect((await db.query<{ result: object }>('select public.load_pending_drive_context($1,$2,$3) result', [owner, task, allowed])).rows[0].result).toEqual({ status: 'unavailable' });
    await db.query("select public.approve_connector_for_task($1,$2,'google_drive')", [owner, task]);
    expect(await claim(lease1)).toBe('claimed');
    expect(await finish(lease1, true)).toBe('tool_completed');
    expect(await claim(lease2)).toBe('result_ready');
    expect((await db.query<{ result: object }>('select public.load_pending_drive_step_result($1,$2,$3) result', [owner, task, allowed])).rows[0].result)
      .toEqual({ status: 'ready', result_ciphertext: 'encrypted-fixture' });
    await db.query('delete from public.connector_tool_permissions where user_id=$1 and task_id=$2', [owner, task]);
    expect((await db.query<{ result: object }>('select public.load_pending_drive_step_result($1,$2,$3) result', [owner, task, allowed])).rows[0].result)
      .toEqual({ status: 'unavailable' });
    await db.query("update public.tasks set status='completed' where id=$1", [task]);
    expect(await decide(owner, 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'allow')).toBe('unavailable');
  });
});
