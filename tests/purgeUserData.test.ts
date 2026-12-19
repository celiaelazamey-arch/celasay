import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const a = '11111111-1111-4111-8111-111111111111';
const b = '22222222-2222-4222-8222-222222222222';
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec('create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users (id uuid primary key);');
  for (const name of readdirSync('supabase/migrations').filter(x => x.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${name}`, 'utf8'));
  }
  for (const [id, user] of [['session-a', a], ['session-b', b]]) {
    await db.query('insert into auth.users(id) values ($1)', [user]);
    await db.query("insert into public.agent_sessions(id,title,user_id) values ($1,'title',$2)", [id, user]);
    await db.query("insert into public.agent_messages(id,session_id,role,content) values ($1,$2,'user','test')", [`msg-${id}`, id]);
    await db.query("insert into public.workspace_files(session_id,path,content) values ($1,'index.html','test')", [id]);
    await db.query("insert into public.tasks(user_id) values ($1)", [user]);
    await db.query("insert into public.connector_tool_permissions(user_id,provider,permission_level) values ($1,'google_drive','always_allow')", [user]);
    await db.query("insert into public.user_connectors(user_id,provider,encrypted_refresh_token) values ($1,'github','test')", [user]);
    await db.query("insert into public.session_op_idempotency(user_id,idempotency_key,action,payload_fingerprint,result) values ($1,'test-key-123','claim','test','{}')", [user]);
  }
});

afterAll(async () => { await db.close(); });

describe('purge_user_data migration', () => {
  it('rejects null before deleting anything', async () => {
    await expect(db.query('select public.purge_user_data(null)')).rejects.toThrow('invalid-user-id');
    const result = await db.query<{ n: number }>('select count(*)::int n from public.agent_sessions');
    expect(result.rows[0].n).toBe(2);
  });

  it('restricts execution to service_role', async () => {
    const result = await db.query<{ anon: boolean; authenticated: boolean; public_role: boolean; service: boolean }>(`select
      has_function_privilege('anon','public.purge_user_data(uuid)','execute') anon,
      has_function_privilege('authenticated','public.purge_user_data(uuid)','execute') authenticated,
      has_function_privilege('public','public.purge_user_data(uuid)','execute') public_role,
      has_function_privilege('service_role','public.purge_user_data(uuid)','execute') service`);
    expect(result.rows[0]).toEqual({ anon: false, authenticated: false, public_role: false, service: true });
  });

  it('deletes only the specified user data and cascades, in a rollback-safe transaction', async () => {
    await db.exec('begin');
    const result = await db.query<{ r: unknown }>('select public.purge_user_data($1) r', [a]);
    expect(result.rows[0].r).toEqual({ deletedSessions: 1, deletedConnectors: 1, deletedIdempotencyRows: 1 });
    for (const table of ['agent_sessions', 'agent_messages', 'workspace_files', 'user_connectors', 'session_op_idempotency', 'connector_tool_permissions', 'tasks']) {
      const rows = await db.query<{ n: number }>(`select count(*)::int n from public.${table}`);
      expect(rows.rows[0].n, table).toBe(1);
    }
    expect((await db.query<{ user_id: string }>('select user_id from public.agent_sessions')).rows[0].user_id).toBe(b);
    expect((await db.query<{ user_id: string }>('select user_id from public.user_connectors')).rows[0].user_id).toBe(b);
    expect((await db.query<{ user_id: string }>('select user_id from public.connector_tool_permissions')).rows[0].user_id).toBe(b);
    expect((await db.query<{ user_id: string }>('select user_id from public.session_op_idempotency')).rows[0].user_id).toBe(b);
    const again = await db.query<{ r: unknown }>('select public.purge_user_data($1) r', [a]);
    expect(again.rows[0].r).toEqual({ deletedSessions: 0, deletedConnectors: 0, deletedIdempotencyRows: 0 });
    await db.exec('rollback');
    expect((await db.query<{ n: number }>('select count(*)::int n from public.agent_sessions')).rows[0].n).toBe(2);
  });
});
