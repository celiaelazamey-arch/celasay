import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SYSTEM_ARCHITECTURE } from '@/data/systemArchitecture';

/**
 * ترحيل عينات القياس على PostgreSQL حقيقي (PGlite) وبسلسلة الترحيلات الكاملة.
 * الخصائص المثبَّتة هنا ليست شكل SQL بل ضمانات خصوصية وسلوك:
 *   1. لا عمود نصي ولا معرّف مستخدم في الجدول.
 *   2. RLS مفعّل، صفر سياسات، صفر صلاحيات لـ anon/authenticated.
 *   3. القيود ترفض القيم المستحيلة (تشابه > 1، خُدم تحت العتبة، لغة مجهولة).
 *   4. عرض المؤشرات يطبّق شرط الإنذار الثلاثي (≥100 · ≥5 · ≥3%) بدقة.
 *   5. الاحتفاظ يحذف ما تجاوز 30 يوماً ويترك ما دونه.
 *   6. الحذف الكامل (GDPR) يفرّغ العينات ولا يكسر عقد purge_user_data.
 */

const USER_A = '55555555-5555-4555-8555-555555555555';

let db: PGlite;

type Sample = {
  similarity?: number;
  served?: boolean;
  differing_token_count?: number;
  shared_tokens_ratio?: number;
  tokens_a?: number;
  tokens_b?: number;
  language?: string;
  pair_fingerprint?: Uint8Array;
  collected_at?: string;
};

function fingerprint(seed: number): Uint8Array {
  // بصمة 32 بايتاً صالحة للقيد — القيم لا تمثّل sha256 حقيقياً في الاختبار.
  const out = new Uint8Array(32);
  out[0] = seed & 0xff;
  out[31] = 0xaa;
  return out;
}

async function insertSample(sample: Sample = {}): Promise<void> {
  await db.query(
    `insert into public.semantic_probe_samples
       (pair_fingerprint, similarity, distance_from_threshold, served,
        shared_tokens_ratio, differing_token_count, tokens_a, tokens_b, language, collected_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, coalesce($10::timestamptz, now()))`,
    [
      sample.pair_fingerprint ?? fingerprint(Math.floor(Math.random() * 255)),
      sample.similarity ?? 0.95,
      (sample.similarity ?? 0.95) - 0.92,
      sample.served ?? true,
      sample.shared_tokens_ratio ?? 0.9,
      sample.differing_token_count ?? 0,
      sample.tokens_a ?? 10,
      sample.tokens_b ?? 10,
      sample.language ?? 'ar',
      sample.collected_at ?? null,
    ]
  );
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(
    'create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users (id uuid primary key);'
  );
  for (const name of readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${name}`, 'utf8'));
  }
  await db.query('insert into auth.users(id) values ($1)', [USER_A]);
}, 120_000);

afterAll(async () => {
  await db.close();
});

describe('schema — لا نصوص ولا هوية', () => {
  it('the table has exactly the documented columns and none of them is free text', async () => {
    const res = await db.query<{ column_name: string; data_type: string }>(
      `select column_name, data_type from information_schema.columns
       where table_schema = 'public' and table_name = 'semantic_probe_samples'
       order by ordinal_position`
    );
    const columns = res.rows.map((r) => r.column_name);
    expect(columns).toEqual([
      'id',
      'collected_at',
      'pair_fingerprint',
      'similarity',
      'distance_from_threshold',
      'served',
      'shared_tokens_ratio',
      'differing_token_count',
      'tokens_a',
      'tokens_b',
      'language',
    ]);
    // العمود النصي الوحيد المسموح: `language` بقائمة مغلقة.
    const textColumns = res.rows.filter((r) => r.data_type === 'text').map((r) => r.column_name);
    expect(textColumns).toEqual(['language']);
    expect(columns).not.toContain('user_id');
    expect(columns).not.toContain('prompt_text');
  });

  it('RLS is enabled with zero policies, and anon/authenticated hold no privileges', async () => {
    const rls = await db.query<{ relrowsecurity: boolean }>(
      `select relrowsecurity from pg_class where oid = 'public.semantic_probe_samples'::regclass`
    );
    expect(rls.rows[0]!.relrowsecurity).toBe(true);

    const policies = await db.query<{ count: string }>(
      `select count(*)::text as count from pg_policies
       where schemaname = 'public' and tablename = 'semantic_probe_samples'`
    );
    expect(policies.rows[0]!.count).toBe('0');

    const grants = await db.query<{ grantee: string; privilege_type: string }>(
      `select grantee, privilege_type from information_schema.role_table_grants
       where table_schema = 'public' and table_name = 'semantic_probe_samples'
         and grantee in ('anon', 'authenticated')`
    );
    expect(grants.rows).toEqual([]);
  });
});

describe('constraints — القيم المستحيلة تُرفض قبل الكتابة', () => {
  it('rejects a similarity outside [0,1]', async () => {
    await expect(insertSample({ similarity: 1.4 })).rejects.toThrow();
  });

  it('rejects served=true below the 0.92 threshold (the contradiction that matters)', async () => {
    await expect(insertSample({ similarity: 0.5, served: true })).rejects.toThrow();
    // ونفس القيمة غير مخدومة مقبولة: لم يُخدم لأنها تحت العتبة.
    await expect(insertSample({ similarity: 0.5, served: false })).resolves.toBeUndefined();
  });

  it('rejects an unknown language and a non-32-byte fingerprint', async () => {
    await expect(insertSample({ language: 'fr' })).rejects.toThrow();
    await expect(insertSample({ pair_fingerprint: new Uint8Array(16) })).rejects.toThrow();
  });
});

describe('migration inventory and PostgreSQL catalogs', () => {
  it('matches the public tables, view and functions created by the migration chain', async () => {
    const objects = await db.query<{ relname: string; relkind: string }>(
      `select c.relname, c.relkind
       from pg_catalog.pg_class c
       join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind in ('r', 'p', 'f', 'v', 'm')
         and not exists (
           select 1 from pg_catalog.pg_depend d
           where d.classid = 'pg_catalog.pg_class'::regclass
             and d.objid = c.oid
             and d.refclassid = 'pg_catalog.pg_extension'::regclass
             and d.deptype = 'e'
         )
       order by c.relkind, c.relname`
    );
    const actualTables = objects.rows
      .filter((row) => ['r', 'p', 'f'].includes(row.relkind))
      .map((row) => row.relname)
      .sort();
    const actualViews = objects.rows
      .filter((row) => ['v', 'm'].includes(row.relkind))
      .map((row) => row.relname)
      .sort();
    const installedExtensions = await db.query<{ extname: string }>(
      'select extname from pg_catalog.pg_extension'
    );
    const extensionNames = new Set(installedExtensions.rows.map((row) => row.extname));
    const extensionIsAvailable = (item: object) => {
      if (!('requiresExtension' in item)) return true;
      const required = item.requiresExtension;
      return typeof required === 'string' && required.length > 0 && extensionNames.has(required);
    };
    const expectedTables = SYSTEM_ARCHITECTURE.database.tables
      .filter(extensionIsAvailable)
      .map((table) => table.name)
      .sort();
    const expectedViews = SYSTEM_ARCHITECTURE.database.views
      .filter(extensionIsAvailable)
      .map((view) => view.name)
      .sort();

    expect(actualTables).toEqual(expectedTables);
    expect(actualViews).toEqual(expectedViews);
    expect(actualViews).toContain('semantic_probe_daily');

    const routines = await db.query<{ proname: string }>(
      `select p.proname
       from pg_catalog.pg_proc p
       join pg_catalog.pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prokind = 'f'
         and not exists (
           select 1 from pg_catalog.pg_depend d
           where d.classid = 'pg_catalog.pg_proc'::regclass
             and d.objid = p.oid
             and d.refclassid = 'pg_catalog.pg_extension'::regclass
             and d.deptype = 'e'
         )
       order by p.proname`
    );
    const expectedRoutines = SYSTEM_ARCHITECTURE.database.functions
      .filter(extensionIsAvailable)
      .map((routine) => routine.name)
      .sort();
    expect(routines.rows.map((routine) => routine.proname)).toEqual(expectedRoutines);
  });

  it('reads semantic_probe_daily grants from pg_class/ACL catalogs: service-only SELECT', async () => {
    const catalog = await db.query<{
      relkind: string;
      relacl: string | null;
      anon_select: boolean;
      authenticated_select: boolean;
      service_select: boolean;
    }>(
      `select c.relkind,
              c.relacl::text as relacl,
              pg_catalog.has_table_privilege('anon', c.oid, 'select') as anon_select,
              pg_catalog.has_table_privilege('authenticated', c.oid, 'select') as authenticated_select,
              pg_catalog.has_table_privilege('service_role', c.oid, 'select') as service_select
       from pg_catalog.pg_class c
       where c.oid = 'public.semantic_probe_daily'::regclass`
    );
    expect(catalog.rows).toHaveLength(1);
    expect(catalog.rows[0]).toMatchObject({
      relkind: 'v',
      anon_select: false,
      authenticated_select: false,
      service_select: true,
    });
    expect(catalog.rows[0]!.relacl).toContain('service_role=r');

    const acl = await db.query<{ grantee: number; role_name: string | null; privilege_type: string }>(
      `select a.grantee,
              pg_catalog.pg_get_userbyid(a.grantee) as role_name,
              a.privilege_type
       from pg_catalog.pg_class c
       cross join lateral pg_catalog.aclexplode(c.relacl) a
       where c.oid = 'public.semantic_probe_daily'::regclass`
    );
    expect(acl.rows.some((grant) => grant.grantee === 0 && grant.privilege_type === 'SELECT')).toBe(false);
    expect(acl.rows.some((grant) => grant.role_name === 'anon')).toBe(false);
    expect(acl.rows.some((grant) => grant.role_name === 'authenticated')).toBe(false);
    expect(acl.rows.some((grant) => grant.role_name === 'service_role' && grant.privilege_type === 'SELECT')).toBe(true);
    expect(acl.rows.filter((grant) => grant.role_name === 'service_role').map((grant) => grant.privilege_type)).toEqual(['SELECT']);
  });
});

describe('semantic_probe_daily — شرط الإنذار الثلاثي', () => {
  it('stays silent below the 100-query minimum even when every pair is a trap', async () => {
    await db.exec('delete from public.semantic_probe_samples');
    // 50 صفاً كلها فخاخ: النسبة 100% لكن العينة أصغر من الحد الأدنى.
    for (let i = 0; i < 50; i++) {
      await insertSample({ differing_token_count: 1, similarity: 0.95 });
    }
    const row = await db.query<{ total_pairs: string; trap_rate: string; alert_threshold_reached: boolean }>(
      'select total_pairs::text, trap_rate::text, alert_threshold_reached from public.semantic_probe_daily'
    );
    expect(row.rows[0]!.total_pairs).toBe('50');
    expect(row.rows[0]!.trap_rate).toBe('1.00000');
    expect(row.rows[0]!.alert_threshold_reached).toBe(false);
  });

  it('alerts at ≥100 served, ≥5 traps and ≥3% — and names the exact rate', async () => {
    await db.exec('delete from public.semantic_probe_samples');
    // 100 مخدوم: 4 فخاخ (4%) ⇒ العدد أقل من 5، لا إنذار بعد.
    for (let i = 0; i < 96; i++) await insertSample({ differing_token_count: 0 });
    for (let i = 0; i < 4; i++) await insertSample({ differing_token_count: 2 });
    let row = await db.query<{ trap_pairs: string; trap_rate: string; alert_threshold_reached: boolean }>(
      'select trap_pairs::text, trap_rate::text, alert_threshold_reached from public.semantic_probe_daily'
    );
    expect(row.rows[0]!.trap_pairs).toBe('4');
    expect(row.rows[0]!.alert_threshold_reached).toBe(false);

    // الفخ الخامس ⇒ 5/101 ≈ 4.95% ⇒ إنذار.
    await insertSample({ differing_token_count: 2 });
    row = await db.query<{ trap_pairs: string; trap_rate: string; alert_threshold_reached: boolean }>(
      'select trap_pairs::text, trap_rate::text, alert_threshold_reached from public.semantic_probe_daily'
    );
    expect(row.rows[0]!.trap_pairs).toBe('5');
    expect(Number(row.rows[0]!.trap_rate)).toBeCloseTo(5 / 101, 5);
    expect(row.rows[0]!.alert_threshold_reached).toBe(true);
  });

  it('counts only the last 24 hours and only served rows', async () => {
    await db.exec('delete from public.semantic_probe_samples');
    const old = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
    await insertSample({ collected_at: old, differing_token_count: 3 });
    await insertSample({ differing_token_count: 0, served: false });

    const row = await db.query<{ total_pairs: string; served_pairs: string; trap_pairs: string }>(
      'select total_pairs::text, served_pairs::text, trap_pairs::text from public.semantic_probe_daily'
    );
    // الصف القديم خارج النافذة، وغير المخدوم لا يُحسب فخاً.
    expect(row.rows[0]!.total_pairs).toBe('1');
    expect(row.rows[0]!.served_pairs).toBe('0');
    expect(row.rows[0]!.trap_pairs).toBe('0');
  });
});

describe('retention — 30 يوماً بدالة صريحة', () => {
  it('deletes older than the window and keeps the rest', async () => {
    await db.exec('delete from public.semantic_probe_samples');
    const old = new Date(Date.now() - 31 * 24 * 3600 * 1000).toISOString();
    await insertSample({ collected_at: old });
    await insertSample({ collected_at: new Date().toISOString() });

    const res = await db.query<{ purge_semantic_probe_samples: string }>(
      'select purge_semantic_probe_samples(30)::text'
    );
    expect(res.rows[0]!.purge_semantic_probe_samples).toBe('1');
    const left = await db.query<{ count: string }>(
      'select count(*)::text as count from public.semantic_probe_samples'
    );
    expect(left.rows[0]!.count).toBe('1');
  });

  it('rejects an absurd retention window instead of silently keeping data forever', async () => {
    await expect(db.query('select purge_semantic_probe_samples(0)')).rejects.toThrow();
    await expect(db.query('select purge_semantic_probe_samples(9999)')).rejects.toThrow();
  });
});

describe('purge_user_data — الحذف الكامل لا يترك العينات', () => {
  it('keeps the previous return contract exactly (no new keys)', async () => {
    const res = await db.query<{ purge_user_data: Record<string, number> }>(
      'select purge_user_data($1)',
      [USER_A]
    );
    // نفس المفاتيح الثلاثة حرفياً — أي إضافة تكسر مستهلكاً قائماً.
    expect(Object.keys(res.rows[0]!.purge_user_data).sort()).toEqual([
      'deletedConnectors',
      'deletedIdempotencyRows',
      'deletedSessions',
    ]);
  });

  it('the migration does not redefine purge_user_data (it would drop queue cleanup)', async () => {
    // إعادة تعريف الدالة بنسخة منقوصة تمحو ما أضافه الترحيل السابق. القاعدة:
    // كل ترحيل يغيّر ما يملكه فقط. هذا الاختبار يمنع تكرار الخطأ الذي أوقعه
    // tests/offlineQueueSql.test.ts أثناء التنفيذ.
    const sql = readFileSync(
      'supabase/migrations/20261212000000_semantic_probe_samples.sql',
      'utf8'
    );
    expect(sql).not.toMatch(/create\s+or\s+replace\s+function\s+public\.purge_user_data/i);
    // والوظيفة المعلنة صراحةً: طبقة الخدمة تُفرّغ العينات عند الحذف الكامل.
    expect(sql).toContain('تُفرَّغ عند أي طلب حذف كامل');
  });
});

describe('الجدولة — معلنة في المستودع لا في ذاكرة المشغّل', () => {
  const sql = readFileSync(
    resolve(__dirname, '../supabase/migrations/20261212000000_semantic_probe_samples.sql'),
    'utf8'
  );

  it('تجدول التنظيف اليومي للعينات على pg_cron بعد 30 يوماً', () => {
    expect(sql).toContain('cron.schedule(');
    expect(sql).toContain("'celasay-semantic-probe-purge'");
    expect(sql).toContain('select public.purge_semantic_probe_samples(30);');
  });

  it('تعلن مهمة الاحتفاظ العامة التي كانت حيّة بلا إعلان', () => {
    // كانت تعمل على المشروع الحي ولا وجود لها في الشجرة: هذا الفرق بين
    // «يعمل الآن» و«قابل لإعادة البناء». أُعلنت في نفس الترحيل.
    expect(sql).toContain("'celasay-retention-daily'");
    expect(sql).toContain('select public.purge_expired_data();');
  });

  it('غياب pg_cron أو فشل الجدولة لا يُسقط حماية البيانات', () => {
    expect(sql).toMatch(/if exists \(select 1 from pg_extension where extname = 'pg_cron'\)/);
    expect(sql).toMatch(/raise warning 'cron scheduling skipped/);
  });
});
