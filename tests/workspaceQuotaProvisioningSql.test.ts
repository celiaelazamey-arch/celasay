import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * G5 — بذر الحصص (`20261226000000_workspace_quota_provisioning.sql`) على محرّك
 * PostgreSQL حقيقي (PGlite)، بسلسلة الترحيلات كاملة كما تُطبَّق على الإنتاج.
 *
 * **لماذا هذا الملف:** الترحيل السابق كان يرفض `P0011` لكل حساب بلا صفّ مُهيّأ،
 * ولا شيء يُنشئ ذلك الصفّ. فكان إشعال الفرض يعني 503 للجميع. هذا الاختبار يُثبت
 * أن البذر يعمل، وأنه **خامل عند الوصول** (بلا صفّ سياسة = السلوك القديم حرفيًا).
 *
 * **حدود الصدق:**
 * - مُثبت هنا: الترحيل الـ24 يُطبَّق نظيفًا بعد الـ23 · `quota_policy` بلا سياسات
 *   RLS · رفض `anon`/`authenticated` بـ42501 على الجدول والدالة · بلا صفّ سياسة
 *   ⇒ `P0011` بلا أي كتابة · بصفّ سياسة ⇒ صفّ واحد للسقف المختار و`consumed_units`
 *   صفر · التكرار لا يُنشئ صفًّا ثانيًا ولا يمسّ عدّادًا قائمًا · `22023` لمعرّف
 *   فارغ و`23503` لمعرّف ليس مستخدمًا · **التسجيل في `auth.users` لا يُنشئ صفّ
 *   حصة** (لا trigger — البذر من التطبيق عند أول استخدام).
 * - **غير مُدّعى:** التزامن بعمليات OS متعددة (PGlite جلسة واحدة)، ولا التطبيق
 *   الحيّ على Supabase (غير مقيس هنا)، ولا وجود الترحيل على مشروع الإنتاج.
 */

const MIGRATIONS_DIR = resolve(__dirname, '../supabase/migrations');
const USER_FRESH = 'b5000001-0000-4000-8000-000000000001';
const USER_REPEAT = 'b5000002-0000-4000-8000-000000000002';
const USER_EXISTING = 'b5000003-0000-4000-8000-000000000003';
const USER_SIGNUP = 'b5000004-0000-4000-8000-000000000004';
const MISSING_AUTH_USER = 'b5ffffff-0000-4000-8000-0000000000ff';

let db: PGlite;

function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
}

async function asService<T>(fn: (tx: PGlite) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec('set local role service_role');
    return fn(tx as unknown as PGlite);
  });
}

async function ensure(userId: string | null): Promise<number> {
  const res = await asService((tx) =>
    tx.query<{ limit: number }>('select public.ensure_workspace_quota($1::uuid)::int as limit', [userId])
  );
  return res.rows[0]!.limit;
}

async function readRow(userId: string) {
  const res = await db.query<{ quota_limit: number; consumed_units: number }>(
    'select quota_limit::int as quota_limit, consumed_units::int as consumed_units from public.workspace_quotas where user_id = $1::uuid',
    [userId]
  );
  return res.rows[0];
}

async function setPolicy(limit: number) {
  await asService((tx) =>
    tx.query(
      `insert into public.quota_policy (id, default_limit) values (true, $1::bigint)
       on conflict (id) do update set default_limit = excluded.default_limit, updated_at = now()`,
      [limit]
    )
  );
}

/** الحذف للمالك لا لـservice_role: الترحيل يمنح الأخير SELECT/INSERT/UPDATE فقط. */
async function clearPolicy() {
  await db.exec('delete from public.quota_policy');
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
  // USER_SIGNUP يُدرَج داخل اختبار التسجيل نفسه — إدراجه هنا يُفرغ الاختبار من معناه.
  for (const id of [USER_FRESH, USER_REPEAT, USER_EXISTING]) {
    await db.query('insert into auth.users(id) values ($1) on conflict do nothing', [id]);
  }
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe('الترحيل — التطبيق والملكية', () => {
  it('يبقى الملف الرابع والعشرون في مكانه ويتبع بترحيل التذكرات الخامس والعشرين', () => {
    const files = migrationFiles();
    expect(files).toHaveLength(25);
    expect(files[23]).toBe('20261226000000_workspace_quota_provisioning.sql');
    expect(files[24]).toBe('20261229000000_purge_retention_tombstone.sql');
  });

  it('quota_policy: RLS مُفعّلة وصفر سياسات', async () => {
    const rls = await db.query<{ relrowsecurity: boolean }>(
      "select relrowsecurity from pg_class where oid = 'public.quota_policy'::regclass"
    );
    expect(rls.rows).toEqual([{ relrowsecurity: true }]);
    const policies = await db.query<{ n: number }>(
      "select count(*)::int as n from pg_policies where schemaname='public' and tablename='quota_policy'"
    );
    expect(policies.rows[0]!.n).toBe(0);
  });

  it('صفحة واحدة فقط: صفّان مرفوضان بالقيد', async () => {
    await expect(
      asService((tx) => tx.exec("insert into public.quota_policy (id, default_limit) values (false, 5)"))
    ).rejects.toThrow(/quota_policy_single_row|check constraint/i);
  });

  it('anon و authenticated ممنوعان على الجدول والدالة (42501)', async () => {
    for (const role of ['anon', 'authenticated']) {
      await expect(
        db.transaction(async (tx) => {
          await tx.exec(`set local role ${role}`);
          await tx.query('select 1 from public.quota_policy');
        })
      ).rejects.toThrow(/permission denied/i);
      await expect(
        db.transaction(async (tx) => {
          await tx.exec(`set local role ${role}`);
          await tx.query('select public.ensure_workspace_quota($1::uuid)', [USER_FRESH]);
        })
      ).rejects.toThrow(/permission denied/i);
    }
  });
});

describe('الخمول عند الوصول — بلا سياسة لا يُخترع رقم', () => {
  it('بلا صفّ سياسة ⇒ P0011 ولا صفّ حصة يُكتب', async () => {
    await clearPolicy();
    await expect(ensure(USER_FRESH)).rejects.toThrow(/quota-not-configured/);
    expect(await readRow(USER_FRESH)).toBeUndefined();
  });

  it('السقف صفر سياسة صحيحة: يُطبَّق صفرًا لا يُتجاهل', async () => {
    await setPolicy(0);
    expect(await ensure(USER_FRESH)).toBe(0);
    expect((await readRow(USER_FRESH))!.quota_limit).toBe(0);
    await clearPolicy();
    await db.query('delete from public.workspace_quotas where user_id = $1::uuid', [USER_FRESH]);
  });
});

describe('البذر — صفّ واحد، سقف المالك، بلا مسّ العدّاد', () => {
  it('بعد اختيار السقف: صفّ جديد بسقف السياسة وعداد صفر، ويُعيد السقف المخزَّن', async () => {
    await setPolicy(50);
    expect(await ensure(USER_FRESH)).toBe(50);
    expect(await readRow(USER_FRESH)).toEqual({ quota_limit: 50, consumed_units: 0 });
  });

  it('التكرار لا يُنشئ صفًّا ثانيًا ولا يعيد العدّاد إلى الصفر', async () => {
    await asService((tx) =>
      tx.query('update public.workspace_quotas set consumed_units = 7 where user_id = $1::uuid', [USER_FRESH])
    );
    expect(await ensure(USER_FRESH)).toBe(50);
    expect(await readRow(USER_FRESH)).toEqual({ quota_limit: 50, consumed_units: 7 });

    const count = await db.query<{ n: number }>(
      'select count(*)::int as n from public.workspace_quotas where user_id = $1::uuid',
      [USER_FRESH]
    );
    expect(count.rows[0]!.n).toBe(1);
  });

  it('صفّ قائم بسقف مختلف لا يُخفَّض ولا يُرفع — البذر لا يعدّل الموجود', async () => {
    await asService((tx) =>
      tx.query(
        'insert into public.workspace_quotas (user_id, quota_limit, consumed_units) values ($1::uuid, 5, 2)',
        [USER_EXISTING]
      )
    );
    expect(await ensure(USER_EXISTING)).toBe(5);
    expect(await readRow(USER_EXISTING)).toEqual({ quota_limit: 5, consumed_units: 2 });
  });

  it('تغيير السياسة يسري على الحسابات الجديدة فقط', async () => {
    await setPolicy(80);
    expect(await ensure(USER_REPEAT)).toBe(80);
    expect(await ensure(USER_FRESH)).toBe(50);
  });
});

describe('الإدخال السيئ — رفض صريح بلا كتابة جزئية', () => {
  it('معرّف فارغ ⇒ 22023', async () => {
    await expect(ensure(null)).rejects.toThrow(/invalid-quota-user|22023/);
  });

  it('معرّف ليس مستخدمًا ⇒ 23503 من المفتاح الأجنبي', async () => {
    await expect(ensure(MISSING_AUTH_USER)).rejects.toThrow(/foreign key|23503/i);
  });
});

describe('التسجيل لا يتأثر — لا trigger على auth.users', () => {
  it('إدراج مستخدم جديد لا يُنشئ صفّ حصة تلقائيًا', async () => {
    await db.query('insert into auth.users(id) values ($1::uuid) on conflict do nothing', [USER_SIGNUP]);
    expect(await readRow(USER_SIGNUP)).toBeUndefined();

    const triggers = await db.query<{ n: number }>(
      `select count(*)::int as n from pg_trigger t
         join pg_class c on c.oid = t.tgrelid
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'auth' and c.relname = 'users' and not t.tgisinternal`
    );
    expect(triggers.rows[0]!.n).toBe(0);
  });

  it('والسياسة تبقى مطفأة للحساب حتى أول استخدام فعلي', async () => {
    expect(await readRow(USER_SIGNUP)).toBeUndefined();
    await setPolicy(50);
    expect(await readRow(USER_SIGNUP)).toBeUndefined();
    expect(await ensure(USER_SIGNUP)).toBe(50);
  });
});
