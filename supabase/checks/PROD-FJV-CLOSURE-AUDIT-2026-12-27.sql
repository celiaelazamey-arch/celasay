-- PROD-FJV-CLOSURE-AUDIT-2026-12-27.sql — تدقيق إغلاق الإنتاج على `fjvwinhmqrgpegcpkwwb`
-- ============================================================================
-- **قراءة فقط. لا يغيّر شيئًا. لا يُدرج ولا يُحدّث ولا يُنشئ ولا يُسقط.**
--
-- **لماذا هذا الملف:** قياس 2026-12-27 أثبت أن الإنتاج يعمل على
-- `fjvwinhmqrgpegcpkwwb` (الدليل: redirect_uri في بدء دخول Google)، بينما موصل
-- Supabase يرى `yqzhgogmtscoqejuxplv` ويرفض `fjv` بـ403. النتيجة: كل ما قِيس
-- حتى اليوم (22 ترحيلًا · 4 كائنات غائبة · drive_file_index = 0) يصف **بيئة
-- تطوير**، لا الإنتاج. هذا الملف يحوّل «حالة الإنتاج» من استنتاج إلى أرقام.
--
-- **مرافقه:** docs/PRODUCTION-CLOSURE-AUDIT-2026-12-27-AR.md §3 و§8 (البند P0-2).
--
-- ----------------------------------------------------------------------------
-- **قبل أول لصقة — شاهدان للهوية، ولا يُقبل واحد:**
--   (أ) اسم المشروع أعلى SQL Editor في لوحة Supabase = `fjvwinhmqrgpegcpkwwb`.
--       تشغيل هذا الملف على مشروع آخر يعطي أرقامًا صحيحة لسؤال آخر، وهذا أخطر
--       من خطأ صريح لأنه يبدو صحيحًا.
--   (ب) بصمة الاستعلام (1): إن خرج `LIKELY-DEV-SNAPSHOT-YQZH` فـ**توقف** ولا
--       ترسل الناتج؛ نحن نفحص المشروع الخطأ.
--   PostgreSQL لا يعيد معرّف مشروع Supabase في أي دالة قياسية، فالبصمة
--   **تمييزية** لا إثباتية: تعتمد على كائنات موجودة في `fjv` وغائبة عن `yqzh`
--   (مقيسة فعليًا في 2026-12-27). الشاهد (أ) يبقى الحاكم.
--
-- ----------------------------------------------------------------------------
-- **قواعد التنفيذ (خمس، لا تُخالَف):**
--   1. استعلام واحد في المرة. لا تُلصق الملف كاملًا.
--   2. الترتيب: (1) ← (2) ← (3). إن لم يكن (1) `LIKELY-PRODUCTION-FJV` توقف.
--      ثم 4 · 5 · 6 · 7 · 8 · 9 · 10 (الترتيب بينها حرّ).
--   3. لا تُرسل ناتجًا يحتوي مفتاحًا أو JWT أو بريدًا أو معرّف مستخدم. هذه
--      الاستعلامات لا تُخرجها أصلًا: كلها أعداد وأسماء كائنات وأعلام boolean.
--      ما يمسّ `auth.users` هو `count(*)` فقط (استعلام 7-ج).
--   4. لا تفسّر `null` على أنه `false`: `null` في أعمدة الصلاحيات يعني «الكائن
--      غائب» أو «الدور غير موجود». الغياب إجابة، لا خطأ.
--   5. أرسل **جدول الأرقام** (§قالب الإرجاع في آخر الملف) لا لقطة شاشة.
--
-- ----------------------------------------------------------------------------
-- **لماذا «قراءة فقط» هنا ليست خلوًّا من كلمات محجوزة:** `select` يستطيع استدعاء
-- دالة ذات أثر جانبي، فالضمان هو **قائمة الدوال المستدعاة**. في هذا الملف:
--     pg_catalog.current_database · pg_catalog.current_setting ·
--     pg_catalog.to_regclass · pg_catalog.to_regprocedure ·
--     pg_catalog.has_table_privilege · pg_catalog.has_sequence_privilege ·
--     pg_catalog.has_function_privilege · pg_catalog.has_schema_privilege ·
--     pg_catalog.aclexplode · pg_catalog.acldefault
-- وكلها مؤهَّلة بـ`pg_catalog.` كي لا يُظلِّلها تعريف في `public` عبر
-- `search_path` (الخطر العملي عند التشغيل على مشروع حيّ). وتُستعمل معها
-- تجميعات PostgreSQL المدمجة وحدها (`count` · `min` · `max`) وكلمة `coalesce`.
-- **ولا يُستدعى أي دالة معرَّفة في `public`** — لا سياسة، ولا بذر، ولا حفظ جلسة.
--
-- **تحقّق التنفيذ (2026-12-27):** كل استعلام في هذا الملف نُفِّذ فعليًا على
-- PostgreSQL عبر PGlite بعد تطبيق **24/24** ترحيلًا من `supabase/migrations/`،
-- مع نموذج أدوار Supabase (`anon` · `authenticated` · `service_role` بـBYPASSRLS).
-- النتيجة: كل الاستعلامات تُنفَّذ وتُخرج صفوفًا، ما عدا (8-ب) فهو **مشروط بوجود
-- `drive_file_index`** كما هو معلن تحته (والترحيل 20261217 يتجاوز إنشاء الجدول
-- إذا غاب امتداد `vector` — ولهذا يقيس (8-ج) الامتداد نفسه). الحارس الدائم:
-- `tests/prodClosureAuditSql.test.ts`.
--
-- **تحقّق الحكم نفسه (لا التنفيذ فقط):** الحارس يمنح صلاحيات خطرة **فعلًا** على
-- قاعدة الاختبار ثم يسحبها: `grant truncate` لـanon ⇒ (4) تنقلب إلى
-- `ACTION-REVOKE` و`privileges_granted > 0`؛ `grant usage, select` على تتابع ⇒
-- (4-د) تنقلب إلى `ACTION-REVOKE`؛ `grant execute on all functions` ⇒ (9) و(9-ج)
-- و(10) تنقلب إلى `ACTION-REVOKE-EXECUTE`. ثم بعد السحب تعود `OK`. أي أن `OK`
-- هنا **نتيجة فحص**، لا نتيجة غياب فحص. ويُسقط الاختبار اللوحة (10) إذا غاب
-- `supabase_migrations.schema_migrations` ويقرأ `REVIEW-NO-HISTORY-TABLE`.
--
-- **حدود معلنة:** هذا الملف يقيس **المخطط والصلاحيات والعدّادات**. لا يقيس
-- إعدادات لوحة Supabase (Auth → Google/disable_signup) ولا متغيّرات Vercel؛
-- تلك تُقاس من لوحتها، وهي مذكورة في §8 من التقرير بأسمائها.
-- ============================================================================


-- ============================================================================
-- (1) هوية المشروع — بصمة تمييزية  [فحص: هوية قاعدة البيانات]
--     المتوقع على `fjv`: verdict = LIKELY-PRODUCTION-FJV
--     أي قيمة أخرى ⇒ توقف وأبلغ قبل أي استعلام آخر.
-- ============================================================================
with rel as (
  select count(*) filter (where c.relkind in ('r', 'p'))            as tables,
         count(*) filter (where c.relkind = 'v')                    as views,
         count(*) filter (where c.relkind = 'S')                    as sequences
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'S')
), fp as (
  select pg_catalog.current_database()                        as db,
         pg_catalog.current_setting('server_version')         as pg_version,
         rel.tables, rel.views, rel.sequences,
         pg_catalog.to_regclass('public.workspace_quotas')              is not null as has_workspace_quotas,
         pg_catalog.to_regclass('public.workspace_quota_reservations')  is not null as has_reservations,
         pg_catalog.to_regclass('public.quota_policy')                  is not null as has_quota_policy,
         pg_catalog.to_regclass('public.account_entitlements')          is not null as has_account_entitlements,
         pg_catalog.to_regclass('public.drive_file_index')              is not null as has_drive_file_index,
         pg_catalog.to_regclass('public.response_cache')                is not null as has_response_cache,
         pg_catalog.to_regclass('public.offline_agent_queue')           is not null as has_offline_queue,
         exists (select 1 from pg_catalog.pg_extension x where x.extname = 'vector') as has_pgvector
  from rel
)
select fp.*,
       -- التمييز يقوم على كائنين اثنين فقط: `workspace_quotas` و`account_entitlements`
       -- (غائبان عن `yqzh` بالقياس، وحاضران على `fjv` بقياس المالك). أما
       -- `response_cache` و`offline_agent_queue` فوجودهما **مشروط بامتداد vector**
       -- في ترحيلاتهما، فلا يصلحان مِرساةً للهوية — يُعرضان كإشارة إضافية فقط.
       case
         when fp.has_workspace_quotas and fp.has_account_entitlements
           then 'LIKELY-PRODUCTION-FJV'
         when not fp.has_workspace_quotas and fp.tables = 9
           then 'LIKELY-DEV-SNAPSHOT-YQZH'
         else 'AMBIGUOUS-STOP-AND-REPORT'
       end as verdict
from fp;

-- كيف يُقرأ: `yqzh` (مقيس 2026-12-27) = 9 جداول · بلا الكائنات الأربعة ·
-- بلا `account_entitlements`. و`fjv` = `workspace_quotas` و`account_entitlements`
-- موجودان (قياس المالك 2026-12-26 و2026-12-21)، و`response_cache` و
-- `offline_agent_queue` مقروءان في الإنتاج (/api/health ⇒ subsystem active).


-- ============================================================================
-- (2) جرد الكائنات في public  [فحص: هوية + تغطية]
--     المتوقع: 13 جدولًا (كل ما تُنشئه الترحيلات على مشروع مكتمل) وview واحد
--     `semantic_probe_daily`. أي كائن غير متوقع هنا = مراجعة قبل أي ترحيل.
-- ============================================================================
select c.relkind,
       case c.relkind when 'r' then 'table' when 'p' then 'partitioned table'
                      when 'v' then 'view' when 'm' then 'matview'
                      when 'S' then 'sequence' else c.relkind::text end as kind,
       count(*) as objects,
       pg_catalog.string_agg(c.relname, ', ' order by c.relname) as names
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'S')
group by c.relkind
order by c.relkind;


-- ============================================================================
-- (3) RLS — الحالة لكل جدول  [فحص: RLS]
--     المتوقع على التصميم الحالي: لكل جدول rls = true · forced = false ·
--     policies = 0 (منع افتراضي، والقراءة عبر service_role في الخادم فقط).
--     `verdict` هنا لا يحكم على «صفر سياسات» بل على **غياب RLS**، لأن الصفر
--     هو التصميم (الشجرة: صفر `CREATE POLICY` في 24 ملف ترحيل).
-- ============================================================================
select c.relname                                                        as tbl,
       c.relrowsecurity                                                 as rls_enabled,
       c.relforcerowsecurity                                            as rls_forced,
       (select count(*) from pg_catalog.pg_policies p
         where p.schemaname = 'public' and p.tablename = c.relname)     as policies,
       c.reltuples::bigint                                             as est_rows,
       case when not c.relrowsecurity then 'ACTION-ENABLE-RLS'
            when (select count(*) from pg_catalog.pg_policies p
                   where p.schemaname = 'public' and p.tablename = c.relname) > 0
              then 'REVIEW-UNEXPECTED-POLICIES'
            else 'OK' end                                              as verdict
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p')
order by c.relname;

-- ملاحظة قراءة: `est_rows = -1` يعني «لم تُحلَّل الإحصاءات بعد»، لا صفرًا.
-- الأعداد الفعلية تأتي من الاستعلام (7-ج) وما بعده.


-- ============================================================================
-- (4) الصلاحيات — الجداول كما يراها `anon`  [فحص: الصلاحيات]
--     **السبع كلها، لا الأربع:** SELECT · INSERT · UPDATE · DELETE · TRUNCATE ·
--     REFERENCES · TRIGGER، ومعها MAINTAIN (PostgreSQL 17+، محروسة بإصدار الخادم
--     كي لا تفشل على إصدار أقدم). ترك واحدة خارج الفحص يجعل `OK` تعني «لم نفحصها»،
--     وهذا ما مُنع صراحةً.
--     المتوقع: كل الأعمدة false · privileges_granted = 0 · verdict = OK.
-- ============================================================================
select c.relname                                                              as tbl,
       pg_catalog.has_table_privilege('anon', c.oid, 'select')                as can_select,
       pg_catalog.has_table_privilege('anon', c.oid, 'insert')                as can_insert,
       pg_catalog.has_table_privilege('anon', c.oid, 'update')                as can_update,
       pg_catalog.has_table_privilege('anon', c.oid, 'delete')                as can_delete,
       pg_catalog.has_table_privilege('anon', c.oid, 'truncate')              as can_truncate,
       pg_catalog.has_table_privilege('anon', c.oid, 'references')            as can_references,
       pg_catalog.has_table_privilege('anon', c.oid, 'trigger')               as can_trigger,
       case when pg_catalog.current_setting('server_version_num')::int >= 170000
            then pg_catalog.has_table_privilege('anon', c.oid, 'maintain') end as can_maintain,
       (pg_catalog.has_table_privilege('anon', c.oid, 'select')::int
      + pg_catalog.has_table_privilege('anon', c.oid, 'insert')::int
      + pg_catalog.has_table_privilege('anon', c.oid, 'update')::int
      + pg_catalog.has_table_privilege('anon', c.oid, 'delete')::int
      + pg_catalog.has_table_privilege('anon', c.oid, 'truncate')::int
      + pg_catalog.has_table_privilege('anon', c.oid, 'references')::int
      + pg_catalog.has_table_privilege('anon', c.oid, 'trigger')::int
      + coalesce((case when pg_catalog.current_setting('server_version_num')::int >= 170000
                       then pg_catalog.has_table_privilege('anon', c.oid, 'maintain')::int end), 0)
       )                                                                     as privileges_granted,
       -- منح صريح للدور العام PUBLIC (grantee = 0) — يمنح كل الأدوار ضمنًا
       (select count(*) from pg_catalog.aclexplode(
                 coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))) a
         where a.grantee = 0)                                                 as public_grants,
       case when
              pg_catalog.has_table_privilege('anon', c.oid, 'select')
           or pg_catalog.has_table_privilege('anon', c.oid, 'insert')
           or pg_catalog.has_table_privilege('anon', c.oid, 'update')
           or pg_catalog.has_table_privilege('anon', c.oid, 'delete')
           or pg_catalog.has_table_privilege('anon', c.oid, 'truncate')
           or pg_catalog.has_table_privilege('anon', c.oid, 'references')
           or pg_catalog.has_table_privilege('anon', c.oid, 'trigger')
           or coalesce((case when pg_catalog.current_setting('server_version_num')::int >= 170000
                              then pg_catalog.has_table_privilege('anon', c.oid, 'maintain') end), false)
               then 'ACTION-REVOKE'
            when (select count(*) from pg_catalog.aclexplode(
                        coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))) a
                    where a.grantee = 0) > 0
               then 'ACTION-REVOKE-PUBLIC'
            else 'OK' end                                                     as verdict
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p', 'v')
order by c.relname;


-- 4-ب) الصلاحيات — الجداول كما يراها `authenticated` (نفس السبع + MAINTAIN).
--       المتوقع: كل الأعمدة false · privileges_granted = 0 · verdict = OK.
--       (مستخدم مسجَّل لا يقرأ صفًّا واحدًا مباشرةً: كل القراءة عبر /api/*.)
select c.relname                                                                 as tbl,
       pg_catalog.has_table_privilege('authenticated', c.oid, 'select')           as can_select,
       pg_catalog.has_table_privilege('authenticated', c.oid, 'insert')           as can_insert,
       pg_catalog.has_table_privilege('authenticated', c.oid, 'update')           as can_update,
       pg_catalog.has_table_privilege('authenticated', c.oid, 'delete')           as can_delete,
       pg_catalog.has_table_privilege('authenticated', c.oid, 'truncate')         as can_truncate,
       pg_catalog.has_table_privilege('authenticated', c.oid, 'references')       as can_references,
       pg_catalog.has_table_privilege('authenticated', c.oid, 'trigger')          as can_trigger,
       case when pg_catalog.current_setting('server_version_num')::int >= 170000
            then pg_catalog.has_table_privilege('authenticated', c.oid, 'maintain') end as can_maintain,
       (pg_catalog.has_table_privilege('authenticated', c.oid, 'select')::int
      + pg_catalog.has_table_privilege('authenticated', c.oid, 'insert')::int
      + pg_catalog.has_table_privilege('authenticated', c.oid, 'update')::int
      + pg_catalog.has_table_privilege('authenticated', c.oid, 'delete')::int
      + pg_catalog.has_table_privilege('authenticated', c.oid, 'truncate')::int
      + pg_catalog.has_table_privilege('authenticated', c.oid, 'references')::int
      + pg_catalog.has_table_privilege('authenticated', c.oid, 'trigger')::int
      + coalesce((case when pg_catalog.current_setting('server_version_num')::int >= 170000
                       then pg_catalog.has_table_privilege('authenticated', c.oid, 'maintain')::int end), 0)
       )                                                                          as privileges_granted,
       case when
              pg_catalog.has_table_privilege('authenticated', c.oid, 'select')
           or pg_catalog.has_table_privilege('authenticated', c.oid, 'insert')
           or pg_catalog.has_table_privilege('authenticated', c.oid, 'update')
           or pg_catalog.has_table_privilege('authenticated', c.oid, 'delete')
           or pg_catalog.has_table_privilege('authenticated', c.oid, 'truncate')
           or pg_catalog.has_table_privilege('authenticated', c.oid, 'references')
           or pg_catalog.has_table_privilege('authenticated', c.oid, 'trigger')
           or coalesce((case when pg_catalog.current_setting('server_version_num')::int >= 170000
                              then pg_catalog.has_table_privilege('authenticated', c.oid, 'maintain') end), false)
               then 'ACTION-REVOKE'
            else 'OK' end                                                          as verdict
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p', 'v')
order by c.relname;


-- 4-ج) الصلاحيات — الجداول كما يراها `service_role` (الخادم وحده يعمل بها).
--       المتوقع: can_select = true لكل جدول (وإلا فالمسار معطّل)، و can_delete
--       = false على جداول الحصص الثلاثة (الترحيلات تسحبه صراحةً).
select c.relname                                                        as tbl,
       pg_catalog.has_table_privilege('service_role', c.oid, 'select')   as can_select,
       pg_catalog.has_table_privilege('service_role', c.oid, 'insert')   as can_insert,
       pg_catalog.has_table_privilege('service_role', c.oid, 'update')   as can_update,
       pg_catalog.has_table_privilege('service_role', c.oid, 'delete')   as can_delete,
       pg_catalog.has_table_privilege('service_role', c.oid, 'truncate') as can_truncate,
       case when not pg_catalog.has_table_privilege('service_role', c.oid, 'select')
              then 'REVIEW-SERVICE-CANNOT-READ'
            when c.relname in ('workspace_quotas', 'workspace_quota_reservations', 'quota_policy')
             and pg_catalog.has_table_privilege('service_role', c.oid, 'delete')
              then 'REVIEW-DELETE-NOT-REVOKED'
            else 'OK' end                                               as verdict
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p', 'v')
order by c.relname;


-- 4-د) التتابعات (sequences) — الصلاحيات الثلاث، لا USAGE وحدها.
--       ترحيلان في الشجرة يسحبانها صراحةً (`revoke_*_seq_privs`).
--       المتوقع: anon/auth = false في USAGE وSELECT وUPDATE · service_role = true.
--       ودقّة لازمة: `nextval` يحتاج USAGE أو UPDATE، أما SELECT فيكفي `currval`
--       وحده — أي أن `service_select = true` مع `service_usage = false` لا تعني
--       أن الإدراج يعمل (أثبتها اختبار الحارس: منح SELECT وحده أبقى الإدراج فاشلًا).
--       `REVIEW-SERVICE-CANNOT-USE-SEQUENCE` ليس تسرّبًا: هو مسار كتابة قائم فعليًا.
--       `POST /api/supabase` ← `sync_owned_session` (SECURITY INVOKER) ←
--       `insert into public.workspace_files (session_id, path, language, content)`
--       بلا `id`، والعمود `bigserial` — أي أن `nextval('workspace_files_id_seq')`
--       يُنفَّذ بصلاحية المُنادي (`service_role`)، ويحتاج USAGE أو UPDATE على التتابع.
--       ملاحظة قياس مهمة: مشاريع Supabase تُنشأ بمنح افتراضي لـ`service_role` قد
--       يجعل هذه القيمة `true` على `fjv` رغم غيابها في PostgreSQL المجرّد؛ لذلك
--       **لا يُستنتج من الشجرة**: يُقرأ من هذا الصف على الإنتاج.
--       لا يكفي USAGE: `select` على التتابع يكشف آخر قيمة، و`update` يحرّكها.
select c.relname                                                              as seq,
       pg_catalog.has_sequence_privilege('anon', c.oid, 'usage')              as anon_usage,
       pg_catalog.has_sequence_privilege('anon', c.oid, 'select')             as anon_select,
       pg_catalog.has_sequence_privilege('anon', c.oid, 'update')             as anon_update,
       pg_catalog.has_sequence_privilege('authenticated', c.oid, 'usage')     as auth_usage,
       pg_catalog.has_sequence_privilege('authenticated', c.oid, 'select')    as auth_select,
       pg_catalog.has_sequence_privilege('authenticated', c.oid, 'update')    as auth_update,
       pg_catalog.has_sequence_privilege('service_role', c.oid, 'usage')      as service_usage,
       pg_catalog.has_sequence_privilege('service_role', c.oid, 'select')     as service_select,
       pg_catalog.has_sequence_privilege('service_role', c.oid, 'update')     as service_update,
       case when pg_catalog.has_sequence_privilege('anon', c.oid, 'usage')
                  or pg_catalog.has_sequence_privilege('anon', c.oid, 'select')
                  or pg_catalog.has_sequence_privilege('anon', c.oid, 'update')
                  or pg_catalog.has_sequence_privilege('authenticated', c.oid, 'usage')
                  or pg_catalog.has_sequence_privilege('authenticated', c.oid, 'select')
                  or pg_catalog.has_sequence_privilege('authenticated', c.oid, 'update')
               then 'ACTION-REVOKE'
            -- تسرّب ≠ تعطّل: الثاني ليس خطر أمني بل احتمال فشل الكتابة التي
            -- تعتمد على nextval. نفصلهما كي لا يُقرأ أحدهما مكان الآخر.
            when not pg_catalog.has_sequence_privilege('service_role', c.oid, 'usage')
             and not pg_catalog.has_sequence_privilege('service_role', c.oid, 'update')
               then 'REVIEW-SERVICE-CANNOT-USE-SEQUENCE'
            else 'OK' end                                                   as verdict
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'S'
order by c.relname;


-- 4-هـ) صلاحية المخطط نفسه — **معلوماتي، ولا يُعدّ خطرًا بذاته.**
--       Supabase يمنح `usage` على `public` لـanon/authenticated افتراضيًا، و`true`
--       هنا **طبيعي**: الصلاحية على المخطط لا تعطي قراءة صفّ واحد. الخطر الفعلي
--       محصور في منح الجداول (4 و4-ب) والتتابعات (4-د) ودوال `public` (9).
--       لذلك لا يوجد عمود verdict هنا عن قصد — لا اختراع فشل من قيمة طبيعية.
select pg_catalog.has_schema_privilege('anon',          'public', 'usage') as anon_usage,
       pg_catalog.has_schema_privilege('authenticated', 'public', 'usage') as auth_usage,
       pg_catalog.has_schema_privilege('service_role',  'public', 'usage') as service_usage,
       'informational — judge by (4), (4-ب), (4-د) and (9), not by this row' as note;


-- (5) الترحيلات — السجل الفعلي  [فحص: الترحيلات]
--     المتوقع على `fjv`: صفوف بلا اسم مكرر، وفيها النسخ 20261222 · 20261224
--     · 20261226 (الحصص) و20261221 (account_entitlements).
--     على `yqzh` (للمقارنة فقط): 22 صفًّا، وفيها أسماء مكرّرة (`atomic_session_sync`
--     و`purge_preview` مرتين)، وبلا 20261221/22/24/26.
-- ============================================================================
select pg_catalog.to_regclass('supabase_migrations.schema_migrations')
         is not null as history_table_exists;

-- 5-ب) كل صفوف السجل (أسماء ونسخ فقط — لا نصوص SQL).
--      إن أعاد خطأ «relation does not exist»: المشروع لم يُدار بـCLI، وهذا بذاته
--      إجابة (طريقة إدارة المخطط مختلفة عن المستودع) — أبلغ بها ولا تستنتج غيرها.
select version, name
from supabase_migrations.schema_migrations
order by version;

-- 5-ج) أسماء مكرّرة (نفس الترحيل مسجَّل مرتين) — المتوقع: duplicates = 0.
--      صيغة العدد لا صيغة القائمة: استعلام بلا صفوف يُقرأ خطأً «لم يعمل».
select count(*) as duplicate_names
from (select m.name
        from supabase_migrations.schema_migrations m
       group by m.name
      having count(*) > 1) dup;

-- 5-د) أربعة ترحيلات الحصص والاستحقاقات: مسجّلة أم لا؟ (أربعة صفوف دائمًا)
select wanted.version, wanted.name,
       exists (select 1 from supabase_migrations.schema_migrations m
                where m.version = wanted.version)          as registered,
       case when exists (select 1 from supabase_migrations.schema_migrations m
                          where m.version = wanted.version)
            then 'OK' else 'MISSING-ON-THIS-PROJECT' end as verdict
from (values ('20261221000000', 'account_entitlements'),
             ('20261222000000', 'workspace_quotas'),
             ('20261224000000', 'workspace_quota_reservations'),
             ('20261226000000', 'workspace_quota_provisioning')) as wanted(version, name)
order by wanted.version;


-- ============================================================================
-- (6) الحصص — الوجود والصلاحيات  [فحص: الحصص]
--     المتوقع: الكائنات الأربعة موجودة · RLS مفعّل عليها · صفر سياسات ·
--     الخمس دوال موجودة · anon/authenticated بلا تنفيذ · service_role ينفّذ.
-- ============================================================================
select pg_catalog.to_regclass('public.workspace_quotas')                  as workspace_quotas,
       pg_catalog.to_regclass('public.workspace_quota_reservations')      as reservations,
       pg_catalog.to_regclass('public.quota_policy')                      as quota_policy,
       pg_catalog.to_regprocedure('public.ensure_workspace_quota(uuid)')  as ensure_workspace_quota,
       pg_catalog.to_regprocedure('public.reserve_workspace_quota(uuid,uuid,bigint)') as reserve_workspace_quota,
       pg_catalog.to_regprocedure('public.release_workspace_quota(uuid,uuid)') as release_workspace_quota,
       pg_catalog.to_regprocedure('public.consume_workspace_quota(uuid,bigint)')       as consume_workspace_quota,
       pg_catalog.to_regprocedure('public.admin_set_account_entitlement(uuid,text,text,bigint,uuid,text)') as admin_set_entitlement;

-- ملاحظة: إن خرج `null` في دالة من الدوال الخمس فالتوقيع (signature) مختلف في
-- هذا المشروع. هذا احتمال حقيقي لا خطأ في الاستعلام — الشاهد الحاسم حينها هو
-- الاستعلام (6-ب) بالاسم وحده.


-- 6-ب) دوال الحصص بالاسم (متعدد التوقيعات = أكثر من صف، وهذا نفسه معلومة).
select p.proname                                                            as fn,
       pg_catalog.pg_get_function_identity_arguments(p.oid)                 as signature,
       p.prosecdef                                                          as security_definer,
       pg_catalog.has_function_privilege('anon',          p.oid, 'execute') as anon_exec,
       pg_catalog.has_function_privilege('authenticated', p.oid, 'execute') as auth_exec,
       pg_catalog.has_function_privilege('service_role',  p.oid, 'execute') as service_exec,
       case when pg_catalog.has_function_privilege('anon', p.oid, 'execute')
                  or pg_catalog.has_function_privilege('authenticated', p.oid, 'execute')
               then 'ACTION-REVOKE-EXECUTE'
            when not pg_catalog.has_function_privilege('service_role', p.oid, 'execute')
               then 'REVIEW-SERVICE-CANNOT-EXECUTE'
            else 'OK' end                                                    as verdict
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('ensure_workspace_quota', 'reserve_workspace_quota',
                    'release_workspace_quota', 'consume_workspace_quota',
                    'admin_set_account_entitlement')
order by p.proname, signature;


-- 6-ج) حالة الجداول الثلاثة: RLS + صفر منح خارج service_role.
select c.relname                                        as tbl,
       c.relrowsecurity                                 as rls_enabled,
       (select count(*) from pg_catalog.pg_policies p
         where p.schemaname = 'public' and p.tablename = c.relname) as policies,
       pg_catalog.has_table_privilege('service_role', c.oid, 'select') as service_select,
       pg_catalog.has_table_privilege('service_role', c.oid, 'delete') as service_delete,
       case when not c.relrowsecurity then 'ACTION-ENABLE-RLS' else 'OK' end as verdict
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('workspace_quotas', 'workspace_quota_reservations', 'quota_policy')
order by c.relname;


-- ============================================================================
-- (7) البذر — هل السياسة مضبوطة، وكم حسابًا بلا صفّ حصة؟  [فحص: بذر الحصص]
--     المتوقع الآن (قبل قرار المالك): policy_rows = 0 ⇒ الفرض مطفأ والفشل
--     المغلق P0011 قائم. بعد قرار ٥٠ وحدة: policy_rows = 1 · default_limit = 50.
--     هذا الاستعلام **لا يُدرج شيئًا**. الإدراج قرار مالك منفصل.
-- ============================================================================
-- 7-أ) السياسة.
select count(*)                        as policy_rows,
       min(p.default_limit)            as default_limit_min,
       max(p.default_limit)            as default_limit_max,
       max(p.updated_at)::text         as policy_updated_at,
       case when count(*) = 0 then 'PENDING-OWNER-SEED'
            when count(*) = 1 then 'OK'
            else 'REVIEW-MULTIPLE-ROWS' end as verdict
from public.quota_policy p;

-- 7-ب) حجم الحصص القائمة: كم صفّ حصة، وكم استُهلك، وكم حجزًا معلّقًا/محرَّرًا.
--      أعداد فقط: لا معرّف مستخدم ولا بريد.
select count(*)                                              as quota_rows,
       coalesce(sum(q.consumed_units), 0)                    as units_consumed_total,
       coalesce(max(q.consumed_units), 0)                    as units_consumed_max,
       (select count(*) from public.workspace_quota_reservations r
         where r.state = 'consumed')                         as reservations_consumed,
       (select count(*) from public.workspace_quota_reservations r
         where r.state = 'released')                         as reservations_released
from public.workspace_quotas q;

-- 7-ج) كم حسابًا سيصطدم بـ503 إن أُشعل الفرض قبل بذرهم؟  (count فقط — لا صفوف)
select count(*) as users_without_quota_row
from auth.users u
where not exists (select 1 from public.workspace_quotas q where q.user_id = u.id);

select count(*) as users_total from auth.users;

-- ملاحظة ترتيب لا تُخالَف: بذر السياسة (7-أ صفّ واحد) **قبل** إشعال
-- `AGENT_QUOTA_ENFORCEMENT=1`. عكسهما يجعل كل نداء وكيل 503.


-- ============================================================================
-- (8) فهرس Drive  [فحص: Drive Index]
--     المتوقع أصلًا: الجدول موجود، وعدد الصفوف **0** حتى يقع أول فعل فهرسة.
--     يوجد صفّ = الفهرسة تعمل؛ ولا يعني أن كل الملفات مفهرسة.
--     `drive_file_index` قد يكون **غائبًا** على `fjv` (الترحيل 20261217 لم يُقَس
--     هناك). لهذا السبب: (8-أ) آمن دائمًا، و(8-ب) يُشغَّل **فقط** إذا قال (8-أ)
--     إن الجدول موجود — وإلا فسيفشل بخطأ «relation does not exist» وهو متوقع.
-- ============================================================================
-- 8-أ) آمن: وجود الجدول + **تقدير** من الكتالوج (لا يعتمد على وجود الجدول).
--      `pg_class.reltuples = -1` تعني «لم تُجمَع إحصاءات بعد» (ليست صفرًا).
--      و`> 0` تقدير، لا عدد: الحكم النهائي في (8-ب) حيث `count(*)`.
select pg_catalog.to_regclass('public.drive_file_index') is not null as table_exists,
       coalesce((select c.reltuples::bigint
                   from pg_catalog.pg_class c
                   join pg_catalog.pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'public' and c.relname = 'drive_file_index'), -1) as est_rows,
       pg_catalog.to_regclass('public.drive_file_index') is not null
         and coalesce((select c.reltuples
                         from pg_catalog.pg_class c
                         join pg_catalog.pg_namespace n on n.oid = c.relnamespace
                        where n.nspname = 'public' and c.relname = 'drive_file_index'), -1) >= 0
         as stats_collected,
       'estimate — الحكم في (8-ب) حيث count(*)' as note;

-- 8-ب) العدد الفعلي — **يُشغَّل فقط إن كان table_exists = true.**
--      يُخرج عددًا واحدًا، وعدد المستخدمين المفهرسين (عدد فقط لا معرّفات).
select count(*)                       as rows_total,
       count(distinct i.user_id)      as distinct_users,
       min(i.indexed_at)::text        as first_indexed_at,
       max(i.indexed_at)::text        as last_indexed_at,
       case when count(*) = 0 then 'NO-INDEX-YET'
            else 'INDEXING-ACTIVE' end as verdict
from public.drive_file_index i;

-- 8-ج) الشرط التقني للفهرس: هل امتداد pgvector مثبَّت؟ (بدونه لا يُنشأ الجدول أصلًا)
select e.extname, e.extversion
from pg_catalog.pg_extension e
where e.extname in ('vector', 'pg_trgm', 'pgcrypto')
order by e.extname;


-- ============================================================================
-- (9) دوال النظام — الوجود وصلاحية التنفيذ  [فحص: دوال النظام]
--     المتوقع: الثلاث عشرة كلها موجودة · anon_exec/auth_exec = false ·
--     service_exec = true · security_definer = false (invoker) حيث ينصّ الترحيل.
--     `MISSING` هنا يعني ترحيلًا غير مطبَّق على هذا المشروع — وهذا أهم ما يقدمه
--     الملف: خريطة فجوات حقيقية بأسمائها بدل «الترحيلات مطبَّقة».
-- ============================================================================
select wanted.fn                                                          as expected_fn,
       p.oid is not null                                                 as exists,
       p.prosecdef                                                       as security_definer,
       pg_catalog.has_function_privilege('anon',          p.oid, 'execute') as anon_exec,
       pg_catalog.has_function_privilege('authenticated', p.oid, 'execute') as auth_exec,
       pg_catalog.has_function_privilege('service_role',  p.oid, 'execute') as service_exec,
       case when p.oid is null then 'MISSING-MIGRATION'
            when pg_catalog.has_function_privilege('anon', p.oid, 'execute')
              or pg_catalog.has_function_privilege('authenticated', p.oid, 'execute')
              then 'ACTION-REVOKE-EXECUTE'
            when not pg_catalog.has_function_privilege('service_role', p.oid, 'execute')
              then 'REVIEW-SERVICE-CANNOT-EXECUTE'
            else 'OK' end                                                as verdict
from (values ('sync_owned_session'),
             ('purge_expired_data'),
             ('purge_owner_data'),
             ('purge_user_data'),
             ('preview_user_data'),
             ('execute_previewed_purge'),
             ('match_response_cache'),
             ('match_drive_files'),
             ('claim_offline_jobs'),
             ('requeue_stale_offline_jobs'),
             ('semantic_probe_rows_today'),
             ('purge_semantic_probe_samples'),
             ('ensure_personal_workspace')) as wanted(fn)
left join pg_catalog.pg_proc p
       on p.proname = wanted.fn
      and p.pronamespace = (select n.oid from pg_catalog.pg_namespace n where n.nspname = 'public')
order by wanted.fn;

-- ملاحظة: دالة بتوقيعين تعطي صفّين. لا تُعدّها فجوة؛ اقرأ `exists`.


-- 9-ب) **جرد شامل** — كل دالة وإجراء في `public`، لا عيّنة منتقاة.
--      الفرق بين هذا وبين (9): (9) يسأل «هل دوالنا المتوقعة موجودة؟»، وهذا يسأل
--      «هل هناك أي شيء آخر يمكن لـanon/authenticated تنفيذه؟». سؤال ثانٍ لا
--      يغطيه الأول، وبدونه لا يصحّ القول «لا صلاحيات تنفيذ غير مقصودة».
--      المتوقع: anon_exec/auth_exec = false في كل صف · verdict = OK.
--      **الأنواع الأربعة كلها:** f = function · p = procedure · a = aggregate ·
--      w = window. استبعاد a أو w يُنتج `OK` كاذبة: PostgreSQL يمنح EXECUTE على
--      التجميعات ودوال النوافذ، و`ALL FUNCTIONS` يغطيها لكنه **لا يغطي الإجراءات**
--      (تلك تحتاج `ALL PROCEDURES`) — أي أن كل نوع يحتاج فحصًا مستقلًا.
select p.proname                                                              as fn,
       pg_catalog.pg_get_function_identity_arguments(p.oid)                    as signature,
       case p.prokind when 'p' then 'procedure'
                      when 'a' then 'aggregate'
                      when 'w' then 'window'
                      else 'function' end                                      as kind,
       p.prosecdef                                                             as security_definer,
       pg_catalog.has_function_privilege('anon',          p.oid, 'execute')    as anon_exec,
       pg_catalog.has_function_privilege('authenticated', p.oid, 'execute')    as auth_exec,
       pg_catalog.has_function_privilege('service_role',  p.oid, 'execute')    as service_exec,
       -- منح صريح للدور العام PUBLIC (grantee = 0): يسري على anon/authenticated
       -- ضمنًا. نُظهره عمودًا مستقلًا كي لا يعتمد الحكم على استنتاجٍ ضمني.
       (select count(*) from pg_catalog.aclexplode(
                 coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
         where a.grantee = 0 and a.privilege_type = 'EXECUTE')                  as public_exec,
       case when pg_catalog.has_function_privilege('anon', p.oid, 'execute')
              or pg_catalog.has_function_privilege('authenticated', p.oid, 'execute')
              or (select count(*) from pg_catalog.aclexplode(
                         coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
                    where a.grantee = 0 and a.privilege_type = 'EXECUTE') > 0
              then 'ACTION-REVOKE-EXECUTE'
            when not pg_catalog.has_function_privilege('service_role', p.oid, 'execute')
              then 'REVIEW-SERVICE-CANNOT-EXECUTE'
            else 'OK' end                                                      as verdict
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind in ('f', 'p', 'a', 'w')
order by p.proname, signature;


-- 9-ج) ملخّص الجرد — صفّ واحد دائمًا (يعمل على مخطط فارغ أيضًا).
--      **الفرق بين دالة كتبناها ودالة جاءت مع امتداد:** مشاريع Supabase تُثبّت
--      `vector` (وغيره) في مخطط `public`، ودوال الامتدادات تأخذ `EXECUTE` لـ`PUBLIC`
--      افتراضيًا من PostgreSQL نفسه. خلطها بدوالنا يُنتج `ACTION` كاذبة على كل
--      مشروع سليم — أو يخفي دالتنا وسط 118 اسمًا. لذلك يُفصل العدّان:
--        app_*        = دوال الترحيلات (مسؤوليتنا) ⇒ يجب أن تكون 0.
--        extension_*  = دوال الامتدادات (موروثة، قرار تقييدها مشروع مستقل) ⇒ تُعرض ولا تُخفى.
with fn as (
  select p.oid, p.prokind, p.proacl, p.proowner,
         (select e.extname
            from pg_catalog.pg_depend d
            join pg_catalog.pg_extension e on e.oid = d.refobjid
           where d.classid = pg_catalog.to_regclass('pg_catalog.pg_proc')
             and d.objid = p.oid and d.deptype = 'e'
           limit 1)                                                          as ext
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind in ('f', 'p', 'a', 'w')
)
select count(*)                                                                 as functions_total,
       count(*) filter (where fn.ext is null)                                   as app_functions_total,
       count(*) filter (where fn.ext is not null)                               as extension_functions_total,
       count(*) filter (where pg_catalog.has_function_privilege('anon', fn.oid, 'execute'))          as anon_executable,
       count(*) filter (where pg_catalog.has_function_privilege('authenticated', fn.oid, 'execute')) as auth_executable,
       count(*) filter (where fn.ext is null
                          and (pg_catalog.has_function_privilege('anon', fn.oid, 'execute')
                            or pg_catalog.has_function_privilege('authenticated', fn.oid, 'execute'))) as app_executable_by_browser,
       count(*) filter (where fn.ext is not null
                          and (pg_catalog.has_function_privilege('anon', fn.oid, 'execute')
                            or pg_catalog.has_function_privilege('authenticated', fn.oid, 'execute'))) as extension_executable_by_browser,
       count(*) filter (where (select count(*) from pg_catalog.aclexplode(
                                  coalesce(fn.proacl, pg_catalog.acldefault('f', fn.proowner))) a
                                where a.grantee = 0 and a.privilege_type = 'EXECUTE') > 0)   as public_executable,
       count(*) filter (where not pg_catalog.has_function_privilege('service_role', fn.oid, 'execute')) as service_cannot_execute,
       case
         when count(*) filter (where fn.ext is null
                                 and (pg_catalog.has_function_privilege('anon', fn.oid, 'execute')
                                   or pg_catalog.has_function_privilege('authenticated', fn.oid, 'execute'))) > 0
           then 'ACTION-REVOKE-EXECUTE'
         when count(*) filter (where fn.ext is not null
                                 and (pg_catalog.has_function_privilege('anon', fn.oid, 'execute')
                                   or pg_catalog.has_function_privilege('authenticated', fn.oid, 'execute'))) > 0
           then 'REVIEW-EXTENSION-PUBLIC-EXECUTE'
         when count(*) filter (where not pg_catalog.has_function_privilege('service_role', fn.oid, 'execute')) > 0
           then 'REVIEW-SERVICE-CANNOT-EXECUTE'
         else 'OK' end                                                          as verdict
from fn;


-- 9-د) **جرد الدوال المكشوفة بالاسم** — كل دالة يستطيع `anon` أو `authenticated`
--      تنفيذها في `public`، مع نسبة الامتداد ومالكها. صفوف دوالنا المكشوفة (إن
--      وُجدت) تُرتَّب أولًا لتُرى فورًا، ودوال الامتدادات تُعلَّم `EXTENSION-INHERITED`.
--      المتوقع على مشروع سليم: صفر صفوف بـ`ACTION-REVOKE-EXECUTE`.
select p.proname                                                              as fn,
       pg_catalog.pg_get_function_identity_arguments(p.oid)                    as signature,
       case p.prokind when 'p' then 'procedure' when 'a' then 'aggregate'
                      when 'w' then 'window' else 'function' end               as kind,
       (select e.extname
          from pg_catalog.pg_depend d
          join pg_catalog.pg_extension e on e.oid = d.refobjid
         where d.classid = pg_catalog.to_regclass('pg_catalog.pg_proc')
           and d.objid = p.oid and d.deptype = 'e'
         limit 1)                                                              as extension,
       r.rolname                                                              as owner_role,
       pg_catalog.has_function_privilege('anon', p.oid, 'execute')             as anon_exec,
       pg_catalog.has_function_privilege('authenticated', p.oid, 'execute')    as auth_exec,
       pg_catalog.has_function_privilege('service_role', p.oid, 'execute')     as service_exec,
       case
         when (select e.oid from pg_catalog.pg_depend d
                 join pg_catalog.pg_extension e on e.oid = d.refobjid
                where d.classid = pg_catalog.to_regclass('pg_catalog.pg_proc')
                  and d.objid = p.oid and d.deptype = 'e'
                limit 1) is not null
           then 'EXTENSION-INHERITED'
         when pg_catalog.has_function_privilege('anon', p.oid, 'execute')
              or pg_catalog.has_function_privilege('authenticated', p.oid, 'execute')
           then 'ACTION-REVOKE-EXECUTE'
         else 'OK'
       end                                                                     as verdict
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid = p.pronamespace
join pg_catalog.pg_roles r on r.oid = p.proowner
where n.nspname = 'public' and p.prokind in ('f', 'p', 'a', 'w')
  and (pg_catalog.has_function_privilege('anon', p.oid, 'execute')
    or pg_catalog.has_function_privilege('authenticated', p.oid, 'execute'))
order by (p.proname in ('ensure_workspace_quota', 'reserve_workspace_quota',
                        'release_workspace_quota', 'consume_workspace_quota',
                        'admin_set_account_entitlement', 'sync_owned_session',
                        'purge_expired_data')) desc,
         extension nulls first, p.proname;


-- ============================================================================
-- (10) لوحة النتائج — الأرقام التي تُرسل، في استعلام واحد  [فحص: تجميع]
--      كل صف: (الفحص، المقيس، المرجع، verdict). المرجع مكتوب صراحةً، ولا يوجد
--      «PASS» مجرَّد.
--
--      **لا ينهار إذا غاب جدول سجل الترحيلات:** لا يُقرأ
--      `supabase_migrations.schema_migrations` هنا إطلاقًا — قراءته في استعلام
--      واحد تكفي لتُسقط اللوحة كلها بخطأ «relation does not exist». بدلًا من
--      ذلك: `to_regclass` يقول «موجود/غائب» صراحةً، والعدد التقديري من كتالوج
--      الإحصاء (`pg_stat_user_tables`) الذي لا يفشل على جدول غائب. العدد
--      **الدقيق** يبقى في (5-ب)، حيث الخطأ نفسه إجابة.
with t as (
  select count(*) filter (where c.relkind in ('r', 'p'))                    as tables_total,
         count(*) filter (where c.relkind in ('r', 'p')
                            and not c.relrowsecurity)                       as tables_without_rls,
         count(*) filter (where c.relkind = 'v')                            as views_total
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v')
), p as (
  select count(*) as policies_public from pg_catalog.pg_policies where schemaname = 'public'
), g as (
  select count(*) as tables_anon_grants
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v')
    and (pg_catalog.has_table_privilege('anon', c.oid, 'select')
      or pg_catalog.has_table_privilege('anon', c.oid, 'insert')
      or pg_catalog.has_table_privilege('anon', c.oid, 'update')
      or pg_catalog.has_table_privilege('anon', c.oid, 'delete')
      or pg_catalog.has_table_privilege('anon', c.oid, 'truncate')
      or pg_catalog.has_table_privilege('anon', c.oid, 'references')
      or pg_catalog.has_table_privilege('anon', c.oid, 'trigger')
      or coalesce((case when pg_catalog.current_setting('server_version_num')::int >= 170000
                        then pg_catalog.has_table_privilege('anon', c.oid, 'maintain') end), false))
), a as (
  select count(*) as tables_auth_grants
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v')
    and (pg_catalog.has_table_privilege('authenticated', c.oid, 'select')
      or pg_catalog.has_table_privilege('authenticated', c.oid, 'insert')
      or pg_catalog.has_table_privilege('authenticated', c.oid, 'update')
      or pg_catalog.has_table_privilege('authenticated', c.oid, 'delete')
      or pg_catalog.has_table_privilege('authenticated', c.oid, 'truncate')
      or pg_catalog.has_table_privilege('authenticated', c.oid, 'references')
      or pg_catalog.has_table_privilege('authenticated', c.oid, 'trigger')
      or coalesce((case when pg_catalog.current_setting('server_version_num')::int >= 170000
                        then pg_catalog.has_table_privilege('authenticated', c.oid, 'maintain') end), false))
), sq as (
  select count(*) as sequences_exposed
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'S'
    and (pg_catalog.has_sequence_privilege('anon', c.oid, 'usage')
      or pg_catalog.has_sequence_privilege('anon', c.oid, 'select')
      or pg_catalog.has_sequence_privilege('anon', c.oid, 'update')
      or pg_catalog.has_sequence_privilege('authenticated', c.oid, 'usage')
      or pg_catalog.has_sequence_privilege('authenticated', c.oid, 'select')
      or pg_catalog.has_sequence_privilege('authenticated', c.oid, 'update'))
), sqs as (
  select count(*)                                                                     as sequences_total,
         count(*) filter (where not pg_catalog.has_sequence_privilege('service_role', c.oid, 'usage')
                            and not pg_catalog.has_sequence_privilege('service_role', c.oid, 'update'))
                                                                                      as sequences_service_unusable
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'S'
), fn as (
  select count(*) filter (where pg_catalog.has_function_privilege('anon', p.oid, 'execute')
                             or pg_catalog.has_function_privilege('authenticated', p.oid, 'execute'))
           as functions_exposed,
         count(*) filter (where (select count(*) from pg_catalog.aclexplode(
                                    coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
                                  where a.grantee = 0 and a.privilege_type = 'EXECUTE') > 0)
           as functions_public_granted,
         count(*) as functions_total
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind in ('f', 'p', 'a', 'w')
), q as (
  select (pg_catalog.to_regclass('public.workspace_quotas') is not null)::int
       + (pg_catalog.to_regclass('public.workspace_quota_reservations') is not null)::int
       + (pg_catalog.to_regclass('public.quota_policy') is not null)::int
       + (pg_catalog.to_regprocedure('public.ensure_workspace_quota(uuid)') is not null)::int
         as quota_objects_present
), h as (
  select pg_catalog.to_regclass('supabase_migrations.schema_migrations') is not null as history_exists,
         coalesce((select s.n_live_tup from pg_catalog.pg_stat_user_tables s
                    where s.schemaname = 'supabase_migrations'
                      and s.relname = 'schema_migrations'), 0)                    as migrations_est
), d as (
  -- حقائق منفصلة: هل الجدول موجود؟ هل جُمعت إحصاءات؟ وما التقدير؟
  -- `reltuples = -1` هي علامة «لا إحصاءات»؛ و`n_live_tup` كان خيارًا خاطئًا لأن
  -- `pg_stat_user_tables` تعرض صفًّا لكل جدول بمجرد إنشائه، فالوجود لا يعني ANALYZE.
  -- والتقدير الموجب ليس عددًا: الحكم الدقيق في (8-ب) عبر `count(*)`.
  select pg_catalog.to_regclass('public.drive_file_index') is not null                as table_exists,
         coalesce((select c.reltuples::bigint
                     from pg_catalog.pg_class c
                     join pg_catalog.pg_namespace n on n.oid = c.relnamespace
                    where n.nspname = 'public' and c.relname = 'drive_file_index'), -1) as drive_reltuples
)
select 'public relations (tables+views)' as check_name, (t.tables_total + t.views_total)::text as measured,
       '>= 12' as expected,
       case when t.tables_total + t.views_total >= 12 then 'OK' else 'REVIEW' end as verdict from t
union all select 'tables without RLS', t.tables_without_rls::text, '0',
       case when t.tables_without_rls = 0 then 'OK' else 'ACTION-ENABLE-RLS' end from t
union all select 'policies in public', p.policies_public::text, '0 (deny-by-default)',
       case when p.policies_public = 0 then 'OK' else 'REVIEW-UNEXPECTED' end from p
union all select 'tables granting anon (8 privs)', g.tables_anon_grants::text, '0',
       case when g.tables_anon_grants = 0 then 'OK' else 'ACTION-REVOKE' end from g
union all select 'tables granting authenticated (8 privs)', a.tables_auth_grants::text, '0',
       case when a.tables_auth_grants = 0 then 'OK' else 'ACTION-REVOKE' end from a
union all select 'sequences granting anon/auth', sq.sequences_exposed::text, '0',
       case when sq.sequences_exposed = 0 then 'OK' else 'ACTION-REVOKE' end from sq
union all select 'sequences usable by service_role',
       (sqs.sequences_total - sqs.sequences_service_unusable)::text || ' of ' || sqs.sequences_total::text,
       'all',
       case when sqs.sequences_service_unusable = 0 then 'OK'
            else 'REVIEW-SERVICE-CANNOT-USE-SEQUENCE' end from sqs
union all select 'public functions executable by anon/auth', fn.functions_exposed::text,
       '0 of ' || fn.functions_total::text,
       case when fn.functions_exposed = 0 then 'OK' else 'ACTION-REVOKE-EXECUTE' end from fn
union all select 'public functions granted to PUBLIC', fn.functions_public_granted::text,
       '0 of ' || fn.functions_total::text,
       case when fn.functions_public_granted = 0 then 'OK' else 'ACTION-REVOKE-EXECUTE' end from fn
union all select 'quota objects + ensure fn', q.quota_objects_present::text, '4',
       case when q.quota_objects_present = 4 then 'OK' else 'MISSING-MIGRATION' end from q
union all select 'migration history table', case when h.history_exists then 'present' else 'ABSENT' end,
       'present',
       case when not h.history_exists then 'REVIEW-NO-HISTORY-TABLE' else 'OK' end from h
union all select 'migrations registered (est)', h.migrations_est::text, '>= 22 · exact in (5-ب)',
       -- `n_live_tup` من إحصاء الكتالوج: قد يكون 0 قبل أول تحديث إحصاءات، وليس
       -- ذلك فجوة. لا نُحوّل الشك إلى إنذار: 0 مع وجود الجدول = «اقرأ (5-ب)».
       case when not h.history_exists then 'REVIEW-NO-HISTORY-TABLE'
            when h.migrations_est >= 22 then 'OK'
            when h.migrations_est > 0 then 'REVIEW'
            else 'INFO-STATS-NOT-COLLECTED-YET' end from h
union all select 'drive_file_index rows (est)',
       case when not d.table_exists then 'absent'
            else 'reltuples=' || d.drive_reltuples::text end,
       'exact count in (8-ب)',
       case when not d.table_exists  then 'MISSING-MIGRATION'
            when d.drive_reltuples < 0 then 'INFO-STATS-NOT-COLLECTED-YET'
            when d.drive_reltuples = 0 then 'INFO-CHECK-EXACT-8B'
            else 'ESTIMATE-POSITIVE-CHECK-8B' end from d;


-- ============================================================================
-- قالب الإرجاع — املأ هذا وحده وأرسله (لا لقطات، لا معرّفات)
-- ============================================================================
--   identity             : (1) verdict =
--   public_tables        : (2) tables =      · views =      · sequences =
--   tables_without_rls   : (3) =  (يجب 0)
--   policies_in_public   : (3) مجموع policies =  (يجب 0)
--   anon_priv_granted    : (4) مجموع privileges_granted =  (يجب 0) · public_grants =  (يجب 0)
--   auth_priv_granted    : (4-ب) مجموع privileges_granted =  (يجب 0)
--   service_verdicts     : (4-ج) كل صف ≠ OK =
--   sequences_anon_auth  : (4-د) عدد ما verdict ≠ OK =  (يجب 0)
--   migrations_registered: (5) =      · duplicates = (5-ج) =  (يجب 0)
--   quota_objects_present: (6) =  /4
--   quota_policy_rows    : (7-أ) =      · default_limit =
--   quota_rows           : (7-ب) =      · reservations = consumed    / released
--   users_without_quota  : (7-ج) =      من أصل users = (7-د)
--   drive_file_index     : (8-أ) exists =      · est_rows =      · (8-ب) rows =
--   missing_functions    : (9) أسماء ما خرج بـ MISSING-MIGRATION =
--   functions_total      : (9-ج) =      · anon_executable =      · auth_executable =  (يجب 0)
--   scoreboard           : (10) كل صفٍّ verdict ≠ OK =
--
-- **ماذا يعني كل ذلك قبل أي قرار:** الإنتاج على `fjv` يُثبت بـ(1) و(4) و(6).
-- فجوة الترحيلات تُقرأ من (5-د) و(9). حالة الحصص من (7). الفهرسة من (8).
-- وسلامة الصلاحيات من (4) و(4-ب) و(4-د) و(9-ج) — **مجموعها هو ما يجعل `OK`
-- تعني «فُحصت كلها ولم توجد»، لا «لم تُفحص».**
-- لا يُغيَّر أي شيء بناءً على هذا الملف وحده: هو يُنتج أرقامًا، والقرار لك.
