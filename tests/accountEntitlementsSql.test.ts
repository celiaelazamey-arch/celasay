import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Phase 1 — real SQL behavior of `account_entitlements` and
 * `admin_set_account_entitlement` on PostgreSQL (PGlite WASM engine), with NO pgvector requirement.
 *
 * Honesty boundary:
 * - Proven here: migration applies after all 20 earlier migrations on a clean DB;
 *   RLS enabled with 0 permissive policies; explicit revokes defeat hostile default privileges;
 *   function is invoker with pinned search_path; EXECUTE only for service_role; anon/authenticated
 *   fail at runtime with SQLSTATE 42501 even when trying `set role`;
 *   advisory lock is held inside the transaction and released on both COMMIT and exception ROLLBACK;
 *   version preconditions raise SQLSTATE P0001 with atomic rollback and zero partial writes.
 * - NOT claimed here: multi-connection OS-process concurrency on production Supabase (PGlite runs a
 *   single-session engine) and no live Supabase project is contacted. Multi-connection Postgres lane
 *   is `POSTGRES_BIN=... npm run test:postgres` (`tests/postgres-isolation.mjs`).
 */

const MIGRATIONS_DIR = resolve(__dirname, '../supabase/migrations');
const SIG = 'public.admin_set_account_entitlement(uuid,text,text,bigint,uuid,text)';

const USER_A = 'aaaaaaaa-1111-4111-8111-111111111111';
const USER_B = 'bbbbbbbb-2222-4222-8222-222222222222';
const USER_C = 'cccccccc-3333-4333-8333-333333333333';
const MISSING_AUTH_USER = 'dddddddd-4444-4444-8444-444444444444';
const ACTOR_1 = 'eeeeeeee-5555-4555-8555-555555555555';
const ACTOR_2 = 'ffffffff-6666-4666-8666-666666666666';

let db: PGlite;

interface EntitlementRow {
  user_id: string;
  plan: string;
  status: string;
  version: number;
  updated_by: string | null;
  reason: string | null;
  created_at: string;
  updated_at: string;
}

interface RpcArgs {
  userId: string | null;
  plan: string | null;
  status: string | null;
  expectedVersion: number | null;
  actorId: string | null;
  reason: string | null;
}

function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
}

async function callSetRpc(args: RpcArgs, role = 'service_role'): Promise<EntitlementRow> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    const result = await tx.query<{ row: EntitlementRow }>(
      'select public.admin_set_account_entitlement($1::uuid, $2, $3, $4::bigint, $5::uuid, $6) as row',
      [args.userId, args.plan, args.status, args.expectedVersion, args.actorId, args.reason]
    );
    return result.rows[0]!.row;
  });
}

async function captureCode(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (err) {
    return (err as { code?: string }).code;
  }
}

async function advisoryLockCount(): Promise<number> {
  const res = await db.query<{ n: number }>(
    "select count(*)::int as n from pg_locks where locktype = 'advisory'"
  );
  return res.rows[0]!.n;
}

async function readRows(userId: string): Promise<EntitlementRow[]> {
  const res = await db.query<EntitlementRow>(
    'select user_id, plan, status, version, updated_by, reason, created_at, updated_at from public.account_entitlements where user_id = $1::uuid',
    [userId]
  );
  return res.rows;
}

beforeAll(async () => {
  db = new PGlite();
  // Match Supabase production role model (service_role has BYPASSRLS, anon/authenticated do not),
  // and enable hostile default privileges like postgres-isolation.mjs so explicit REVOKEs are tested for real.
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema if not exists auth;
    create table if not exists auth.users (id uuid primary key, email text);
    create or replace function auth.uid() returns uuid
      language sql stable as $$ select null::uuid $$;
    create or replace function auth.role() returns text
      language sql stable as $$ select 'service_role'::text $$;
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to service_role, anon, authenticated;
    alter default privileges in schema public grant all on sequences to service_role, anon, authenticated;
    alter default privileges in schema public grant execute on functions to service_role, anon, authenticated;
  `);
  for (const file of migrationFiles()) {
    await db.exec(readFileSync(resolve(MIGRATIONS_DIR, file), 'utf8'));
  }
  for (const id of [USER_A, USER_B, USER_C, ACTOR_1, ACTOR_2]) {
    await db.query('insert into auth.users(id) values ($1) on conflict do nothing', [id]);
  }
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe('account_entitlements migration — RLS, grants and metadata', () => {
  it('applies cleanly with account_entitlements at index 20 followed by migration 22', () => {
    const files = migrationFiles();
    expect(files).toHaveLength(25);
    expect(files[20]).toBe('20261221000000_account_entitlements.sql');
    expect(files[21]).toBe('20261222000000_workspace_quotas.sql');
    expect(files[24]).toBe('20261229000000_purge_retention_tombstone.sql');
  });

  it('enables RLS with zero permissive policies and zero anon/authenticated table privileges', async () => {
    const rls = await db.query<{ relrowsecurity: boolean }>(
      "select relrowsecurity from pg_class where oid = 'public.account_entitlements'::regclass"
    );
    expect(rls.rows).toEqual([{ relrowsecurity: true }]);

    const policies = await db.query<{ n: number }>(
      "select count(*)::int as n from pg_policies where schemaname = 'public' and tablename = 'account_entitlements'"
    );
    expect(policies.rows[0]!.n).toBe(0);

    for (const role of ['anon', 'authenticated']) {
      for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
        const res = await db.query<{ ok: boolean }>(
          'select has_table_privilege($1, $2, $3) as ok',
          [role, 'public.account_entitlements', privilege]
        );
        expect(res.rows[0]!.ok, `${role} must not have ${privilege}`).toBe(false);
      }
    }
  });

  it('grants service_role SELECT, INSERT and UPDATE only — never DELETE', async () => {
    const res = await db.query<{ privilege: string; ok: boolean }>(
      `select p.privilege, has_table_privilege('service_role', 'public.account_entitlements', p.privilege) as ok
         from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) as p(privilege)
        order by p.privilege`
    );
    const map = Object.fromEntries(res.rows.map((r) => [r.privilege, r.ok]));
    expect(map).toEqual({ DELETE: false, INSERT: true, SELECT: true, UPDATE: true });
  });

  it('keeps the RPC invoker-only, pins search_path, and grants EXECUTE only to service_role', async () => {
    const meta = await db.query<{
      prosecdef: boolean;
      proconfig: string[] | null;
      service_exec: boolean;
      anon_exec: boolean;
      auth_exec: boolean;
      public_exec: boolean;
    }>(
      `select p.prosecdef, p.proconfig,
              has_function_privilege('service_role', p.oid, 'EXECUTE') as service_exec,
              has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec,
              exists (
                select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                where a.grantee = 0 and a.privilege_type = 'EXECUTE'
              ) as public_exec
         from pg_proc p
        where p.oid = '${SIG}'::regprocedure`
    );
    expect(meta.rows).toHaveLength(1);
    const row = meta.rows[0]!;
    expect(row.prosecdef).toBe(false);
    expect(row.proconfig).toContain('search_path=pg_catalog, public');
    expect(row.service_exec).toBe(true);
    expect(row.anon_exec).toBe(false);
    expect(row.auth_exec).toBe(false);
    expect(row.public_exec).toBe(false);

    const overloads = await db.query<{ n: number }>(
      "select count(*)::int as n from pg_proc where pronamespace = 'public'::regnamespace and proname = 'admin_set_account_entitlement'"
    );
    expect(overloads.rows[0]!.n).toBe(1);
  });

  it('denies anon and authenticated runtime access to both table and RPC with SQLSTATE 42501', async () => {
    for (const role of ['anon', 'authenticated']) {
      const tableSelect = await captureCode(
        db.transaction(async (tx) => {
          await tx.exec(`set local role ${role}`);
          return tx.query('select * from public.account_entitlements');
        })
      );
      expect(tableSelect, `${role} direct SELECT`).toBe('42501');

      const tableInsert = await captureCode(
        db.transaction(async (tx) => {
          await tx.exec(`set local role ${role}`);
          return tx.query(
            "insert into public.account_entitlements(user_id, plan) values ($1::uuid, 'pro')",
            [USER_A]
          );
        })
      );
      expect(tableInsert, `${role} direct INSERT`).toBe('42501');

      const rpcCall = await captureCode(
        callSetRpc(
          { userId: USER_A, plan: 'pro', status: 'active', expectedVersion: 0, actorId: ACTOR_1, reason: 'should fail' },
          role
        )
      );
      expect(rpcCall, `${role} RPC call`).toBe('42501');
    }
  });
});

describe('admin_set_account_entitlement — invoker execution, locks and version preconditions', () => {
  it('inserts at expectedVersion 0 then updates with matching expectedVersion as service_role', async () => {
    const created = await callSetRpc({
      userId: USER_A,
      plan: 'pro',
      status: 'active',
      expectedVersion: 0,
      actorId: ACTOR_1,
      reason: 'first grant',
    });
    expect(created.user_id).toBe(USER_A);
    expect(created.plan).toBe('pro');
    expect(created.status).toBe('active');
    expect(created.version).toBe(1);
    expect(created.updated_by).toBe(ACTOR_1);
    expect(created.reason).toBe('first grant');
    expect(typeof created.created_at).toBe('string');

    const updated = await callSetRpc({
      userId: USER_A,
      plan: 'team',
      status: 'suspended',
      expectedVersion: 1,
      actorId: ACTOR_2,
      reason: 'pending review',
    });
    expect(updated.user_id).toBe(USER_A);
    expect(updated.plan).toBe('team');
    expect(updated.status).toBe('suspended');
    expect(updated.version).toBe(2);
    expect(updated.updated_by).toBe(ACTOR_2);
    expect(updated.reason).toBe('pending review');
    expect(updated.created_at).toBe(created.created_at);

    const rows = await readRows(USER_A);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.version).toBe(2);
  });

  it('acquires a transaction-scoped advisory lock that exists during the call and releases after COMMIT', async () => {
    expect(await advisoryLockCount()).toBe(0);

    const locksInsideTx = await db.transaction(async (tx) => {
      await tx.exec('set local role service_role');
      await tx.query(
        'select public.admin_set_account_entitlement($1::uuid, $2, $3, $4::bigint, $5::uuid, $6) as row',
        [USER_B, 'free', 'active', 0, ACTOR_1, null]
      );
      const locks = await tx.query<{ n: number }>(
        "select count(*)::int as n from pg_locks where locktype = 'advisory' and granted"
      );
      return locks.rows[0]!.n;
    });

    expect(locksInsideTx).toBeGreaterThanOrEqual(1);
    expect(await advisoryLockCount()).toBe(0);
  });

  it('raises P0001 for stale versions and wrong create precondition, rolling back writes and releasing locks', async () => {
    const before = await readRows(USER_B);
    expect(before).toHaveLength(1);
    expect(before[0]!.version).toBe(1);

    // Existing row has version 1: caller passing expectedVersion 0 (create precondition) is a conflict.
    const createConflictCode = await captureCode(
      callSetRpc({
        userId: USER_B,
        plan: 'free',
        status: 'revoked',
        expectedVersion: 0,
        actorId: ACTOR_2,
        reason: 'should never apply',
      })
    );
    expect(createConflictCode).toBe('P0001');

    // Stale version 1 after row advanced to version 2 -> P0001 and no overwrite.
    const advance = await callSetRpc({
      userId: USER_B,
      plan: 'pro',
      status: 'active',
      expectedVersion: 1,
      actorId: ACTOR_1,
      reason: 'upgrade to pro',
    });
    expect(advance.version).toBe(2);

    let message = '';
    try {
      await callSetRpc({
        userId: USER_B,
        plan: 'free',
        status: 'revoked',
        expectedVersion: 1,
        actorId: ACTOR_2,
        reason: 'stale writer',
      });
    } catch (err) {
      message = (err as { message?: string }).message ?? '';
      expect((err as { code?: string }).code).toBe('P0001');
    }
    expect(message).toContain('entitlement-version-conflict');

    const after = await readRows(USER_B);
    expect(after).toHaveLength(1);
    expect(after[0]!.plan).toBe('pro');
    expect(after[0]!.status).toBe('active');
    expect(after[0]!.version).toBe(2);
    expect(after[0]!.reason).toBe('upgrade to pro');
    expect(await advisoryLockCount()).toBe(0);

    // Absent row has effective version 0: positive expectedVersion is a P0001 conflict and inserts nothing.
    const absentMismatch = await captureCode(
      callSetRpc({
        userId: USER_C,
        plan: 'pro',
        status: 'active',
        expectedVersion: 5,
        actorId: ACTOR_1,
        reason: null,
      })
    );
    expect(absentMismatch).toBe('P0001');
    expect(await readRows(USER_C)).toEqual([]);
  });

  it('uses deterministic per-account advisory keys via hashtextextended as verified in SQL catalog text', async () => {
    const def = await db.query<{ def: string }>(
      `select pg_get_functiondef('${SIG}'::regprocedure) as def`
    );
    expect(def.rows[0]!.def).toContain('pg_advisory_xact_lock');
    expect(def.rows[0]!.def).toContain("hashtextextended('account-entitlement:' || p_user_id::text, 0)");
  });

  it('raises SQLSTATE 22023 on invalid parameters before writing any row', async () => {
    const base: RpcArgs = {
      userId: USER_C,
      plan: 'pro',
      status: 'active',
      expectedVersion: 0,
      actorId: ACTOR_1,
      reason: null,
    };
    const badInputs: RpcArgs[] = [
      { ...base, userId: null },
      { ...base, plan: 'enterprise' },
      { ...base, plan: null },
      { ...base, status: 'deleted' },
      { ...base, status: null },
      { ...base, expectedVersion: null },
      { ...base, expectedVersion: -1 },
      { ...base, actorId: null },
      { ...base, reason: 'x'.repeat(501) },
    ];
    for (const bad of badInputs) {
      expect(await captureCode(callSetRpc(bad))).toBe('22023');
    }
    expect(await readRows(USER_C)).toEqual([]);
  });

  it('raises SQLSTATE 23503 when target user_id does not exist in auth.users', async () => {
    const fkCode = await captureCode(
      callSetRpc({
        userId: MISSING_AUTH_USER,
        plan: 'pro',
        status: 'active',
        expectedVersion: 0,
        actorId: ACTOR_1,
        reason: null,
      })
    );
    expect(fkCode).toBe('23503');
    expect(await readRows(MISSING_AUTH_USER)).toEqual([]);
  });

  it('cascades deletion to account_entitlements when its auth.users row is deleted', async () => {
    const CASCADE_USER = '12121212-3434-4545-8656-787878787878';
    await db.query('insert into auth.users(id) values ($1)', [CASCADE_USER]);
    await callSetRpc({
      userId: CASCADE_USER,
      plan: 'pro',
      status: 'active',
      expectedVersion: 0,
      actorId: ACTOR_1,
      reason: null,
    });
    expect(await readRows(CASCADE_USER)).toHaveLength(1);
    await db.query('delete from auth.users where id = $1', [CASCADE_USER]);
    expect(await readRows(CASCADE_USER)).toEqual([]);
  });
});
