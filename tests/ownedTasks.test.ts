import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const userA = '11111111-1111-4111-8111-111111111111';
const userB = '22222222-2222-4222-8222-222222222222';
const taskA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec('create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users (id uuid primary key);');
  for (const file of readdirSync('supabase/migrations').filter(x => x.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
  }
  await db.query('insert into auth.users(id) values ($1), ($2)', [userA, userB]);
  await db.query('insert into public.tasks(id,user_id) values ($1,$2)', [taskA, userA]);
}, 120_000);
afterAll(async () => { await db.close(); });

describe('persisted task identity', () => {
  it('creates and resumes owned active tasks and permits unsynced session context', async () => {
    const created = await db.query<{ id: string }>('select public.resolve_agent_task($1,null,$2) id', [userA, 'sess-unsynced']);
    const id = created.rows[0].id;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect((await db.query<{ session_id: string }>('select session_id from public.tasks where id=$1', [id])).rows[0].session_id).toBe('sess-unsynced');
    expect((await db.query<{ id: string | null }>('select public.resolve_agent_task($1,$2,$3) id', [userA, id, 'sess-unsynced'])).rows[0].id).toBe(id);
    expect((await db.query<{ id: string | null }>('select public.resolve_agent_task($1,$2,null) id', [userB, id])).rows[0].id).toBeNull();
    await db.query("update public.tasks set status='cancelled' where id=$1", [id]);
    expect((await db.query<{ id: string | null }>('select public.resolve_agent_task($1,$2,null) id', [userA, id])).rows[0].id).toBeNull();
  });
  it('rejects an existing session belonging to another user, without distinguishing the result', async () => {
    await db.query("insert into public.agent_sessions(id,title,user_id) values ('sess-owned','test',$1)", [userB]);
    const result = await db.query<{ id: string | null }>("select public.resolve_agent_task($1,null,'sess-owned') id", [userA]);
    expect(result.rows[0].id).toBeNull();
    const grants = await db.query<{ anon: boolean; service: boolean }>("select has_function_privilege('anon','public.resolve_agent_task(uuid,uuid,text)','execute') anon, has_function_privilege('service_role','public.resolve_agent_task(uuid,uuid,text)','execute') service");
    expect(grants.rows[0]).toEqual({ anon: false, service: true });
  });
});

describe('agent permission policy', () => {
  it('allows task and global grants only for the active owner', async () => {
    const task1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const task2 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    await db.query('insert into public.tasks(id,user_id) values ($1,$3),($2,$3)', [task1, task2, userA]);
    const allowed = async (owner: string, id: string) => (await db.query<{ allowed: boolean }>('select public.can_run_google_drive_agent_tool($1,$2) allowed', [owner, id])).rows[0].allowed;
    expect(await allowed(userA, task1)).toBe(false);
    await db.query("select public.approve_connector_for_task($1,$2,'google_drive')", [userA, task1]);
    expect(await allowed(userA, task1)).toBe(true);
    expect(await allowed(userA, task2)).toBe(false);
    expect(await allowed(userB, task1)).toBe(false);
    await db.query("insert into public.connector_tool_permissions(user_id,provider,permission_level) values ($1,'google_drive','always_allow')", [userA]);
    expect(await allowed(userA, task2)).toBe(true);
    await db.query("update public.tasks set status='completed' where id=$1", [task1]);
    expect(await allowed(userA, task1)).toBe(false);
    await db.query("delete from public.connector_tool_permissions where user_id=$1 and task_id is null", [userA]);
  });
});

describe('owned task approvals', () => {
  it('restricts direct access and rejects a mismatched owner', async () => {
    const access = await db.query<{ allowed: boolean }>("select has_table_privilege('authenticated','public.tasks','select') allowed");
    expect(access.rows[0].allowed).toBe(false);
    const result = await db.query<{ ok: boolean }>('select public.approve_connector_for_task($1,$2,$3) ok', [userB, taskA, 'google_drive']);
    expect(result.rows[0].ok).toBe(false);
    await expect(db.query("insert into public.connector_tool_permissions(user_id,provider,task_id,permission_level) values ($1,'google_drive',$2,'task_only')", [userB, taskA])).rejects.toThrow();
  });
  it('approves an active task idempotently and removes approval when closed', async () => {
    for (let i = 0; i < 2; i++) {
      const result = await db.query<{ ok: boolean }>('select public.approve_connector_for_task($1,$2,$3) ok', [userA, taskA, 'google_drive']);
      expect(result.rows[0].ok).toBe(true);
    }
    await db.query("update public.tasks set status='completed' where id=$1", [taskA]);
    expect((await db.query<{ n: number }>('select count(*)::int n from public.connector_tool_permissions where task_id=$1', [taskA])).rows[0].n).toBe(0);
    expect((await db.query<{ ok: boolean }>('select public.approve_connector_for_task($1,$2,$3) ok', [userA, taskA, 'google_drive'])).rows[0].ok).toBe(false);
    await expect(db.query("update public.tasks set status='active' where id=$1", [taskA])).rejects.toThrow('task-already-closed');
  });
  it('leaves no approval after a concurrent cancellation', async () => {
    const task = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    await db.query('insert into public.tasks(id,user_id) values ($1,$2)', [task, userA]);
    await Promise.all([
      db.query('select public.approve_connector_for_task($1,$2,$3)', [userA, task, 'google_drive']),
      db.query("update public.tasks set status='cancelled' where id=$1", [task]),
    ]);
    expect((await db.query<{ n: number }>('select count(*)::int n from public.connector_tool_permissions where task_id=$1', [task])).rows[0].n).toBe(0);
    expect((await db.query<{ ok: boolean }>('select public.approve_connector_for_task($1,$2,$3) ok', [userA, task, 'google_drive'])).rows[0].ok).toBe(false);
  });
});
