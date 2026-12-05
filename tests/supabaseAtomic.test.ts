import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ownerA = 'owner-token-A-123456';
const ownerB = 'owner-token-B-123456';
let db: PGlite;
const session = (id: string) => ({ id, title: 'title', mode: 'agent', model_id: 'm', repo: 'r', branch: 'b' });
const invoke = async (action: string, token: string, id: string, messages: unknown[] = [], userId: string | null = null) => {
  const r = await db.query<{ result: { ok?: boolean; error?: string } }>(
    'select public.sync_owned_session($1, $2::uuid, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7) as result',
    [action, userId, token, JSON.stringify(session(id)), '[]', JSON.stringify(messages), false]);
  return r.rows[0].result;
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec('create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users (id uuid primary key);');
  for (const file of ['20261203000000_init_schema.sql', '20261203000001_add_user_id_auth.sql', '20261204000000_atomic_session_sync.sql', '20261205000000_message_ordering.sql', '20261206000000_user_connectors.sql', '20261207000000_claim_idempotency.sql']) {
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
  }
});
afterAll(async () => { await db.close(); });

describe('atomic database isolation', () => {
  it('denies another owner and leaves data unchanged', async () => {
    expect((await invoke('sync', ownerA, 'a')).ok).toBe(true);
    expect((await invoke('sync', ownerB, 'a')).error).toBe('forbidden');
    const rows = await db.query<{ owner_token: string }>("select owner_token from public.agent_sessions where id='a'");
    expect(rows.rows[0].owner_token).toBe(ownerA);
  });
  it('returns not-found for claim on missing session without creating it', async () => {
    expect((await invoke('claim', ownerA, 'missing', [], '00000000-0000-4000-8000-000000000001')).error).toBe('not-found');
    expect((await db.query("select id from public.agent_sessions where id='missing'")).rows).toHaveLength(0);
  });
  it('rolls back the entire transaction if a message ID belongs to another session', async () => {
    const msg = { id: 'shared', role: 'user', content: 'original', tool_calls: [] };
    await invoke('sync', ownerA, 'with-message', [msg]);
    await expect(invoke('sync', ownerB, 'attacker', [{ ...msg, content: 'overwrite' }])).rejects.toThrow('message conflict');
    expect((await db.query("select id from public.agent_sessions where id='attacker'")).rows).toHaveLength(0);
    const r = await db.query<{ content: string; session_id: string }>("select content, session_id from public.agent_messages where id='shared'");
    expect(r.rows[0]).toEqual({ content: 'original', session_id: 'with-message' });
  });
  it('accepts only one owner in competing requests for a new ID', async () => {
    const results = await Promise.all([invoke('sync', ownerA, 'race'), invoke('sync', ownerB, 'race')]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => r.error === 'forbidden')).toHaveLength(1);
  });
  it('a claim excludes a simultaneous anonymous update', async () => {
    const userId = '00000000-0000-4000-8000-000000000001';
    await db.query('insert into auth.users (id) values ($1) on conflict do nothing', [userId]);
    await invoke('sync', ownerA, 'claim-race');
    const [claim, update] = await Promise.all([
      invoke('claim', ownerA, 'claim-race', [], userId),
      invoke('sync', ownerB, 'claim-race'),
    ]);
    expect(claim.ok).toBe(true);
    expect(update.error).toBe('forbidden');
    const result = await db.query<{ user_id: string; owner_token: string }>("select user_id, owner_token from public.agent_sessions where id='claim-race'");
    expect(result.rows[0]).toEqual({ user_id: userId, owner_token: '' });
    expect((await invoke('sync', ownerA, 'claim-race')).error).toBe('forbidden');
  });
  it('scoped reads do not return another anonymous owner session', async () => {
    await invoke('sync', ownerA, 'private-read');
    const result = await db.query("select id from public.agent_sessions where owner_token = $1 and user_id is null and id = 'private-read'", [ownerB]);
    expect(result.rows).toHaveLength(0);
  });
  it('does not grant RPC execution to anonymous or authenticated roles', async () => {
    // Current signature since 20261207000000_claim_idempotency.sql (last arg defaulted).
    const sig = 'public.sync_owned_session(text,uuid,text,jsonb,jsonb,jsonb,boolean,text)';
    const r = await db.query<{ anon: boolean; authenticated: boolean; service: boolean }>(`select
      has_function_privilege('anon', '${sig}', 'execute') as anon,
      has_function_privilege('authenticated', '${sig}', 'execute') as authenticated,
      has_function_privilege('service_role', '${sig}', 'execute') as service`);
    expect(r.rows[0]).toEqual({ anon: false, authenticated: false, service: true });
  });

  it('exposes exactly one sync_owned_session overload (no ambiguous 7-arg call)', async () => {
    const r = await db.query<{ n: number }>(
      "select count(*)::int as n from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace " +
        "where ns.nspname = 'public' and p.proname = 'sync_owned_session'"
    );
    expect(r.rows[0].n).toBe(1);
  });
  it('preserves deterministic message order across batch syncs with identical created_at', async () => {
    const batch = [
      { id: 'msg-z-first', role: 'user', content: 'first', tool_calls: [] },
      { id: 'msg-a-second', role: 'assistant', content: 'second', tool_calls: [] },
      { id: 'msg-m-third', role: 'user', content: 'third', tool_calls: [] },
    ];
    expect((await invoke('sync', ownerA, 'ordered-sess', batch)).ok).toBe(true);
    const rows = await db.query<{ id: string; position: number }>(
      "select id, position from public.agent_messages where session_id='ordered-sess' order by position asc, created_at asc"
    );
    expect(rows.rows).toEqual([
      { id: 'msg-z-first', position: 0 },
      { id: 'msg-a-second', position: 1 },
      { id: 'msg-m-third', position: 2 },
    ]);
  });
  it('locks down user_connectors with RLS and zero anon/authenticated privileges', async () => {
    const r = await db.query<{ rls: boolean; anon: boolean; auth: boolean; svc: boolean }>(`select
      (select relrowsecurity from pg_class where oid = 'public.user_connectors'::regclass) as rls,
      has_table_privilege('anon', 'public.user_connectors', 'select,insert,update,delete') as anon,
      has_table_privilege('authenticated', 'public.user_connectors', 'select,insert,update,delete') as auth,
      has_table_privilege('service_role', 'public.user_connectors', 'select,insert,update,delete') as svc`);
    expect(r.rows[0]).toEqual({ rls: true, anon: false, auth: false, svc: true });
  });
});
