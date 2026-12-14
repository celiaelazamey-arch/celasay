import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * طابور الوضع غير المتصل على PostgreSQL حقيقي (PGlite) وبسلسلة الترحيلات
 * الكاملة — لا محاكاة: السحب الذرّي، سقف المحاولات، قيد التكرار، والحذف.
 */
const USER_A = '33333333-3333-4333-8333-333333333333';
const USER_B = '44444444-4444-4444-8444-444444444444';
let db: PGlite;

interface Row {
  id: string;
  user_id: string;
  status: string;
  attempts: number;
  max_attempts: number;
}

async function enqueue(userId: string, key: string) {
  await db.query(
    `insert into public.offline_agent_queue(user_id, idempotency_key, payload)
     values ($1, $2, '{"prompt":"اختبار","lang":"ar","mode":"agent","modelId":"auto"}'::jsonb)`,
    [userId, key]
  );
}

async function claim(limit = 3, userId: string | null = null): Promise<Row[]> {
  const res = await db.query<Row>('select * from public.claim_offline_jobs($1, $2)', [limit, userId]);
  return res.rows;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(
    'create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users (id uuid primary key);'
  );
  for (const name of readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${name}`, 'utf8'));
  }
  await db.query('insert into auth.users(id) values ($1), ($2)', [USER_A, USER_B]);
});

afterAll(async () => {
  await db.close();
});

describe('claim_offline_jobs — سحب ذرّي بحدود', () => {
  it('يسحب بحدّ الطلب ويحوّل الحالة إلى processing مع زيادة المحاولات', async () => {
    for (let i = 0; i < 4; i++) await enqueue(USER_A, `key-user-a-000${i}`);

    const first = await claim(2);
    expect(first).toHaveLength(2);
    expect(first.every((r) => r.status === 'processing' && r.attempts === 1)).toBe(true);
    expect(first.every((r) => r.max_attempts === 3)).toBe(true);

    // الدفعة الثانية لا تعيد ما سُحب بالفعل:
    const second = await claim(2);
    expect(second).toHaveLength(2);
    const ids = new Set([...first, ...second].map((r) => r.id));
    expect(ids.size).toBe(4);
    expect(await claim(2)).toHaveLength(0);
  });

  it('يحترم حصر المستخدم (تصريف مهام مستخدم واحد)', async () => {
    await enqueue(USER_B, 'key-user-b-0001');
    const mine = await claim(5, USER_B);
    expect(mine).toHaveLength(1);
    expect(mine[0].user_id).toBe(USER_B);
    expect(await claim(5, USER_B)).toHaveLength(0);
  });
});

describe('قيود السلامة في الجدول', () => {
  it('يمنع تكرار نفس (user_id, idempotency_key)', async () => {
    await expect(enqueue(USER_B, 'key-user-b-0001')).rejects.toThrow();
  });

  it('يرفض حالة غير معروفة أو سقف محاولات خارج النطاق', async () => {
    await expect(
      db.query(
        `insert into public.offline_agent_queue(user_id, idempotency_key, payload, status)
         values ($1, 'key-user-b-0002', '{}'::jsonb, 'unknown')`,
        [USER_B]
      )
    ).rejects.toThrow();
    await expect(
      db.query(
        `insert into public.offline_agent_queue(user_id, idempotency_key, payload, max_attempts)
         values ($1, 'key-user-b-0003', '{}'::jsonb, 11)`,
        [USER_B]
      )
    ).rejects.toThrow();
  });

  it('يخدمه فهرس (status, created_at)', async () => {
    const idx = await db.query<{ indexname: string }>(
      "select indexname from pg_indexes where tablename = 'offline_agent_queue'"
    );
    const names = idx.rows.map((r) => r.indexname);
    expect(names).toContain('offline_agent_queue_status_created_idx');
    expect(names).toContain('offline_agent_queue_user_created_idx');
  });
});

describe('إعادة المهام المعلّقة وسقف المحاولات', () => {
  it('requeue_stale_offline_jobs يعيد processing القديمة فقط ويوسم المستنفدة', async () => {
    await db.exec("update public.offline_agent_queue set updated_at = now() - interval '2 hours'");

    const changed = await db.query<{ n: number }>('select public.requeue_stale_offline_jobs(600) n');
    expect(changed.rows[0].n).toBeGreaterThan(0);

    const rows = await db.query<Row>('select * from public.offline_agent_queue');
    // محاولة واحدة فقط حتى الآن ⟵ تعود للطابور (queued):
    expect(rows.rows.every((r) => r.attempts < r.max_attempts ? r.status === 'queued' : r.status === 'failed')).toBe(true);
  });

  it('لا يُسحب أكثر من سقف المحاولات', async () => {
    await db.exec("update public.offline_agent_queue set attempts = max_attempts, status = 'queued'");
    expect(await claim(10)).toHaveLength(0);
  });
});

describe('الحذف الكامل للبيانات', () => {
  it('purge_user_data يحذف مهام المستخدم ويبقي مهام غيره، بنفس عقد الإرجاع', async () => {
    await db.exec('begin');
    await db.exec("insert into auth.users(id) values ('55555555-5555-4555-8555-555555555555')");
    await enqueue('55555555-5555-4555-8555-555555555555', 'key-user-c-0001');

    const result = await db.query<{ r: Record<string, number> }>(
      'select public.purge_user_data($1) r',
      ['55555555-5555-4555-8555-555555555555']
    );
    expect(Object.keys(result.rows[0].r).sort()).toEqual([
      'deletedConnectors',
      'deletedIdempotencyRows',
      'deletedSessions',
    ]);

    const left = await db.query<{ n: number }>(
      "select count(*)::int n from public.offline_agent_queue where user_id = '55555555-5555-4555-8555-555555555555'"
    );
    expect(left.rows[0].n).toBe(0);
    await db.exec('rollback');
  });
});

describe('agent_spend_ledger — دفتر الإنفاق (ترحيل 20261216)', () => {
  it('يقبل قيود الأنواع الثلاثة ويقرأها', async () => {
    await db.exec('begin');
    for (const kind of ['reserved', 'settled', 'failed']) {
      await db.query(
        'insert into public.agent_spend_ledger(user_id, kind, units, estimated_units, cap_units, mode, day, basis) values ($1, $2, $3, $4, $5, $6, $7, $8)',
        [USER_A, kind, kind === 'failed' ? 0 : 12, 12, 200, 'agent', '2026-12-13', 'test'],
      );
    }
    const rows = await db.query<{ kind: string; units: number }>(
      'select kind, units from public.agent_spend_ledger where user_id = $1 order by kind',
      [USER_A],
    );
    expect(rows.rows.map((r) => r.kind).sort()).toEqual(['failed', 'reserved', 'settled']);
    await db.exec('rollback');
  });

  it('يرفض نوعًا مجهولًا ووحدات سالبة بقيد صريح', async () => {
    await expect(
      db.query(
        'insert into public.agent_spend_ledger(user_id, kind, units) values ($1, $2, $3)',
        [USER_A, 'burned', 1],
      ),
    ).rejects.toThrow();
    await expect(
      db.query(
        'insert into public.agent_spend_ledger(user_id, kind, units) values ($1, $2, $3)',
        [USER_A, 'settled', -5],
      ),
    ).rejects.toThrow();
  });

  it('مرفوض افتراضيًا: لا امتياز لعام ولا لـ authenticated', async () => {
    const priv = await db.query<{ p: boolean }>(
      "select has_table_privilege('authenticated', 'public.agent_spend_ledger', 'SELECT') p",
    );
    expect(priv.rows[0].p).toBe(false);
    const rls = await db.query<{ enabled: boolean }>(
      "select relrowsecurity enabled from pg_class where oid = 'public.agent_spend_ledger'::regclass",
    );
    expect(rls.rows[0].enabled).toBe(true);
  });
});
