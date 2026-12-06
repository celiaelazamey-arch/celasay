import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * سياسة الاحتفاظ: تُقاس على Postgres حقيقي (PGlite) بمخطط المستودع كاملًا،
 * لا على محاكاة. كل تأكيد هنا يقابل ادعاءً في docs/DATA-RETENTION.md.
 *
 * ما لا يُغطّيه هذا الملف: **الجدولة**. لا شيء هنا يثبت أن الحذف يحدث تلقائيًا
 * في المشروع الحي — الدالة موجودة، والمؤقّت غير مُفعَّل (حد موثّق صراحةً).
 */

const MIGRATIONS = [
  '20261203000000_init_schema.sql',
  '20261203000001_add_user_id_auth.sql',
  '20261204000000_atomic_session_sync.sql',
  '20261205000000_message_ordering.sql',
  '20261206000000_user_connectors.sql',
  '20261206000001_revoke_user_connectors_seq_privs.sql',
  '20261206000002_revoke_workspace_files_seq_privs.sql',
  '20261207000000_claim_idempotency.sql',
  '20261208000000_retention.sql',
];

let db: PGlite;
const ownerA = 'owner-token-aaaaaaaa-1111';
const ownerB = 'owner-token-bbbbbbbb-2222';

type PurgeResult = {
  deletedSessions: number;
  deletedMessages: number;
  deletedFiles: number;
  deletedIdempotencyRows: number;
  sessionCutoffDays: number;
  idempotencyCutoffHours: number;
};

async function purge(days?: number, hours?: number): Promise<PurgeResult> {
  const sql =
    days === undefined
      ? 'select public.purge_expired_data() as r'
      : hours === undefined
        ? 'select public.purge_expired_data($1) as r'
        : 'select public.purge_expired_data($1, $2) as r';
  const params = days === undefined ? [] : hours === undefined ? [days] : [days, hours];
  const res = await db.query<{ r: PurgeResult }>(sql, params);
  return res.rows[0].r;
}

async function purgeOwner(token: string): Promise<Omit<PurgeResult, 'deletedIdempotencyRows' | 'sessionCutoffDays' | 'idempotencyCutoffHours'>> {
  const res = await db.query<{ r: never }>('select public.purge_owner_data($1) as r', [token]);
  return res.rows[0].r;
}

async function seedSession(id: string, owner: string, ageDays: number): Promise<void> {
  await db.query(
    `insert into public.agent_sessions (id, title, mode, model_id, repo, branch, owner_token, created_at, updated_at)
     values ($1, 'title', 'agent', 'm', 'r', 'b', $2, now() - make_interval(days => $3), now() - make_interval(days => $3))`,
    [id, owner, ageDays]
  );
  await db.query(
    `insert into public.agent_messages (id, session_id, role, content, position)
     values ($1, $2, 'user', 'hello', 1)`,
    [`msg-${id}`, id]
  );
  await db.query(
    `insert into public.workspace_files (session_id, path, language, content)
     values ($1, 'index.html', 'html', '<html></html>')`,
    [id]
  );
}

const count = async (table: string, where = 'true'): Promise<number> => {
  const res = await db.query<{ n: number }>(`select count(*)::int as n from public.${table} where ${where}`);
  return res.rows[0].n;
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(
    'create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users (id uuid primary key);'
  );
  for (const file of MIGRATIONS) {
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
  }
});

afterAll(async () => {
  await db.close();
});

describe('retention policy (measured on Postgres)', () => {
  it('purges only sessions past the cutoff and cascades to messages and files', async () => {
    await seedSession('old-a', ownerA, 120);
    await seedSession('fresh-a', ownerA, 3);
    await seedSession('old-b', ownerB, 200);

    const result = await purge();

    expect(result).toMatchObject({
      deletedSessions: 2,
      deletedMessages: 2,
      deletedFiles: 2,
      sessionCutoffDays: 90,
      idempotencyCutoffHours: 24,
    });
    expect(await count('agent_sessions')).toBe(1);
    expect(await count('agent_sessions', "id = 'fresh-a'")).toBe(1);
    expect(await count('agent_messages')).toBe(1);
    expect(await count('workspace_files')).toBe(1);
  });

  it('is idempotent: a second run deletes nothing and still reports the cutoffs', async () => {
    const again = await purge();
    expect(again).toMatchObject({ deletedSessions: 0, deletedMessages: 0, deletedFiles: 0, deletedIdempotencyRows: 0 });
  });

  it('honours an explicit shorter window without touching newer rows', async () => {
    await seedSession('ten-days', ownerA, 10);
    const result = await purge(30);
    expect(result.deletedSessions).toBe(0);

    const tighter = await purge(5);
    expect(tighter).toMatchObject({ deletedSessions: 1, deletedMessages: 1, deletedFiles: 1 });
    expect(await count('agent_sessions')).toBe(1);
  });

  it('drops stale idempotency rows and keeps recent ones', async () => {
    const userId = '00000000-0000-4000-8000-000000000009';
    await db.query('insert into auth.users (id) values ($1) on conflict do nothing', [userId]);
    const insert = `insert into public.session_op_idempotency
      (user_id, idempotency_key, action, payload_fingerprint, result, created_at)
      values ($1, $2, 'claim', 'fp', '{}'::jsonb, now() - make_interval(hours => $3))`;
    await db.query(insert, [userId, 'stale-key-0001', 48]);
    await db.query(insert, [userId, 'fresh-key-0001', 2]);

    const result = await purge();
    expect(result.deletedIdempotencyRows).toBe(1);
    expect(await count('session_op_idempotency')).toBe(1);
    expect(await count('session_op_idempotency', "idempotency_key = 'fresh-key-0001'")).toBe(1);
  });

  it('rejects nonsense windows instead of deleting on a guess', async () => {
    await expect(purge(0)).rejects.toThrow('invalid-session-days');
    await expect(purge(5000)).rejects.toThrow('invalid-session-days');
    await expect(purge(90, 0)).rejects.toThrow('invalid-idempotency-hours');
    await expect(purge(90, 99999)).rejects.toThrow('invalid-idempotency-hours');
    expect(await count('agent_sessions')).toBe(1);
  });

  it('lets an owner erase their own data immediately, and only theirs', async () => {
    await seedSession('erase-a', ownerA, 1);
    await seedSession('keep-b', ownerB, 1);

    const result = await purgeOwner(ownerA);
    expect(result).toEqual({ deletedSessions: 2, deletedMessages: 2, deletedFiles: 2 });
    expect(await count('agent_sessions', `owner_token = '${ownerA}'`)).toBe(0);
    expect(await count('agent_sessions', `owner_token = '${ownerB}'`)).toBe(1);

    const nothing = await purgeOwner('owner-token-never-existed');
    expect(nothing).toEqual({ deletedSessions: 0, deletedMessages: 0, deletedFiles: 0 });
  });

  it('refuses a short or empty owner token', async () => {
    await expect(purgeOwner('')).rejects.toThrow('invalid-owner-token');
    await expect(purgeOwner('short')).rejects.toThrow('invalid-owner-token');
  });

  it('grants execution to the service role only', async () => {
    const res = await db.query<{ anon_purge: boolean; anon_owner: boolean; svc_purge: boolean; svc_owner: boolean }>(
      `select
         has_function_privilege('anon', 'public.purge_expired_data(int, int)', 'execute') as anon_purge,
         has_function_privilege('anon', 'public.purge_owner_data(text)', 'execute') as anon_owner,
         has_function_privilege('service_role', 'public.purge_expired_data(int, int)', 'execute') as svc_purge,
         has_function_privilege('service_role', 'public.purge_owner_data(text)', 'execute') as svc_owner`
    );
    expect(res.rows[0]).toEqual({ anon_purge: false, anon_owner: false, svc_purge: true, svc_owner: true });
  });
});
