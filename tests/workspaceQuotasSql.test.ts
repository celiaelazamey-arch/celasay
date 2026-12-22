import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Phase 2 slice 2A — real SQL behavior of `workspace_quotas` and
 * `consume_workspace_quota` on PostgreSQL (PGlite WASM engine), with NO pgvector requirement.
 *
 * Honesty boundary:
 * - Proven here: migration applies cleanly as the 22nd migration after all 21 earlier migrations;
 *   RLS enabled with 0 policies; explicit revokes defeat hostile default privileges; invoker function
 *   with pinned search_path and EXECUTE only for service_role; atomic deductions up to the ceiling;
 *   SQLSTATE 42501 for anon/authenticated, 22023 for bad inputs, 23503 for missing FK parent, 23514 for
 *   CHECK violations, P0011 for unconfigured quota row, and P0010 for quota-exceeded with zero partial
 *   writes and lock release on both COMMIT and exception ROLLBACK; ON DELETE CASCADE from auth.users.
 * - NOT claimed here: multi-connection OS-process concurrency on production Supabase (PGlite runs a
 *   single-session engine), any automatic monthly reset/window, any refund/release flow (deferred to
 *   slice 2B with an idempotency key), or live application on Supabase (not measured here).
 */

const MIGRATIONS_DIR = resolve(__dirname, '../supabase/migrations');
const SIG = 'public.consume_workspace_quota(uuid,bigint)';

const USER_DENIAL = 'a1000016-0000-4000-8000-000000000016';
const USER_INDEP = 'a1000001-0000-4000-8000-000000000001';
const USER_SEQ = 'a1000002-0000-4000-8000-000000000002';
const USER_EXCEED = 'a1000003-0000-4000-8000-000000000003';
const USER_OVERFLOW = 'a1000004-0000-4000-8000-000000000004';
const USER_ZERO = 'a1000005-0000-4000-8000-000000000005';
const USER_INVALID = 'a1000006-0000-4000-8000-000000000006';
const USER_NO_ROW = 'a1000007-0000-4000-8000-000000000007';
const USER_CHECKS_UPD = 'a1000012-0000-4000-8000-000000000012';
const USER_CASCADE = 'a1000013-0000-4000-8000-000000000013';
const USER_LOCK_OK = 'a1000014-0000-4000-8000-000000000014';
const USER_LOCK_FAIL = 'a1000015-0000-4000-8000-000000000015';
const MISSING_AUTH_USER = 'ffffffff-9999-4999-8999-999999999999';

const AUTH_USER_IDS = [
  USER_DENIAL,
  USER_INDEP,
  USER_SEQ,
  USER_EXCEED,
  USER_OVERFLOW,
  USER_ZERO,
  USER_INVALID,
  USER_NO_ROW,
  'a1000009-0000-4000-8000-000000000009',
  'a1000010-0000-4000-8000-000000000010',
  'a1000011-0000-4000-8000-000000000011',
  USER_CHECKS_UPD,
  USER_CASCADE,
  USER_LOCK_OK,
  USER_LOCK_FAIL,
];

let db: PGlite;

interface QuotaRow {
  user_id: string;
  quota_limit: number;
  consumed_units: number;
  created_at: string;
  updated_at: string;
}

const SELECT_COLS =
  'user_id, quota_limit::int as quota_limit, consumed_units::int as consumed_units, created_at, updated_at';

function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
}

async function provisionQuota(
  userId: string,
  quotaLimit: number,
  initialConsumed = 0
): Promise<QuotaRow> {
  return db.transaction(async (tx) => {
    await tx.exec('set local role service_role');
    const res = await tx.query<QuotaRow>(
      `insert into public.workspace_quotas (user_id, quota_limit, consumed_units)
       values ($1::uuid, $2::bigint, $3::bigint)
       returning ${SELECT_COLS}`,
      [userId, quotaLimit, initialConsumed]
    );
    return res.rows[0]!;
  });
}

async function readQuota(userId: string): Promise<QuotaRow | undefined> {
  const res = await db.query<QuotaRow>(
    `select ${SELECT_COLS} from public.workspace_quotas where user_id = $1::uuid`,
    [userId]
  );
  return res.rows[0];
}

async function callConsume(
  userId: string | null,
  amount: number | string | null,
  role = 'service_role'
): Promise<Record<string, unknown>> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    const result = await tx.query<{ row: Record<string, unknown> }>(
      'select public.consume_workspace_quota($1::uuid, $2::bigint) as row',
      [userId, amount]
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

beforeAll(async () => {
  db = new PGlite();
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
  for (const id of AUTH_USER_IDS) {
    await db.query('insert into auth.users(id) values ($1) on conflict do nothing', [id]);
  }
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe('workspace_quotas migration — inventory, RLS, grants and metadata', () => {
  it('applies cleanly as the 22nd migration after all 21 earlier migrations in filename order', () => {
    const files = migrationFiles();
    expect(files).toHaveLength(22);
    expect(files[20]).toBe('20261221000000_account_entitlements.sql');
    expect(files[21]).toBe('20261222000000_workspace_quotas.sql');
    for (const f of files) expect(f).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);
  });

  it('enables RLS on workspace_quotas with zero policies', async () => {
    const rls = await db.query<{ relrowsecurity: boolean }>(
      "select relrowsecurity from pg_class where oid = 'public.workspace_quotas'::regclass"
    );
    expect(rls.rows).toEqual([{ relrowsecurity: true }]);

    const policies = await db.query<{ n: number }>(
      "select count(*)::int as n from pg_policies where schemaname = 'public' and tablename = 'workspace_quotas'"
    );
    expect(policies.rows[0]!.n).toBe(0);
  });

  it('gives anon, authenticated and PUBLIC no direct table privileges despite hostile defaults', async () => {
    for (const role of ['anon', 'authenticated']) {
      for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) {
        const res = await db.query<{ ok: boolean }>(
          'select has_table_privilege($1, $2, $3) as ok',
          [role, 'public.workspace_quotas', privilege]
        );
        expect(res.rows[0]!.ok, `${role} must not have ${privilege}`).toBe(false);
      }
    }
    const publicGrants = await db.query<{ n: number }>(
      `select count(*)::int as n
         from pg_class c,
              lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
        where c.oid = 'public.workspace_quotas'::regclass and a.grantee = 0`
    );
    expect(publicGrants.rows[0]!.n).toBe(0);
  });

  it('grants service_role SELECT, INSERT and UPDATE on the table only — never DELETE', async () => {
    const res = await db.query<{ privilege: string; ok: boolean }>(
      `select p.privilege, has_table_privilege('service_role', 'public.workspace_quotas', p.privilege) as ok
         from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) as p(privilege)
        order by p.privilege`
    );
    const map = Object.fromEntries(res.rows.map((r) => [r.privilege, r.ok]));
    expect(map).toEqual({ DELETE: false, INSERT: true, SELECT: true, UPDATE: true });
  });

  it('has the exact approved five columns, bigint counters, PK on user_id and FK CASCADE to auth.users', async () => {
    const cols = await db.query<{
      column_name: string;
      data_type: string;
      is_nullable: string;
      column_default: string | null;
    }>(
      `select column_name, data_type, is_nullable, column_default
         from information_schema.columns
        where table_schema = 'public' and table_name = 'workspace_quotas'
        order by ordinal_position`
    );
    expect(cols.rows.map((c) => c.column_name)).toEqual([
      'user_id',
      'quota_limit',
      'consumed_units',
      'created_at',
      'updated_at',
    ]);
    expect(cols.rows.map((c) => c.data_type)).toEqual([
      'uuid',
      'bigint',
      'bigint',
      'timestamp with time zone',
      'timestamp with time zone',
    ]);
    for (const c of cols.rows) expect(c.is_nullable).toBe('NO');
    expect(cols.rows[2]!.column_default).toBe('0');

    const constraints = await db.query<{ contype: string; def: string; confdeltype: string }>(
      `select con.contype as contype, pg_get_constraintdef(con.oid) as def, con.confdeltype
         from pg_constraint con
        where con.conrelid = 'public.workspace_quotas'::regclass
          and con.contype in ('p', 'f')`
    );
    const pk = constraints.rows.find((c) => c.contype === 'p');
    const fk = constraints.rows.find((c) => c.contype === 'f');
    expect(pk?.def).toContain('PRIMARY KEY (user_id)');
    expect(fk?.def).toContain('REFERENCES auth.users(id)');
    expect(fk?.def).toContain('ON DELETE CASCADE');
    expect(fk?.confdeltype).toBe('c');
  });

  it('keeps consume_workspace_quota invoker-only, pins search_path, has one overload and EXECUTE for service_role only', async () => {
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
      "select count(*)::int as n from pg_proc where pronamespace = 'public'::regnamespace and proname = 'consume_workspace_quota'"
    );
    expect(overloads.rows[0]!.n).toBe(1);
  });

  it('denies anon and authenticated at runtime on direct table reads/writes and on RPC with SQLSTATE 42501', async () => {
    await provisionQuota(USER_DENIAL, 40);
    for (const role of ['anon', 'authenticated']) {
      const tableSelect = await captureCode(
        db.transaction(async (tx) => {
          await tx.exec(`set local role ${role}`);
          return tx.query('select * from public.workspace_quotas');
        })
      );
      expect(tableSelect, `${role} direct SELECT`).toBe('42501');

      const tableInsert = await captureCode(
        db.transaction(async (tx) => {
          await tx.exec(`set local role ${role}`);
          return tx.query(
            'insert into public.workspace_quotas (user_id, quota_limit) values ($1::uuid, 10)',
            [USER_INDEP]
          );
        })
      );
      expect(tableInsert, `${role} direct INSERT`).toBe('42501');

      const tableUpdate = await captureCode(
        db.transaction(async (tx) => {
          await tx.exec(`set local role ${role}`);
          return tx.query('update public.workspace_quotas set quota_limit = 999');
        })
      );
      expect(tableUpdate, `${role} direct UPDATE`).toBe('42501');

      const tableDelete = await captureCode(
        db.transaction(async (tx) => {
          await tx.exec(`set local role ${role}`);
          return tx.query('delete from public.workspace_quotas');
        })
      );
      expect(tableDelete, `${role} direct DELETE`).toBe('42501');

      const rpcCode = await captureCode(callConsume(USER_DENIAL, 1, role));
      expect(rpcCode, `${role} RPC consume_workspace_quota`).toBe('42501');
    }
    expect((await readQuota(USER_DENIAL))!.consumed_units).toBe(0);
  });
});

describe('consume_workspace_quota — accounting, error contract and invariants', () => {
  it('is independent of account_entitlements and deducts atomically when called by service_role', async () => {
    const entitlementCount = await db.query<{ n: number }>(
      'select count(*)::int as n from public.account_entitlements where user_id = $1::uuid',
      [USER_INDEP]
    );
    expect(entitlementCount.rows[0]!.n).toBe(0);

    await provisionQuota(USER_INDEP, 50);
    const row = await callConsume(USER_INDEP, 20);
    expect(row.user_id).toBe(USER_INDEP);
    expect(row.quota_limit).toBe(50);
    expect(row.consumed_units).toBe(20);
    expect((await readQuota(USER_INDEP))!.consumed_units).toBe(20);
  });

  it('allows consumption up to the exact ceiling and rejects the unit beyond it', async () => {
    await provisionQuota(USER_SEQ, 100);
    expect((await callConsume(USER_SEQ, 30)).consumed_units).toBe(30);
    expect((await callConsume(USER_SEQ, 70)).consumed_units).toBe(100);
    expect(await captureCode(callConsume(USER_SEQ, 1))).toBe('P0010');
    expect((await readQuota(USER_SEQ))!.consumed_units).toBe(100);
  });

  it('raises P0010 quota-exceeded before any write and leaves consumed_units and updated_at unchanged', async () => {
    await provisionQuota(USER_EXCEED, 10);
    await callConsume(USER_EXCEED, 8);
    const before = (await readQuota(USER_EXCEED))!;

    const code = await captureCode(callConsume(USER_EXCEED, 3));
    expect(code).toBe('P0010');

    const after = (await readQuota(USER_EXCEED))!;
    expect(after.consumed_units).toBe(8);
    expect(after.updated_at).toEqual(before.updated_at);
  });

  it('rejects bigint-maximum amounts with P0010 rather than numeric overflow 22003', async () => {
    await provisionQuota(USER_OVERFLOW, 100);
    await callConsume(USER_OVERFLOW, 40);
    expect(await captureCode(callConsume(USER_OVERFLOW, '9223372036854775807'))).toBe('P0010');
    expect((await readQuota(USER_OVERFLOW))!.consumed_units).toBe(40);
  });

  it('honours quota_limit = 0 as zero allowance for positive consumption', async () => {
    await provisionQuota(USER_ZERO, 0);
    expect(await captureCode(callConsume(USER_ZERO, 1))).toBe('P0010');
    expect((await readQuota(USER_ZERO))!.consumed_units).toBe(0);
  });

  it('raises SQLSTATE 22023 on null user, null amount or non-positive amounts without state change', async () => {
    await provisionQuota(USER_INVALID, 20);
    await callConsume(USER_INVALID, 6);

    expect(await captureCode(callConsume(null, 5))).toBe('22023');
    expect(await captureCode(callConsume(USER_INVALID, null))).toBe('22023');
    expect(await captureCode(callConsume(USER_INVALID, 0))).toBe('22023');
    expect(await captureCode(callConsume(USER_INVALID, -3))).toBe('22023');
    expect((await readQuota(USER_INVALID))!.consumed_units).toBe(6);
  });

  it('raises P0011 quota-not-configured for an existing auth user with no quota row and inserts nothing', async () => {
    expect(await readQuota(USER_NO_ROW)).toBeUndefined();
    expect(await captureCode(callConsume(USER_NO_ROW, 1))).toBe('P0011');
    expect(await readQuota(USER_NO_ROW)).toBeUndefined();
  });

  it('raises native FK violation SQLSTATE 23503 when provisioning a user_id absent from auth.users', async () => {
    expect(await captureCode(provisionQuota(MISSING_AUTH_USER, 10))).toBe('23503');
    expect(await readQuota(MISSING_AUTH_USER)).toBeUndefined();
  });

  it('enforces CHECK constraints (limit >= 0, consumed >= 0, consumed <= limit) with SQLSTATE 23514', async () => {
    expect(await captureCode(provisionQuota('a1000009-0000-4000-8000-000000000009', -1))).toBe('23514');
    expect(
      await captureCode(provisionQuota('a1000010-0000-4000-8000-000000000010', 10, -1))
    ).toBe('23514');
    expect(
      await captureCode(provisionQuota('a1000011-0000-4000-8000-000000000011', 10, 11))
    ).toBe('23514');

    await provisionQuota(USER_CHECKS_UPD, 20, 10);
    const lowerCapCode = await captureCode(
      db.transaction(async (tx) => {
        await tx.exec('set local role service_role');
        return tx.query(
          'update public.workspace_quotas set quota_limit = 5 where user_id = $1::uuid',
          [USER_CHECKS_UPD]
        );
      })
    );
    expect(lowerCapCode).toBe('23514');
    const row = (await readQuota(USER_CHECKS_UPD))!;
    expect(row.quota_limit).toBe(20);
    expect(row.consumed_units).toBe(10);
  });

  it('rejects service_role DELETE (42501) yet cascades quota removal when the auth user is deleted', async () => {
    await provisionQuota(USER_CASCADE, 25);
    const deleteCode = await captureCode(
      db.transaction(async (tx) => {
        await tx.exec('set local role service_role');
        return tx.query('delete from public.workspace_quotas where user_id = $1::uuid', [
          USER_CASCADE,
        ]);
      })
    );
    expect(deleteCode).toBe('42501');
    expect(await readQuota(USER_CASCADE)).toBeDefined();

    await db.query('delete from auth.users where id = $1::uuid', [USER_CASCADE]);
    expect(await readQuota(USER_CASCADE)).toBeUndefined();
  });

  it('holds the per-account advisory lock during consume and releases it on both COMMIT and error ROLLBACK', async () => {
    await provisionQuota(USER_LOCK_OK, 50);
    await provisionQuota(USER_LOCK_FAIL, 50);
    expect(await advisoryLockCount()).toBe(0);

    const locksInsideTx = await db.transaction(async (tx) => {
      await tx.exec('set local role service_role');
      await tx.query('select public.consume_workspace_quota($1::uuid, $2::bigint)', [
        USER_LOCK_OK,
        10,
      ]);
      const locks = await tx.query<{ n: number }>(
        "select count(*)::int as n from pg_locks where locktype = 'advisory' and granted"
      );
      return locks.rows[0]!.n;
    });
    expect(locksInsideTx).toBeGreaterThanOrEqual(1);
    expect(await advisoryLockCount()).toBe(0);

    expect(await captureCode(callConsume(USER_LOCK_FAIL, 100))).toBe('P0010');
    expect(await advisoryLockCount()).toBe(0);
    expect((await readQuota(USER_LOCK_FAIL))!.consumed_units).toBe(0);
  });
});
