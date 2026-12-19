import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPreviewTargets } from '@/lib/purgeControl';

/**
 * preview_user_data على PostgreSQL فعلي ببيانات اصطناعية فقط. يثبت أن المعاينة
 * قراءة فقط، محصورة بالمستخدم، وتشمل الصفوف المتسلسلة والجداول الاختيارية، ثم
 * تصلح كتحقق مستقل بعد purge داخل transaction تُلغى في نهاية الاختبار.
 */
const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
let db: PGlite;

interface Preview {
  counts: {
    sessions: number;
    messages: number;
    files: number;
    connectors: number;
    idempotencyRows: number;
    responseCacheRows: number;
    offlineQueueRows: number;
    tasks: number;
    connectorPermissions: number;
    totalTargets: number;
  };
  targets: string[];
}

async function preview(userId: string): Promise<Preview> {
  const result = await db.query<{ value: Preview }>(
    'select public.preview_user_data($1::uuid) as value',
    [userId]
  );
  return result.rows[0].value;
}

async function seedUser(userId: string, suffix: string) {
  await db.query('insert into auth.users(id) values ($1)', [userId]);
  await db.query(
    `insert into public.agent_sessions(id, title, user_id)
     values ($1, 'synthetic', $2)`,
    [`session-${suffix}`, userId]
  );
  await db.query(
    `insert into public.agent_messages(id, session_id, role, content)
     values ($1, $2, 'user', 'synthetic')`,
    [`message-${suffix}`, `session-${suffix}`]
  );
  await db.query(
    `insert into public.workspace_files(session_id, path, content)
     values ($1, 'index.html', 'synthetic')`,
    [`session-${suffix}`]
  );
  await db.query(
    `insert into public.user_connectors(user_id, provider, encrypted_refresh_token)
     values ($1, $2, 'synthetic-encrypted')`,
    [userId, `provider-${suffix}`]
  );
  await db.query(
    `insert into public.session_op_idempotency
       (user_id, idempotency_key, action, payload_fingerprint, result)
     values ($1, $2, 'claim', 'fingerprint', '{}'::jsonb)`,
    [userId, `claim-key-${suffix}`]
  );
  await db.query(
    `insert into public.offline_agent_queue(user_id, idempotency_key, payload)
     values ($1, $2, '{"prompt":"synthetic"}'::jsonb)`,
    [userId, `queue-key-${suffix}`]
  );
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(
    'create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users (id uuid primary key);'
  );
  for (const name of readdirSync('supabase/migrations').filter((file) => file.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${name}`, 'utf8'));
  }
  await seedUser(USER_A, 'a');
  await seedUser(USER_B, 'b');
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe('preview_user_data migration', () => {
  it('يعرض النطاق الاصطناعي دون أي كتابة أو حذف', async () => {
    const before = await db.query<{ n: number }>(
      `select (select count(*) from public.agent_sessions)::int +
              (select count(*) from public.agent_messages)::int +
              (select count(*) from public.workspace_files)::int +
              (select count(*) from public.user_connectors)::int +
              (select count(*) from public.session_op_idempotency)::int +
              (select count(*) from public.offline_agent_queue)::int as n`
    );

    const value = await preview(USER_A);
    expect(value.counts).toEqual({
      sessions: 1,
      messages: 1,
      files: 1,
      connectors: 1,
      idempotencyRows: 1,
      responseCacheRows: 0,
      offlineQueueRows: 1,
      tasks: 0,
      connectorPermissions: 0,
      totalTargets: 6,
    });
    expect(value.targets).toHaveLength(6);
    expect(value.targets).toContain('session:session-a');
    expect(value.targets).toContain('message:message-a');
    expect(value.targets).toContain('idempotency:claim-key-a');
    expect(value.targets.some((target) => target.includes('session-b'))).toBe(false);

    const after = await db.query<{ n: number }>(
      `select (select count(*) from public.agent_sessions)::int +
              (select count(*) from public.agent_messages)::int +
              (select count(*) from public.workspace_files)::int +
              (select count(*) from public.user_connectors)::int +
              (select count(*) from public.session_op_idempotency)::int +
              (select count(*) from public.offline_agent_queue)::int as n`
    );
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });

  it('يعزل المستخدمين: المعاينتان لا تشتركان في أي target', async () => {
    const a = await preview(USER_A);
    const b = await preview(USER_B);
    expect(a.counts.totalTargets).toBe(6);
    expect(b.counts.totalTargets).toBe(6);
    const aTargets = new Set(a.targets);
    expect(b.targets.every((target) => !aTargets.has(target))).toBe(true);
  });

  it('يرفض null ويقصر التنفيذ على service_role', async () => {
    await expect(db.query('select public.preview_user_data(null::uuid)')).rejects.toThrow('invalid-user-id');
    const grants = await db.query<{
      anon: boolean;
      authenticated: boolean;
      public_role: boolean;
      service: boolean;
    }>(`select
      has_function_privilege('anon','public.preview_user_data(uuid)','execute') anon,
      has_function_privilege('authenticated','public.preview_user_data(uuid)','execute') authenticated,
      has_function_privilege('public','public.preview_user_data(uuid)','execute') public_role,
      has_function_privilege('service_role','public.preview_user_data(uuid)','execute') service`);
    expect(grants.rows[0]).toEqual({
      anon: false,
      authenticated: false,
      public_role: false,
      service: true,
    });

    const executeGrants = await db.query<{ anon: boolean; authenticated: boolean; service: boolean }>(`select
      has_function_privilege('anon','public.execute_previewed_purge(uuid,jsonb)','execute') anon,
      has_function_privilege('authenticated','public.execute_previewed_purge(uuid,jsonb)','execute') authenticated,
      has_function_privilege('service_role','public.execute_previewed_purge(uuid,jsonb)','execute') service`);
    expect(executeGrants.rows[0]).toEqual({ anon: false, authenticated: false, service: true });
  });

  it('يرفض التنفيذ ذريًا إذا لم تطابق الأهداف المعاينة ولا يحذف شيئًا', async () => {
    await db.exec('begin');
    const before = await preview(USER_A);
    const result = await db.query<{ value: Record<string, unknown> }>(
      'select public.execute_previewed_purge($1::uuid, $2::jsonb) as value',
      [USER_A, JSON.stringify([...before.targets, 'session:unapproved'])]
    );
    expect(result.rows[0].value).toMatchObject({ status: 'preview-changed' });
    expect((await preview(USER_A)).counts.totalTargets).toBe(6);
    expect((await preview(USER_B)).counts.totalTargets).toBe(6);
    await db.exec('rollback');
  });

  it('includes tasks and approvals in the target set and removes only the approved user', async () => {
    await db.exec('begin');
    const task = '11111111-1111-4111-8111-111111111111';
    const otherTask = '22222222-2222-4222-8222-222222222222';
    await db.query('insert into public.tasks(id,user_id) values ($1,$2),($3,$4)', [task, USER_A, otherTask, USER_B]);
    await db.query("insert into public.connector_tool_permissions(user_id,provider,task_id,permission_level) values ($1,'google_drive',$2,'task_only'),($3,'google_drive',$4,'task_only')", [USER_A, task, USER_B, otherTask]);
    const before = await preview(USER_A);
    expect(before.counts).toMatchObject({ tasks: 1, connectorPermissions: 1, totalTargets: 8 });
    expect(before.targets).toContain(`task:${task}`);
    expect(before.targets.filter(x => x.startsWith('connector-approval:'))).toHaveLength(1);
    expect(hashPreviewTargets((await preview(USER_A)).targets)).toBe(hashPreviewTargets(before.targets));
    const result = await db.query<{ value: { status: string } }>('select public.execute_previewed_purge($1::uuid,$2::jsonb) value', [USER_A, JSON.stringify(before.targets)]);
    expect(result.rows[0].value.status).toBe('verified');
    expect((await preview(USER_A)).counts.totalTargets).toBe(0);
    expect((await preview(USER_B)).counts).toMatchObject({ tasks: 1, connectorPermissions: 1, totalTargets: 8 });
    await db.exec('rollback');
  });

  it.each(['task', 'approval'] as const)('rejects a stale preview after adding a %s', async (kind) => {
    await db.exec('begin');
    const task = '33333333-3333-4333-8333-333333333333';
    if (kind === 'approval') await db.query('insert into public.tasks(id,user_id) values ($1,$2)', [task, USER_A]);
    const before = await preview(USER_A);
    if (kind === 'task') await db.query('insert into public.tasks(id,user_id) values ($1,$2)', [task, USER_A]);
    else await db.query("insert into public.connector_tool_permissions(user_id,provider,task_id,permission_level) values ($1,'google_drive',$2,'task_only')", [USER_A, task]);
    expect(hashPreviewTargets((await preview(USER_A)).targets)).not.toBe(hashPreviewTargets(before.targets));
    const result = await db.query<{ value: { status: string } }>('select public.execute_previewed_purge($1::uuid,$2::jsonb) value', [USER_A, JSON.stringify(before.targets)]);
    expect(result.rows[0].value.status).toBe('preview-changed');
    expect((await preview(USER_A)).counts.totalTargets).toBe(before.counts.totalTargets + 1);
    await db.exec('rollback');
  });

  it('ينفذ النطاق المطابق ويتحقق منه داخل transaction دون خلط مستخدم آخر', async () => {
    await db.exec('begin');
    const before = await preview(USER_A);
    const result = await db.query<{ value: Record<string, unknown> }>(
      'select public.execute_previewed_purge($1::uuid, $2::jsonb) as value',
      [USER_A, JSON.stringify(before.targets)]
    );
    expect(result.rows[0].value).toMatchObject({
      status: 'verified',
      remaining: { totalTargets: 0 },
    });
    const after = await preview(USER_A);
    const other = await preview(USER_B);
    expect(after.counts.totalTargets).toBe(0);
    expect(after.targets).toEqual([]);
    expect(other.counts.totalTargets).toBe(6);
    await db.exec('rollback');
  });
});
