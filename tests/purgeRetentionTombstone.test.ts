import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const OWNER_A = 'owner-token-A-123456';
const CONTENT_TABLES = [
  'agent_sessions',
  'agent_messages',
  'workspace_files',
  'user_connectors',
  'session_op_idempotency',
  'response_cache',
  'offline_agent_queue',
  'drive_file_index',
] as const;
const RETAINED_TABLES = [
  'account_entitlements',
  'workspace_quotas',
  'workspace_quota_reservations',
] as const;

let db: PGlite | null = null;

async function freshDatabase(through?: string): Promise<PGlite> {
  const database = new PGlite();
  await database.exec(
    'create role anon; create role authenticated; create role service_role; ' +
      'create schema auth; create table auth.users (id uuid primary key);'
  );
  const files = readdirSync('supabase/migrations').filter((file) => file.endsWith('.sql')).sort();
  for (const file of files) {
    if (through && file > through) break;
    await database.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
  }
  return database;
}

async function useDatabase(through?: string): Promise<PGlite> {
  db = await freshDatabase(through);
  return db;
}

afterEach(async () => {
  await db?.close();
  db = null;
});

async function seedAccount(database: PGlite, userId: string): Promise<void> {
  await database.query('insert into auth.users(id) values ($1)', [userId]);
  await database.query('insert into public.account_entitlements(user_id) values ($1)', [userId]);
  await database.query(
    'insert into public.workspace_quotas(user_id, quota_limit, consumed_units) values ($1, 20, 3)',
    [userId]
  );
  await database.query(
    'insert into public.workspace_quota_reservations(request_id, user_id, amount) values (gen_random_uuid(), $1, 2)',
    [userId]
  );
}

async function seedSession(database: PGlite, userId: string, sessionId: string, ageDays = 0): Promise<void> {
  await database.query(
    `insert into public.agent_sessions
      (id, title, mode, model_id, repo, branch, owner_token, user_id, created_at, updated_at)
     values ($1, 'title', 'agent', 'auto', 'r', 'main', $2, $3,
             now() - make_interval(days => $4), now() - make_interval(days => $4))`,
    [sessionId, OWNER_A, userId, ageDays]
  );
  await database.query(
    "insert into public.agent_messages(id, session_id, role, content) values ($1, $2, 'user', 'content')",
    [`message-${sessionId}`, sessionId]
  );
  await database.query(
    "insert into public.workspace_files(session_id, path, content) values ($1, 'index.html', 'content')",
    [sessionId]
  );
  await database.query(
    `insert into public.user_connectors(user_id, provider, encrypted_refresh_token, updated_at)
     values ($1, $2, 'encrypted', now() - make_interval(days => $3))`,
    [userId, `github-${sessionId}`, ageDays]
  );
  await database.query(
    `insert into public.session_op_idempotency
      (user_id, idempotency_key, action, payload_fingerprint, result, created_at)
     values ($1, $2, 'claim', 'fingerprint', '{}', now() - make_interval(hours => $3))`,
    [userId, `idempotency-${sessionId}-123`, ageDays * 24]
  );
  await database.query(
    `insert into public.offline_agent_queue(user_id, idempotency_key, payload, updated_at)
     values ($1, $2, '{}', now() - make_interval(days => $3))`,
    [userId, `queue-${sessionId}-123`, ageDays]
  );
}

async function createVectorTableDoubles(database: PGlite): Promise<void> {
  // PGlite intentionally has no pgvector. These minimal relations exercise the
  // same user_id/time columns used by purge without pretending vector search ran.
  await database.exec(`
    create table public.response_cache (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null,
      created_at timestamptz not null default now()
    );
    create table public.drive_file_index (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null,
      updated_at timestamptz not null default now()
    );
  `);
}

async function count(database: PGlite, table: string, userId: string): Promise<number> {
  const result = await database.query<{ n: number }>(
    `select count(*)::int as n from public.${table} where user_id = $1`,
    [userId]
  );
  return result.rows[0].n;
}

async function countSessionContent(
  database: PGlite,
  table: 'agent_messages' | 'workspace_files',
  userId: string
): Promise<number> {
  const result = await database.query<{ n: number }>(
    `select count(*)::int as n from public.${table} c
      join public.agent_sessions s on s.id = c.session_id where s.user_id = $1`,
    [userId]
  );
  return result.rows[0].n;
}

async function sync(
  database: PGlite,
  userId: string | null,
  sessionId: string,
  action = 'sync'
): Promise<Record<string, unknown>> {
  const result = await database.query<{ result: Record<string, unknown> }>(
    `select public.sync_owned_session(
       $1::text, $2::uuid, $3::text,
       jsonb_build_object('id', $4::text, 'title', 'resurrected', 'mode', 'agent',
                          'model_id', 'auto', 'repo', 'r', 'branch', 'main'),
       '[]'::jsonb, '[]'::jsonb, false
     ) as result`,
    [action, userId, OWNER_A, sessionId]
  );
  return result.rows[0].result;
}

describe('PR4 purge retention and tombstone regressions', () => {
  it('previews and executes every content table while retaining account governance rows', async () => {
    const database = await useDatabase();
    await createVectorTableDoubles(database);
    await seedAccount(database, USER_A);
    await seedAccount(database, USER_B);
    await seedSession(database, USER_A, 'full-purge-session');
    await seedSession(database, USER_B, 'other-user-session');
    await database.query(
      "insert into public.response_cache(user_id) values ($1)",
      [USER_A]
    );
    await database.query(
      "insert into public.drive_file_index(user_id) values ($1)",
      [USER_A]
    );

    const previewResult = await database.query<{ preview: {
      counts: Record<string, number>;
      targets: string[];
      coverage: { complete: boolean; content: Array<{ table: string }>; retained_account_data: Array<{ table: string; rows: number }> };
    } }>('select public.preview_user_data($1::uuid) as preview', [USER_A]);
    const preview = previewResult.rows[0].preview;
    expect(preview.coverage.complete).toBe(true);
    expect(preview.coverage.content.map((entry) => entry.table).sort()).toEqual([...CONTENT_TABLES].sort());
    expect(preview.coverage.retained_account_data.map((entry) => entry.table).sort()).toEqual([...RETAINED_TABLES].sort());
    expect(preview.coverage.retained_account_data.every((entry) => entry.rows === 1)).toBe(true);
    expect(preview.counts.totalTargets).toBe(8);
    expect(preview.targets.some((target) => target.startsWith('drive-file:'))).toBe(true);

    const executed = await database.query<{ result: {
      status: string;
      executed: boolean;
      coverage: { complete: boolean };
    } }>(
      'select public.execute_previewed_purge($1::uuid, $2::jsonb) as result',
      [USER_A, JSON.stringify(preview.targets)]
    );
    expect(executed.rows[0].result).toMatchObject({ status: 'verified', executed: true });
    expect(executed.rows[0].result.coverage.complete).toBe(true);

    for (const table of ['agent_sessions', 'user_connectors', 'session_op_idempotency', 'response_cache', 'offline_agent_queue', 'drive_file_index']) {
      expect(await count(database, table, USER_A), table).toBe(0);
    }
    expect(await countSessionContent(database, 'agent_messages', USER_A)).toBe(0);
    expect(await countSessionContent(database, 'workspace_files', USER_A)).toBe(0);
    expect(await count(database, 'agent_sessions', USER_B)).toBe(1);
    for (const table of RETAINED_TABLES) {
      expect(await count(database, table, USER_A), table).toBe(1);
    }
    expect((await database.query<{ n: number }>(
      'select count(*)::int as n from public.purge_tombstones where user_id = $1 and session_id = $2',
      [USER_A, 'full-purge-session']
    )).rows[0].n).toBe(1);

    await expect(sync(database, USER_A, 'full-purge-session')).resolves.toEqual({ ok: false, error: 'purged' });
    // The legacy owner-token path has no user_id; it must not bypass the tombstone.
    await expect(sync(database, null, 'full-purge-session')).resolves.toEqual({ ok: false, error: 'purged' });
    expect(await count(database, 'agent_sessions', USER_A)).toBe(0);
  });

  it('applies the same content scope and tombstones to expired retention', async () => {
    const database = await useDatabase();
    await createVectorTableDoubles(database);
    await seedAccount(database, USER_A);
    await seedSession(database, USER_A, 'expired-session', 10);
    await seedSession(database, USER_A, 'fresh-session', 0);
    await database.query("insert into public.response_cache(user_id, created_at) values ($1, now() - interval '10 days')", [USER_A]);
    await database.query("insert into public.drive_file_index(user_id, updated_at) values ($1, now() - interval '10 days')", [USER_A]);

    const result = await database.query<{ result: Record<string, number> }>(
      'select public.purge_expired_data(1, 1) as result'
    );
    expect(result.rows[0].result).toMatchObject({
      deletedSessions: 1,
      deletedMessages: 1,
      deletedFiles: 1,
      deletedIdempotencyRows: 1,
      deletedConnectors: 1,
      deletedResponseCacheRows: 1,
      deletedOfflineQueueRows: 1,
      deletedDriveFileRows: 1,
    });
    expect(await count(database, 'agent_sessions', USER_A)).toBe(1);
    expect((await database.query<{ id: string }>('select id from public.agent_sessions')).rows[0].id).toBe('fresh-session');
    for (const table of RETAINED_TABLES) expect(await count(database, table, USER_A)).toBe(1);
    await expect(sync(database, USER_A, 'expired-session')).resolves.toEqual({ ok: false, error: 'purged' });
  });

  it('fails closed when later account tables were not installed', async () => {
    const database = await useDatabase('20261214000000_purge_preview.sql');
    // Upgrade the older schema with PR4 without installing the later account
    // and Drive migrations.  This is the upgrade/backward-compatibility case.
    await database.exec(readFileSync('supabase/migrations/20261229000000_purge_retention_tombstone.sql', 'utf8'));
    await database.query('insert into auth.users(id) values ($1)', [USER_A]);
    await database.query("insert into public.agent_sessions(id, title, user_id) values ('old-schema-session', 'title', $1)", [USER_A]);

    const preview = await database.query<{ preview: {
      coverage: { complete: boolean; missing: string[] };
      targets: string[];
    } }>('select public.preview_user_data($1::uuid) as preview', [USER_A]);
    expect(preview.rows[0].preview.coverage.complete).toBe(false);
    expect(preview.rows[0].preview.coverage.missing).toEqual(expect.arrayContaining([...RETAINED_TABLES]));

    const executed = await database.query<{ result: { status: string; executed: boolean } }>(
      'select public.execute_previewed_purge($1::uuid, $2::jsonb) as result',
      [USER_A, JSON.stringify(preview.rows[0].preview.targets)]
    );
    expect(executed.rows[0].result).toMatchObject({ status: 'coverage-incomplete', executed: false });
    await expect(database.query('select public.purge_user_data($1::uuid)', [USER_A])).rejects.toThrow('purge-coverage-incomplete');
    expect((await database.query<{ n: number }>('select count(*)::int as n from public.agent_sessions')).rows[0].n).toBe(1);
  });

  it('keeps tombstone RLS deny-by-default and all purge RPCs service-role-only', async () => {
    const database = await useDatabase();
    const rls = await database.query<{ enabled: boolean; policies: number }>(`
      select c.relrowsecurity as enabled,
             (select count(*)::int from pg_policies p where p.schemaname = 'public' and p.tablename = 'purge_tombstones') as policies
        from pg_class c where c.oid = 'public.purge_tombstones'::regclass
    `);
    expect(rls.rows[0]).toEqual({ enabled: true, policies: 0 });
    const privileges = await database.query<Record<string, boolean>>(`
      select
        has_table_privilege('anon', 'public.purge_tombstones', 'SELECT') as anon_select,
        has_table_privilege('authenticated', 'public.purge_tombstones', 'INSERT') as authenticated_insert,
        has_table_privilege('service_role', 'public.purge_tombstones', 'SELECT') as service_select,
        has_table_privilege('service_role', 'public.purge_tombstones', 'INSERT') as service_insert,
        has_table_privilege('service_role', 'public.purge_tombstones', 'DELETE') as service_delete,
        has_function_privilege('anon', 'public.preview_user_data(uuid)', 'EXECUTE') as anon_preview,
        has_function_privilege('authenticated', 'public.execute_previewed_purge(uuid,jsonb)', 'EXECUTE') as authenticated_execute,
        has_function_privilege('service_role', 'public.purge_user_data(uuid)', 'EXECUTE') as service_purge,
        has_function_privilege('service_role', 'public.purge_expired_data(int,int)', 'EXECUTE') as service_retention,
        has_function_privilege('service_role', 'public.sync_owned_session(text,uuid,text,jsonb,jsonb,jsonb,boolean,text)', 'EXECUTE') as service_sync
    `);
    expect(privileges.rows[0]).toEqual({
      anon_select: false,
      authenticated_insert: false,
      service_select: true,
      service_insert: true,
      service_delete: false,
      anon_preview: false,
      authenticated_execute: false,
      service_purge: true,
      service_retention: true,
      service_sync: true,
    });
  });
});
