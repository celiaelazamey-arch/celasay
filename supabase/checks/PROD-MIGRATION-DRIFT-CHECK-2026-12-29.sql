-- PROD-MIGRATION-DRIFT-CHECK-2026-12-29.sql — مقارنة سجلّ الترحيلات الحيّ بملفات المستودع، قراءة فقط
--
-- **قبل اللصق:** تأكد أن المشروع المعروض `fjvwinhmqrgpegcpkwwb` (إنتاج
-- celasay.vercel.app). تشغيله على `yqzhgogmtscoqejuxplv` يجاوب سؤالًا آخر:
-- مشروع اللقطة سجّل إصدارات بختم زمني مختلف عن أسماء ملفات المستودع، ولديه
-- صفوف مكررة، فستظهر «فروق» كثيرة ليست انحراف إنتاج.
--
-- **الغرض:** قياسٌ واحد يجيب: أيّ ملفات `supabase/migrations/*.sql` في المستودع
-- (24 ملفًا بتاريخ 2026-12-29) غير مسجّلة في `supabase_migrations.schema_migrations`
-- على مشروع الإنتاج؟ خلفية الأرقام:
--   * 2026-12-22: قياس المالك على fjvw = ‏22/22 مطبّقة (انظر
--     tools/evidence/real-verification-2026-12-06.json ‎→ supabase_production_live).
--   * أُضيف بعدها ملفان: 20261224000000 (عبر PR #296 في 2026-12-24) و
--     20261226000000 (في 2026-12-26). يوثّق docs/PRODUCTION-CLOSURE-PLAN-2026-12-26-AR.md
--     أنهما غير مطبَّقين على الإنتاج لحظة كتابته، خطوة 2 من خطته تنصّ على تطبيقهما
--     بيد المالك ثم توقّع 24 صفًّا. هذا الاستعلام يؤكد أو ينفي تلك الحالة اليوم.
--   * الفحص العميق لكائنات الحصص (RLS/المنح/الدوال) موجود في
--     PROD-QUOTA-VERIFY-2026-12-26.sql — هذا الملف للسجلّ فقط، لا يكرره.
--
-- **قراءة فقط بلا أثر:** لا `insert` ولا `update` ولا `delete` ولا `alter`.
-- يُشغَّل كل استعلام منفصلًا، ولا يُلصق ناتجٌ يحوي مفتاحًا أو JWT (لا يخرج أيٌّ منهما أصلًا).
--
-- **المتوقع اليوم** إن لم يُطبَّق الملفان بعد 2026-12-26: (1) يُظهر صفَّين
-- `missing` هما 20261224000000 و20261226000000 وبقية الصفوف `applied`.
-- إن طبّقهما تكامل GitHub↔Supabase أو المالك يدويًا: 24 صفًّا `applied`،
-- و(2) فارغًا أو به إصدارات يدوية موثقة فقط.


-- 1) جدول الانحراف الكامل: كل نسخة ملفّ في المستودع مقابل سجلّ المشروع الحيّ.
--    المتوقع: عمود status يميّز missing/applied لكل نسخة من الـ24.
with repo(version, name) as (
  values
    ('20261203000000', 'init_schema'),
    ('20261203000001', 'add_user_id_auth'),
    ('20261203145012', 'harden_rls_and_owner_token'),
    ('20261204000000', 'atomic_session_sync'),
    ('20261205000000', 'message_ordering'),
    ('20261206000000', 'user_connectors'),
    ('20261206000001', 'revoke_user_connectors_seq_privs'),
    ('20261206000002', 'revoke_workspace_files_seq_privs'),
    ('20261207000000', 'claim_idempotency'),
    ('20261208000000', 'retention'),
    ('20261209000000', 'purge_user_data'),
    ('20261210000000', 'response_cache'),
    ('20261211000000', 'offline_queue'),
    ('20261212000000', 'semantic_probe_samples'),
    ('20261213000000', 'function_public_execute'),
    ('20261213000001', 'fix_rows_today_revoke'),
    ('20261214000000', 'purge_preview'),
    ('20261215000000', 'personal_workspace'),
    ('20261216000000', 'semantic_probe_daily_permissions'),
    ('20261217000000', 'drive_file_index'),
    ('20261221000000', 'account_entitlements'),
    ('20261222000000', 'workspace_quotas'),
    ('20261224000000', 'workspace_quota_reservations'),
    ('20261226000000', 'workspace_quota_provisioning')
)
select r.version,
       r.name,
       case when m.version is null then 'missing' else 'applied' end as status
from repo r
left join supabase_migrations.schema_migrations m
  on m.version = r.version
order by r.version;


-- 2) إصدارات مسجّلة حيًّا بلا ملفّ مقابل في المستودع (يدوية أو مكررة).
--    المتوقع على fjvw: فارغ، أو صفوف موثقة في حزمة الأدلة فقط.
--    (على yqzh سيظهر الكثير — أختام زمنية وصفوف مكررة معروفة موثقة، لا انحراف إنتاج.)
select version, name, statements
from supabase_migrations.schema_migrations
where version like '202612%'
  and version not in (
    '20261203000000', '20261203000001', '20261203145012', '20261204000000',
    '20261205000000', '20261206000000', '20261206000001', '20261206000002',
    '20261207000000', '20261208000000', '20261209000000', '20261210000000',
    '20261211000000', '20261212000000', '20261213000000', '20261213000001',
    '20261214000000', '20261215000000', '20261216000000', '20261217000000',
    '20261221000000', '20261222000000', '20261224000000', '20261226000000'
  )
order by version;


-- 3) كائنات الملفَّين المعلَّقين المرشَّحين (وجودها ≠ تسجيلها في (1)، وغيابها ≠ العكس).
--    المتوقع إن لم يُطبَّقا بعد: الأعمدة الأربعة null ما عدا workspace_quotas.
--    هذا الاستعلام كتالوج فقط: pg_catalog.to_regclass / to_regprocedure.
select pg_catalog.to_regclass('public.workspace_quotas')                as quotas_22,
       pg_catalog.to_regclass('public.workspace_quota_reservations')    as reservations_24,
       pg_catalog.to_regclass('public.quota_policy')                    as policy_26,
       pg_catalog.to_regprocedure('public.reserve_workspace_quota(uuid,uuid,bigint)')  as reserve_fn,
       pg_catalog.to_regprocedure('public.release_workspace_quota(uuid,uuid)')          as release_fn,
       pg_catalog.to_regprocedure('public.ensure_workspace_quota(uuid)')                as ensure_fn;
