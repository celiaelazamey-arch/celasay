import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * F9a — idempotent claim, exercised on real PostgreSQL (PGlite) with the real
 * migration chain, not on a mock.
 *
 * The documented replay gap was: "repeating a committed claim returns forbidden"
 * — a lie, because the first attempt did commit. These tests prove the opposite:
 * a replayed key returns the *recorded* outcome and never mutates twice.
 */
const USER_1 = '00000000-0000-4000-8000-000000000001';
const USER_2 = '00000000-0000-4000-8000-000000000002';
const OWNER = 'owner-token-ABCDEFGH';

let db: PGlite;

const session = (id: string) => ({
  id,
  title: 'title',
  mode: 'agent',
  model_id: 'm',
  repo: 'r',
  branch: 'b',
});

type Result = { ok?: boolean; error?: string; claimed?: boolean };

async function invoke(
  action: string,
  ownerToken: string,
  id: string,
  userId: string | null = null,
  key: string | null = null
): Promise<Result> {
  const r = await db.query<{ result: Result }>(
    `select public.sync_owned_session(
       $1, $2::uuid, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7, $8
     ) as result`,
    [action, userId, ownerToken, JSON.stringify(session(id)), '[]', '[]', false, key]
  );
  return r.rows[0].result;
}

async function seedUnclaimed(id: string) {
  expect((await invoke('sync', OWNER, id)).ok).toBe(true);
}

async function ownerOf(id: string): Promise<string | null> {
  const r = await db.query<{ user_id: string | null }>(
    'select user_id from public.agent_sessions where id = $1',
    [id]
  );
  return r.rows[0]?.user_id ?? null;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(
    'create role anon; create role authenticated; create role service_role; ' +
      'create schema auth; create table auth.users (id uuid primary key);'
  );
  await db.exec(`insert into auth.users (id) values ('${USER_1}'), ('${USER_2}');`);
  const files = [
    '20261203000000_init_schema.sql',
    '20261203000001_add_user_id_auth.sql',
    '20261204000000_atomic_session_sync.sql',
    '20261205000000_message_ordering.sql',
    '20261206000000_user_connectors.sql',
    '20261207000000_claim_idempotency.sql',
  ];
  for (const f of files) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  }
});

afterAll(async () => {
  await db.close();
});

describe('idempotent claim — replay safety (the documented gap)', () => {
  it('a replayed key returns the recorded success instead of forbidding', async () => {
    await seedUnclaimed('replay-ok');

    const first = await invoke('claim', OWNER, 'replay-ok', USER_1, 'key-replay-ok-0001');
    expect(first).toMatchObject({ ok: true, claimed: true });

    // The client lost the response and retried with the same key.
    const retry = await invoke('claim', OWNER, 'replay-ok', USER_1, 'key-replay-ok-0001');
    expect(retry).toEqual(first);
    expect(await ownerOf('replay-ok')).toBe(USER_1);
  });

  it('the mutation happens exactly once, even across three replays', async () => {
    await seedUnclaimed('replay-once');
    const results = [];
    for (let i = 0; i < 3; i += 1) {
      results.push(await invoke('claim', OWNER, 'replay-once', USER_1, 'key-once-000001'));
    }
    expect(results.every((r) => r.ok === true)).toBe(true);

    // The real proof that the UPDATE did not run again: updated_at must not
    // advance across replays (a second write would bump it to a later now()).
    const after = await db.query<{ user_id: string; owner_token: string; updated_at: Date }>(
      'select user_id, owner_token, updated_at from public.agent_sessions where id = $1',
      ['replay-once']
    );
    expect(after.rows[0].user_id).toBe(USER_1);
    expect(after.rows[0].owner_token).toBe('');

    await invoke('claim', OWNER, 'replay-once', USER_1, 'key-once-000001');
    const later = await db.query<{ updated_at: Date }>(
      'select updated_at from public.agent_sessions where id = $1',
      ['replay-once']
    );
    expect(later.rows[0].updated_at).toEqual(after.rows[0].updated_at);
    const keys = await db.query<{ n: number }>(
      'select count(*)::int as n from public.session_op_idempotency where idempotency_key = $1',
      ['key-once-000001']
    );
    expect(keys.rows[0].n).toBe(1);
  });

  it('another actor cannot read a recorded result through the same key string', async () => {
    await seedUnclaimed('replay-forbidden');
    const first = await invoke('claim', OWNER, 'replay-forbidden', USER_1, 'key-forbidden-01');
    expect(first).toEqual({ ok: true, claimed: true });

    // Same key, different actor: must not see or reuse USER_1's recorded result.
    const other = await invoke('claim', OWNER, 'replay-forbidden', USER_2, 'key-forbidden-01');
    expect(other.error).toBe('forbidden');
    expect(await ownerOf('replay-forbidden')).toBe(USER_1);
  });

  it('reusing a key for a different session is rejected, never silently answered', async () => {
    await seedUnclaimed('fp-a');
    await seedUnclaimed('fp-b');
    await invoke('claim', OWNER, 'fp-a', USER_1, 'key-fingerprint-1');

    await expect(invoke('claim', OWNER, 'fp-b', USER_1, 'key-fingerprint-1')).rejects.toThrow(
      /different payload/
    );
    // And the second session stayed untouched.
    expect(await ownerOf('fp-b')).toBeNull();
  });

  it('without a key the behaviour is unchanged (backward compatible)', async () => {
    await seedUnclaimed('no-key');
    const first = await invoke('claim', OWNER, 'no-key', USER_1);
    expect(first).toMatchObject({ ok: true, claimed: true });
    // The legacy replay gap is preserved deliberately: no key → no replay table.
    const second = await invoke('claim', OWNER, 'no-key', USER_1);
    expect(second.error).toBe('forbidden');
    const keys = await db.query<{ n: number }>(
      "select count(*)::int as n from public.session_op_idempotency where idempotency_key = 'no-key'"
    );
    expect(keys.rows[0].n).toBe(0);
  });

  it('a stale loser of a claim race is not recorded as success', async () => {
    await seedUnclaimed('race');
    const win = await invoke('claim', OWNER, 'race', USER_1, 'key-race-000001');
    expect(win.ok).toBe(true);

    // Different key, same session, now owned by USER_1 and token cleared:
    // must be a real forbidden, recorded as such for that second key.
    const lose = await invoke('claim', OWNER, 'race', USER_2, 'key-race-000002');
    expect(lose.error).toBe('forbidden');

    const stored = await db.query<{ result: Result }>(
      'select result from public.session_op_idempotency where idempotency_key = $1',
      ['key-race-000002']
    );
    expect(stored.rows[0].result).toEqual({ error: 'forbidden' });
  });
});

describe('idempotency table hardening', () => {
  it('has RLS enabled and zero policies (deny by default)', async () => {
    const rls = await db.query<{ relrowsecurity: boolean }>(
      "select relrowsecurity from pg_class where relname = 'session_op_idempotency'"
    );
    expect(rls.rows[0].relrowsecurity).toBe(true);

    const policies = await db.query<{ n: number }>(
      "select count(*)::int as n from pg_policies where tablename = 'session_op_idempotency'"
    );
    expect(policies.rows[0].n).toBe(0);
  });

  it('is not reachable by anon or authenticated directly', async () => {
    for (const role of ['anon', 'authenticated']) {
      const privs = await db.query<{ n: number }>(
        `select count(*)::int as n from information_schema.table_privileges
         where table_name = 'session_op_idempotency' and grantee = $1`,
        [role]
      );
      expect(privs.rows[0].n).toBe(0);
    }
  });

  it('rejects keys shorter than 8 characters at the database level', async () => {
    await seedUnclaimed('short-key');
    await expect(invoke('claim', OWNER, 'short-key', USER_1, 'abc')).rejects.toThrow();
  });
});

describe('route ↔ RPC contract (F9b)', () => {
  // Mirrors the exact JSON body `src/app/api/supabase/route.ts` sends to
  // PostgREST (`{"p_action": ..., "p_idempotency_key": ...}`), so the contract
  // is proven against the real function rather than a hand-written call.
  async function callAsRoute(params: Record<string, unknown>) {
    const cols = Object.keys(params);
    const args = cols.map((c, i) => `${c} => $${i + 1}${c === 'p_user_id' ? '::uuid' : c.startsWith('p_') && ['p_session', 'p_files', 'p_messages'].includes(c) ? '::jsonb' : ''}`);
    const values = cols.map((c) => params[c] as never);
    const r = await db.query<{ result: Result }>(
      `select public.sync_owned_session(${args.join(', ')}) as result`,
      values
    );
    return r.rows[0].result;
  }

  const routeBody = (extra: Record<string, unknown> = {}) => ({
    p_action: 'claim',
    p_user_id: USER_1,
    p_owner_token: OWNER,
    p_session: session('route-shape'),
    p_files: [],
    p_messages: [],
    p_prune: false,
    ...extra,
  });

  it('replays the recorded outcome for the same key and mutates nothing on the second call', async () => {
    await seedUnclaimed('route-shape');
    const first = await callAsRoute(routeBody({ p_idempotency_key: 'route-key-000001' }));
    expect(first).toMatchObject({ ok: true, claimed: true });

    const after = await db.query<{ updated_at: Date }>(
      'select updated_at from public.agent_sessions where id = $1',
      ['route-shape']
    );

    const replay = await callAsRoute(routeBody({ p_idempotency_key: 'route-key-000001' }));
    expect(replay).toEqual(first);

    const later = await db.query<{ updated_at: Date }>(
      'select updated_at from public.agent_sessions where id = $1',
      ['route-shape']
    );
    expect(later.rows[0].updated_at).toEqual(after.rows[0].updated_at);
  });

  it('still works without the key (7-argument callers are untouched)', async () => {
    await seedUnclaimed('route-shape-7');
    const body = routeBody();
    delete (body as Record<string, unknown>).p_idempotency_key;
    const r = await callAsRoute({ ...body, p_session: session('route-shape-7') });
    expect(r).toMatchObject({ ok: true, claimed: true });
  });
});
