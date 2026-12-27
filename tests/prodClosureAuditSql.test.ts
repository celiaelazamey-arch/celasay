import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * حارس حزمة تدقيق الإغلاق الإنتاجي —
 * `supabase/checks/PROD-FJV-CLOSURE-AUDIT-2026-12-27.sql`.
 *
 * **لماذا هذا الحارس (لا زينة):** الحزمة تُلصق يدويًا في SQL Editor على مشروع
 * الإنتاج. أي كلمة كتابة تتسرّب إليها لاحقًا (تعديل ودي، أو استعجال) تُنفَّذ على
 * الإنتاج بلا مراجعة كود ولا CI — لأن ملفات `.sql` في `supabase/checks/` لا
 * يمرّ عليها `npm test` أصلًا. الاختبار هنا يحوّل «قراءة فقط» من وعد في تعليق
 * إلى خاصية مُثبتة: (أ) لا كلمة كتابة واحدة، (ب) لا دالة من `public` تُستدعى،
 * (ج) كل استعلام **يُنفَّذ فعلًا** ويُخرج صفوفًا.
 *
 * **حدود الصدق:** يُثبت SYNTAX والانقياد، **لا** حالة `fjv` الحقيقية — لا يتصل
 * بأي مشروع Supabase (المشروع غير مرئي للموصل أصلًا). القياس الحقيقي يقع بيد
 * المالك في SQL Editor، والمخرجات تُقارن بـ`docs/PRODUCTION-CLOSURE-AUDIT-2026-12-27-AR.md`.
 */

const ROOT = resolve(__dirname, '..');
const KIT = resolve(ROOT, 'supabase/checks/PROD-FJV-CLOSURE-AUDIT-2026-12-27.sql');
const MIGRATIONS = resolve(ROOT, 'supabase/migrations');

/** كل كلمة تعني كتابة أو تغييرًا للمخطط — ممنوعة في حزمة قراءة فقط. */
const WRITE_KEYWORDS = [
  'insert', 'update', 'delete', 'alter', 'create', 'drop', 'truncate',
  'grant', 'revoke', 'copy', 'call', 'merge', 'vacuum', 'reindex', 'cluster',
  'begin', 'commit', 'rollback', 'savepoint', 'set', 'reset', 'execute',
  'prepare', 'deallocate', 'lock', 'listen', 'notify', 'refresh',
  'analyze', 'comment', 'rename', 'attach', 'detach',
] as const;

/** الدوال الكتالوجية المسموح استدعاؤها — كلها مؤهَّلة بـ`pg_catalog.`. */
const ALLOWED_CATALOG_FUNCTIONS = new Set([
  'pg_catalog.current_database', 'pg_catalog.current_setting',
  'pg_catalog.to_regclass', 'pg_catalog.to_regprocedure',
  'pg_catalog.has_table_privilege', 'pg_catalog.has_sequence_privilege',
  'pg_catalog.has_function_privilege', 'pg_catalog.has_schema_privilege',
  'pg_catalog.aclexplode', 'pg_catalog.acldefault',
  'pg_catalog.pg_get_function_identity_arguments', 'pg_catalog.string_agg',
]);

/** تجميعات PostgreSQL المدمجة (غير مؤهَّلة في العُرف). */
const ALLOWED_AGGREGATES = new Set(['count', 'min', 'max', 'sum', 'coalesce']);

/**
 * كلمات بنيوية تتبعها قوس في صياغة سليمة، أو أسماء أعمدة/بدائل (aliases)
 * تُتبع بقائمة أعمدة. ليست دوال، لكن التقطيع النصّي لا يفرّق — فالتمييز صريح
 * لا ضمني، والغرض الحقيقي في الفحص التالي: لا دالة من `public` تُستدعى.
 */
const STRUCTURAL = new Set([
  'as', 'in', 'on', 'and', 'or', 'not', 'where', 'exists', 'filter',
  'over', 'using', 'having', 'union', 'values', 'when', 'by', 'from',
  'select', 'wanted', 'dup', 'p', 't', 'g', 'a', 'q', 'm', 'd', 'fp', 'rel',
]);

const raw = readFileSync(KIT, 'utf8');

/** الحزمة بلا تعليقات — هذا ما يُنفَّذ حرفيًا (النصوص باقية كما هي). */
const sqlOnly = raw.replace(/--[^\n]*/g, '');

/**
 * نسخة ثالثة للفحص النصّي فقط: بلا تعليقات **وبلا نصوص** — لأن نصوص الإخراج
 * (`'PENDING-OWNER-SEED'` وأسماء الكائنات) ليست صياغة، ولو بقيت لَما ميّز
 * فحصُ الاستدعاءات بين دالة تُنفَّذ ونصٍّ يُطبع.
 */
const stripped = sqlOnly.replace(/'(?:[^']|'')*'/g, "''");

/** تفكيك الملف إلى استعلامات (فاصلة منقوطة في نهاية السطر). */
const statements = sqlOnly
  .split(/;\s*(?:\r?\n|$)/)
  .map((s) => s.trim())
  .filter((s) => s.length > 0);

/** (8-ب) مشروط بوجود `drive_file_index`؛ الترحيل يتجاوزه إذا غاب `vector`. */
const CONDITIONAL = 'from public.drive_file_index i';
const executable = statements.filter((s) => !s.includes(CONDITIONAL));

/**
 * استعلامات صحيحة تُخرج **صفر صفوف في PGlite وحده** لجودة محدودة المحرّك لا
 * لجودة الصياغة، وتُخرج صفوفًا على مشروع Supabase حقيقي:
 *   • (8-ج) امتدادات `vector`/`pgcrypto` غير مثبَّتة في محرّك الاختبار (تُثبَّت
 *     افتراضيًا على Supabase)، فإن غاب كل امتداد فالقائمة فارغة وهذا صحيح.
 * تُنفَّذ مع ذلك لإثبات أنها تُحلَّل بلا خطأ؛ والصفوف غير مشروطة.
 */
const EMPTY_OK_IN_HARNESS = ["e.extname in ('vector'", "'EXTENSION-INHERITED'"];

describe('حزمة تدقيق الإغلاق الإنتاجي — الانقياد قبل التنفيذ', () => {
  it('لا تحوي كلمة كتابة واحدة (%i كلمة ممنوعة، %i استعلامًا)', () => {
    for (const keyword of WRITE_KEYWORDS) {
      const hit = stripped.match(new RegExp(`\\b${keyword}\\b`, 'i'));
      expect(hit, `الحزمة تحوي «${keyword}» — ليست قراءة فقط`).toBeNull();
    }
    expect(statements.length).toBeGreaterThanOrEqual(15);
  });

  it('لا تستدعي أي دالة من public ولا دالة مؤهَّلة خارج القائمة', () => {
    const calls = [...new Set(
      [...stripped.matchAll(/([a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)*)\s*\(/gi)]
        .map((m) => m[1]!.toLowerCase())
    )];
    // (أ) الخطر الأكبر: استدعاء دالة تطبيقية من public على مشروع حيّ
    const appCalls = calls.filter((name) => /^public\./.test(name));
    expect(appCalls, `استدعاء دالة من public: ${appCalls.join(', ')}`).toEqual([]);
    // (ب) كل مؤهَّل بـpg_catalog يجب أن يكون في القائمة المراجَعة
    const catalog = calls.filter((name) => name.startsWith('pg_catalog.'));
    for (const fn of catalog) expect(ALLOWED_CATALOG_FUNCTIONS.has(fn), fn).toBe(true);
    // (ج) ما بقي: تجميعات مدمجة أو كلمات بنيوية فقط — لا اسم دالة عابر
    const stray = calls.filter(
      (name) =>
        !name.startsWith('pg_catalog.') &&
        !ALLOWED_AGGREGATES.has(name) &&
        !STRUCTURAL.has(name)
    );
    expect(stray, `أسماء غير مصنَّفة: ${stray.join(', ')}`).toEqual([]);
  });

  it('تغطي الفحوص السبعة المطلوبة، كل واحد بقسمه', () => {
    const required: [RegExp, string][] = [
      [/\(1\) هوية المشروع/, 'هوية قاعدة البيانات'],
      [/\(3\) RLS/, 'RLS'],
      [/\(4\) الصلاحيات/, 'الصلاحيات'],
      [/\(5\) الترحيلات/, 'الترحيلات'],
      [/\(6\) الحصص/, 'الحصص'],
      [/\(7\) البذر/, 'بذر الحصص'],
      [/\(8\) فهرس Drive/, 'Drive Index'],
      [/\(9\) دوال النظام/, 'دوال النظام'],
    ];
    for (const [pattern, label] of required) {
      expect(pattern.test(raw), `القسم الناقص: ${label}`).toBe(true);
    }
  });

  it('جرد pg_proc يطلب الأنواع الأربعة في المواضع الثلاثة (لا f/p وحدهما)', () => {
    // PostgreSQL يمنح EXECUTE على التجميعات ودوال النوافذ أيضًا؛ استبعادها يُنتج
    // `OK` كاذبة. تُثبَّت هنا كي لا تعود بلا أن يسقط اختبار.
    const four = sqlOnly.match(/prokind in \('f', 'p', 'a', 'w'\)/g) ?? [];
    expect(four.length).toBe(4); // (9-ب) · (9-ج) · (9-د) · CTE الدوال في (10)
    expect(sqlOnly).not.toMatch(/prokind in \('f', 'p'\)/);
    for (const kind of ["when 'a' then 'aggregate'", "when 'w' then 'window'", "when 'p' then 'procedure'"]) {
      expect(sqlOnly).toContain(kind);
    }
  });

  it('لا تطلب من القارئ تفسير نجاح مجرَّد: كل فحص إجرائي يحمل verdict', () => {
    const verdicts = stripped.match(/as verdict/g) ?? [];
    expect(verdicts.length).toBeGreaterThanOrEqual(5);
  });
});

describe('حزمة تدقيق الإغلاق الإنتاجي — التنفيذ على PostgreSQL حقيقي', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin bypassrls;
      create schema if not exists auth;
      create table if not exists auth.users (id uuid primary key, email text);
    `);
    const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      await db.exec(readFileSync(resolve(MIGRATIONS, file), 'utf8'));
    }
    // الجدول الذي يديره Supabase CLI على مشروع حقيقي، ويغيب عن PGlite
    await db.exec(`
      create schema if not exists supabase_migrations;
      create table if not exists supabase_migrations.schema_migrations (version text primary key, name text);
    `);
    for (const file of files) {
      await db.query(
        'insert into supabase_migrations.schema_migrations (version, name) values ($1, $2)',
        [file.slice(0, 14), file.replace(/^\d+_/, '').replace(/\.sql$/, '')]
      );
    }
    await db.query(
      'insert into auth.users (id, email) values ($1, $2), ($3, $4)',
      [
        'aaaaaaaa-1111-4111-8111-111111111111', 'a@example.test',
        'bbbbbbbb-2222-4222-8222-222222222222', 'b@example.test',
      ]
    );
  }, 120_000);

  afterAll(async () => {
    await db?.close();
  });

  it('كل استعلام يُنفَّذ ويُخرج صفًّا واحدًا على الأقل (لا صياغة نظرية)', async () => {
    for (const [index, stmt] of executable.entries()) {
      const res = await db.query(stmt);
      const snippet = stmt.replace(/\s+/g, ' ').slice(0, 90);
      if (EMPTY_OK_IN_HARNESS.some((marker) => stmt.includes(marker))) continue;
      expect(res.rows.length, `الاستعلام رقم ${index} أعاد صفر صفوف: ${snippet}`).toBeGreaterThan(0);
    }
  }, 60_000);

  it('بصمة الهوية تعتمد على كائنَي الحصص والاستحقاقات، لا على جداول مشروطة بـvector', async () => {
    const res = await db.query<Record<string, unknown>>(executable[0]!);
    const row = res.rows[0]!;
    // PGlite هنا بلا امتداد vector، فـ`response_cache` و`drive_file_index` غائبان —
    // ومع ذلك يجب أن تبقى البصمة صحيحة: لهذا لا يُبنى الحكم عليهما.
    expect(row.has_pgvector).toBe(false);
    expect(row.has_workspace_quotas).toBe(true);
    expect(row.has_account_entitlements).toBe(true);
    expect(row.verdict).toBe('LIKELY-PRODUCTION-FJV');
    // اللقطة `yqzh` المقيسة 2026-12-27 = 9 جداول وبلا كائنات الحصص
    expect(Number(row.tables)).toBeGreaterThan(9);
  });

  it('قسم الحصص يقرأ «غير مبذورة» بصدق قبل قرار المالك', async () => {
    const policy = executable.find((s) => s.includes('from public.quota_policy p'))!;
    const res = await db.query<{ policy_rows: number; verdict: string }>(policy);
    expect(res.rows[0]!.policy_rows).toBe(0);
    expect(res.rows[0]!.verdict).toBe('PENDING-OWNER-SEED');
  });

  /**
   * **الاختبار السلبي — جوهر المراجعة:** لا يكفي أن يخرج `OK`؛ يجب أن يُثبت أن
   * `OK` تعني «فُحصت كل الصلاحيات ولم توجد». هنا نُمنح صلاحيات خطرة فعلًا على
   * قاعدة الاختبار، ونتوقع أن تنقلب الأحكام إلى تحذير، ثم نسحبها فتعود `OK`.
   * الصلاحيات المسحوبة في `finally` كي لا تتسرّب إلى بقية الاختبارات.
   */
  it('الصلاحيات الخطرة تُنتج حكمًا تحذيريًّا فعليًّا (TRUNCATE · تتابع · تنفيذ دالة)', async () => {
    const anonTable = executable.find(
      (q) => q.includes("has_table_privilege('anon', c.oid, 'truncate')") && q.includes('privileges_granted')
    )!;
    const seqQuery = executable.find((q) => q.includes("has_sequence_privilege('anon', c.oid, 'usage')"))!;
    const inventory = executable.find((q) => q.includes('anon_executable'))!;
    const board = executable.find((q) => q.includes('public relations (tables+views)'))!;
    const inventoryDetail = executable.find((q) => q.includes('public_exec'))!;
    const expectedFns = executable.find((q) => q.includes('expected_fn'))!;

    type TableRow = { tbl: string; can_truncate: boolean; verdict: string; privileges_granted: number };
    type SeqRow = {
      seq: string;
      anon_select: boolean;
      auth_update: boolean;
      service_usage: boolean;
      service_select: boolean;
      service_update: boolean;
      verdict: string;
    };
    type InvRow = { functions_total: number; anon_executable: number; auth_executable: number; public_executable: number; verdict: string };
    type InvDetail = { fn: string; public_exec: number; verdict: string };
    type BoardRow = { check_name: string; measured: string; verdict: string };
    type ExpectedRow = { expected_fn: string; verdict: string };

    const verdictOf = (rows: ExpectedRow[], fn: string) => rows.find((r) => r.expected_fn === fn)?.verdict;

    // (أ) خط الأساس: نظيف
    expect((await db.query<InvRow>(inventory)).rows[0]!.anon_executable).toBe(0);
    expect((await db.query<InvRow>(inventory)).rows[0]!.verdict).toBe('OK');

    try {
      // (ب) منح TRUNCATE لـanon على جدول حيّ
      await db.exec('grant truncate on public.quota_policy to anon');
      const afterTruncate = (await db.query<TableRow>(anonTable)).rows.find((r) => r.tbl === 'quota_policy')!;
      expect(afterTruncate.can_truncate).toBe(true);
      expect(afterTruncate.verdict).toBe('ACTION-REVOKE');
      expect(afterTruncate.privileges_granted).toBeGreaterThan(0);

      // (ج) منح SELECT على تتابع لـanon (USAGE وحدها لا تكشف هذا)
      await db.exec('grant usage, select on all sequences in schema public to anon');
      const seqRows = (await db.query<SeqRow>(seqQuery)).rows;
      expect(seqRows.length).toBeGreaterThan(0);
      expect(seqRows.some((r) => r.anon_select && r.verdict === 'ACTION-REVOKE')).toBe(true);
      // service_role: ثلاثة أعمدة صريحة لا USAGE وحدها — والقيم تُقاس لا تُفترض
      expect(seqRows.every((r) => typeof r.service_select === 'boolean')).toBe(true);
      expect(seqRows.some((r) => r.service_usage)).toBe(true);
      await db.exec('revoke usage, select on all sequences in schema public from anon');

      // (ج-2) UPDATE على تتابع لـauthenticated — منح منفصل، لا يُغطيه USAGE/SELECT
      await db.exec('grant update on all sequences in schema public to authenticated');
      const afterUpdate = (await db.query<SeqRow>(seqQuery)).rows;
      expect(afterUpdate.some((r) => r.auth_update && r.verdict === 'ACTION-REVOKE')).toBe(true);
      await db.exec('revoke update on all sequences in schema public from authenticated');

      // (د) منح EXECUTE على كل دوال public لـanon — يجب أن يُلتقط في الجرد الشامل
      await db.exec('grant execute on all functions in schema public to anon');
      const inv = (await db.query<InvRow>(inventory)).rows[0]!;
      expect(inv.anon_executable).toBeGreaterThan(0);
      expect(inv.verdict).toBe('ACTION-REVOKE-EXECUTE');
      // واللوحة (10) تحمل الصف نفسه، لا الجرد وحده
      const boardRow = (await db.query<BoardRow>(board)).rows
        .find((r) => r.check_name === 'public functions executable by anon/auth')!;
      expect(boardRow.verdict).toBe('ACTION-REVOKE-EXECUTE');

      // (هـ) والقائمة المتوقعة (9) تلتقط الدالة المحددة بالاسم
      const expected = (await db.query<ExpectedRow>(expectedFns)).rows;
      expect(verdictOf(expected, 'purge_expired_data')).toBe('ACTION-REVOKE-EXECUTE');

      // (و) ومنح PUBLIC وحده — بلا منح صريح لأي دور — يجب أن يُرى أيضًا
      await db.exec('revoke execute on all functions in schema public from anon');
      expect((await db.query<InvRow>(inventory)).rows[0]!.anon_executable).toBe(0);
      await db.exec('grant execute on all functions in schema public to public');
      const viaPublic = (await db.query<InvRow>(inventory)).rows[0]!;
      expect(viaPublic.public_executable).toBeGreaterThan(0);
      expect(viaPublic.verdict).toBe('ACTION-REVOKE-EXECUTE');
      const detail = (await db.query<InvDetail>(inventoryDetail)).rows
        .find((r) => r.fn === 'purge_expired_data')!;
      expect(detail.public_exec).toBeGreaterThan(0);
      expect(detail.verdict).toBe('ACTION-REVOKE-EXECUTE');
    } finally {
      await db.exec('revoke execute on all functions in schema public from public');
      await db.exec('revoke execute on all functions in schema public from anon');
      await db.exec('revoke usage, select on all sequences in schema public from anon');
      await db.exec('revoke update on all sequences in schema public from authenticated');
      await db.exec('revoke truncate on public.quota_policy from anon');
    }

    // (و) بعد السحب: الأحكام تعود OK — أي أن التحذير كان للصلاحية لا للاستعلام
    const cleanInv = (await db.query<InvRow>(inventory)).rows[0]!;
    expect(cleanInv.anon_executable).toBe(0);
    expect(cleanInv.public_executable).toBe(0);
    expect(cleanInv.verdict).toBe('OK');
    const cleanTable = (await db.query<TableRow>(anonTable)).rows.find((r) => r.tbl === 'quota_policy')!;
    expect(cleanTable.verdict).toBe('OK');
  }, 60_000);

  /**
   * **الأنواع الأربعة في `pg_proc`:** f · p · a · w. الاختبار السابق يستخدم
   * `GRANT EXECUTE ON ALL FUNCTIONS` — وهذا يغطي الدوال والتجميعات ودوال النوافذ
   * **ولا يغطي الإجراءات** (تحتاج `ALL PROCEDURES`). لذلك نختبر كل نوع بكائن
   * حقيقي: لو عادت الحزمة إلى `prokind in ('f','p')` لسقط هذا الاختبار.
   */
  it('جرد الروتينات يرى Aggregates ودوال النوافذ لا الدوال وحدها', async () => {
    const inventory = executable.find((q) => q.includes('anon_executable'))!;
    const detail = executable.find((q) => q.includes('public_exec'))!;
    type Row = { fn: string; kind: string; anon_exec: boolean; public_exec: number; verdict: string };

    await db.exec(
      "create aggregate public.agg_probe(integer) (sfunc = int4pl, stype = integer, initcond = '0')"
    );
    await db.exec(
      "create function public.win_probe(integer, integer) returns integer " +
        "language internal immutable window as 'int4pl'"
    );
    try {
      const rows = (await db.query<Row>(detail)).rows;
      expect(rows.find((r) => r.fn === 'agg_probe')!.kind).toBe('aggregate');
      expect(rows.find((r) => r.fn === 'win_probe')!.kind).toBe('window');
      // الكائن الجديد يأخذ PUBLIC EXECUTE افتراضيًا في PostgreSQL — وهذا نفسه
      // يجب أن يُرى فورًا، لا بعد منحٍ يدوي:
      expect(rows.find((r) => r.fn === 'agg_probe')!.public_exec).toBeGreaterThan(0);
      expect(rows.find((r) => r.fn === 'agg_probe')!.verdict).toBe('ACTION-REVOKE-EXECUTE');
      await db.exec('revoke execute on function public.agg_probe(integer) from public');
      await db.exec('revoke execute on function public.win_probe(integer, integer) from public');
      // كما تفعل الترحيلات: الخادم وحده ينفّذ ⇒ وإلا فالحكم يتحوّل إلى
      // REVIEW-SERVICE-CANNOT-EXECUTE (تعطّل، لا تسرّب)
      await db.exec('grant execute on function public.agg_probe(integer) to service_role');
      await db.exec('grant execute on function public.win_probe(integer, integer) to service_role');
      const clean = (await db.query<Row>(detail)).rows;
      expect(clean.find((r) => r.fn === 'agg_probe')!.verdict).toBe('OK');
      expect(clean.find((r) => r.fn === 'win_probe')!.verdict).toBe('OK');

      // ALL FUNCTIONS يغطي التجميع والنافذة…
      await db.exec('grant execute on all functions in schema public to anon');
      const granted = (await db.query<Row>(detail)).rows;
      expect(granted.find((r) => r.fn === 'agg_probe')!.anon_exec).toBe(true);
      expect(granted.find((r) => r.fn === 'win_probe')!.anon_exec).toBe(true);
      expect(granted.find((r) => r.fn === 'agg_probe')!.verdict).toBe('ACTION-REVOKE-EXECUTE');
      const inv = (await db.query<{ anon_executable: number; app_executable_by_browser: number; extension_functions_total: number; verdict: string }>(inventory)).rows[0]!;
      expect(inv.app_executable_by_browser).toBeGreaterThan(0);
      expect(inv.extension_functions_total).toBe(0); // لا امتدادات في المُختبِر
      expect(inv.anon_executable).toBeGreaterThan(1);
      expect(inv.verdict).toBe('ACTION-REVOKE-EXECUTE');
      await db.exec('revoke execute on all functions in schema public from anon');
    } finally {
      await db.exec('drop aggregate if exists public.agg_probe(integer)');
      await db.exec('drop function if exists public.win_probe(integer, integer)');
    }
    expect((await db.query<{ anon_executable: number }>(inventory)).rows[0]!.anon_executable).toBe(0);
  }, 60_000);

  it('الإجراءات مستقلة: ALL FUNCTIONS لا يغطيها، ومنحها يُرى في الجرد', async () => {
    const inventory = executable.find((q) => q.includes('anon_executable'))!;
    const detail = executable.find((q) => q.includes('public_exec'))!;
    type Row = { fn: string; kind: string; anon_exec: boolean; public_exec: number; verdict: string };

    await db.exec("create procedure public.proc_probe(a integer) language sql as 'select 1'");
    try {
      expect((await db.query<Row>(detail)).rows.find((r) => r.fn === 'proc_probe')!.kind).toBe('procedure');
      // الإجراء الجديد يأخذ PUBLIC EXECUTE افتراضيًا: نسحبه كي يقيس الاختبار
      // أثر `ALL FUNCTIONS` وحده، لا أثر المنح الافتراضي.
      await db.exec('revoke execute on procedure public.proc_probe(integer) from public');
      expect((await db.query<Row>(detail)).rows.find((r) => r.fn === 'proc_probe')!.verdict).toBe(
        'REVIEW-SERVICE-CANNOT-EXECUTE'
      );
      await db.exec('grant execute on procedure public.proc_probe(integer) to service_role');
      expect((await db.query<Row>(detail)).rows.find((r) => r.fn === 'proc_probe')!.verdict).toBe('OK');

      await db.exec('grant execute on all functions in schema public to anon');
      const afterFns = (await db.query<Row>(detail)).rows.find((r) => r.fn === 'proc_probe')!;
      expect(afterFns.anon_exec).toBe(false); // الإجراء خارج ALL FUNCTIONS — لا يُغطّى عرضًا
      await db.exec('revoke execute on all functions in schema public from anon');

      await db.exec('grant execute on procedure public.proc_probe(integer) to anon');
      const afterProc = (await db.query<Row>(detail)).rows.find((r) => r.fn === 'proc_probe')!;
      expect(afterProc.anon_exec).toBe(true);
      expect(afterProc.verdict).toBe('ACTION-REVOKE-EXECUTE');
      expect(
        (await db.query<{ anon_executable: number; verdict: string }>(inventory)).rows[0]!.verdict
      ).toBe('ACTION-REVOKE-EXECUTE');
      await db.exec('revoke execute on procedure public.proc_probe(integer) from anon');
    } finally {
      await db.exec('drop procedure if exists public.proc_probe(integer)');
    }
    const clean = (await db.query<{ anon_executable: number; verdict: string }>(inventory)).rows[0]!;
    expect(clean.anon_executable).toBe(0);
    expect(clean.verdict).toBe('OK');
  }, 60_000);

  /**
   * **الرابط بين المنح والمسار الحقيقي:** `POST /api/supabase` ينادي
   * `sync_owned_session` وهي `SECURITY INVOKER`، وتُدرج في `workspace_files`
   * بلا `id` (العمود `bigserial`) ⇒ `nextval` يُنفَّذ بصلاحية `service_role`.
   * هذا الاختبار يُثبت الآلية لا يستنتجها: نفس الإدراج يفشل بصلاحية التتابع
   * ثم ينجح بعد `grant usage` — ويُظهر أن حكم (4-د) يتحرك معه.
   */
  it('إدراج service_role في workspace_files يفشل بلا USAGE على التتابع وينجح بعده', async () => {
    const seqQuery = executable.find((q) => q.includes("has_sequence_privilege('anon', c.oid, 'usage')"))!;
    type SeqRow = { seq: string; verdict: string };
    const seqVerdict = async () =>
      (await db.query<SeqRow>(seqQuery)).rows.find((r) => r.seq === 'workspace_files_id_seq')!.verdict;

    const sid = (await db.query<{ id: string }>('select gen_random_uuid() as id')).rows[0]!.id;
    const tryInsert = async (): Promise<{ ok: boolean; error: string }> => {
      try {
        await db.exec(
          `begin; set local role service_role; insert into public.workspace_files
             (session_id, path, language, content)
           values ('${sid}', 'probe.html', 'html', 'x'); rollback;`
        );
        return { ok: true, error: '' };
      } catch (error) {
        try {
          await db.exec('rollback');
        } catch {
          /* المعاملة أُجهضت أصلًا */
        }
        return { ok: false, error: String((error as Error).message ?? error) };
      }
    };

    await db.exec(
      `insert into public.agent_sessions (id, owner_token, title) values ('${sid}', 'probe-token', 'probe')`
    );
    try {
      // الجدول يُمنح أولًا كي يقع الفشل عند التتابع وحده — لا عند الجدول
      await db.exec('grant select, insert, update on public.workspace_files to service_role');
      expect(await seqVerdict()).toBe('REVIEW-SERVICE-CANNOT-USE-SEQUENCE');
      const before = await tryInsert();
      expect(before.ok).toBe(false);
      expect(before.error).toContain('permission denied for sequence');

      // SELECT وحده لا يكفي `nextval` (يكفيه `currval`) — نعزله عن USAGE
      await db.exec('grant select on sequence public.workspace_files_id_seq to service_role');
      const selectOnly = await tryInsert();
      expect(selectOnly.ok).toBe(false);
      expect(selectOnly.error).toContain('permission denied for sequence');
      expect(await seqVerdict()).toBe('REVIEW-SERVICE-CANNOT-USE-SEQUENCE');
      await db.exec('revoke select on sequence public.workspace_files_id_seq from service_role');

      // USAGE وحدها تكفي — وهي ما يطلبه `nextval` في توثيق PostgreSQL
      await db.exec('grant usage on sequence public.workspace_files_id_seq to service_role');
      expect(await seqVerdict()).toBe('OK');
      expect((await tryInsert()).ok).toBe(true);
    } finally {
      await db.exec('revoke usage on sequence public.workspace_files_id_seq from service_role');
      await db.exec('revoke select on sequence public.workspace_files_id_seq from service_role');
      await db.exec('revoke select, insert, update on public.workspace_files from service_role');
      await db.exec(`delete from public.agent_sessions where id = '${sid}'`);
    }
    // بعد التنظيف: الحكم يعود كما كان — أي أنه يقيس المنح لا شيئًا آخر
    expect(await seqVerdict()).toBe('REVIEW-SERVICE-CANNOT-USE-SEQUENCE');
  }, 60_000);

  it('لوحة النتائج لا تنهار إذا غاب جدول سجل الترحيلات', async () => {
    const scoreboard = executable.find((q) => q.includes('public relations (tables+views)'))!;
    const before = await db.query<{ check_name: string; verdict: string; measured: string }>(scoreboard);
    expect(before.rows.length).toBe(13);
    expect(before.rows.every((r) => typeof r.verdict === 'string' && r.verdict.length > 0)).toBe(true);
    // عتبات اللوحة لا تُنذر كذبًا على قاعدة سليمة: العلاقات موجودة وكائنات الحصص كاملة
    const relations = before.rows.find((r) => r.check_name === 'public relations (tables+views)')!;
    expect(Number(relations.measured)).toBeGreaterThanOrEqual(12);
    expect(relations.verdict).toBe('OK');
    expect(before.rows.find((r) => r.check_name === 'quota objects + ensure fn')!.verdict).toBe('OK');

    // (أ) حالة drive_file_index: الجدول غائب هنا (لا pgvector) ⇒ MISSING-MIGRATION
    const driveOf = (rows: { check_name: string; measured: string; verdict: string }[]) =>
      rows.find((r) => r.check_name === 'drive_file_index rows (est)')!;
    expect(driveOf(before.rows as never).verdict).toBe('MISSING-MIGRATION');
    expect(driveOf(before.rows as never).measured).toBe('absent');

    // (ب) جدول جديد بلا إحصاءات ⇒ `reltuples = -1`، وهي ليست صفرًا.
    //     (`pg_stat_user_tables` كان خيارًا خاطئًا: لها صفّ بمجرد إنشاء الجدول،
    //      فوجود الصف لا يدلّ على ANALYZE — وهذا ما يثبته السطر التالي.)
    await db.exec('create table public.drive_file_index (id bigint)');
    const statsRowExists = await db.query<{ present: boolean }>(
      "select exists (select 1 from pg_catalog.pg_stat_user_tables where schemaname = 'public' and relname = 'drive_file_index') as present"
    );
    expect(statsRowExists.rows[0]!.present).toBe(true); // الصف موجود… ولا يعني شيئًا
    const noStats = driveOf(
      (await db.query<{ check_name: string; measured: string; verdict: string }>(scoreboard)).rows
    );
    expect(noStats.measured).toBe('reltuples=-1');
    expect(noStats.verdict).toBe('INFO-STATS-NOT-COLLECTED-YET');

    // (ج) بعد ANALYZE والجدول فارغ ⇒ «اقرأ العدد الدقيق في (8-ب)»، لا NO-INDEX-YET
    await db.exec('analyze public.drive_file_index');
    const zeroState = driveOf((await db.query<{ check_name: string; measured: string; verdict: string }>(scoreboard)).rows);
    expect(zeroState.measured).toBe('reltuples=0');
    expect(zeroState.verdict).toBe('INFO-CHECK-EXACT-8B');

    // (د) صفّ حقيقي ⇒ تقدير موجب، **ولا يُقرأ** كإثبات فهرسة: الحكم في (8-ب)
    await db.exec('insert into public.drive_file_index (id) values (1)');
    await db.exec('analyze public.drive_file_index');
    const activeState = driveOf((await db.query<{ check_name: string; measured: string; verdict: string }>(scoreboard)).rows);
    expect(activeState.verdict).toBe('ESTIMATE-POSITIVE-CHECK-8B');
    expect(activeState.measured).toBe('reltuples=1');
    await db.exec('drop table public.drive_file_index');

    // إسقاط السجل في قاعدة الاختبار (لا في الإنتاج) وإعادة تشغيل اللوحة
    await db.exec('drop table supabase_migrations.schema_migrations');
    try {
      const after = await db.query<{ check_name: string; measured: string; verdict: string }>(scoreboard);
      const history = after.rows.find((r) => r.check_name === 'migration history table')!;
      expect(history.measured).toBe('ABSENT');
      expect(history.verdict).toBe('REVIEW-NO-HISTORY-TABLE');
      const est = after.rows.find((r) => r.check_name === 'migrations registered (est)')!;
      expect(est.measured).toBe('0');
    } finally {
      await db.exec(`
        create table supabase_migrations.schema_migrations (version text primary key, name text);
      `);
    }
  }, 60_000);

  it('عدّ الحسابات بلا صفّ حصة يعمل بلا كشف أي معرّف', async () => {
    const stmt = executable.find((s) => s.includes('users_without_quota_row'))!;
    const res = await db.query<{ users_without_quota_row: number }>(stmt);
    expect(res.rows[0]!.users_without_quota_row).toBe(2);
    expect(Object.keys(res.rows[0]!)).toEqual(['users_without_quota_row']);
  });
});
