-- PROD-QUOTA-VERIFY-2026-12-26.sql — فحص الحصص على مشروع الإنتاج، قراءة فقط
--
-- **قبل اللصق:** تأكد أن المشروع المعروض `fjvwinhmqrgpegcpkwwb`. تشغيله على
-- `yqzhgogmtscoqejuxplv` يعطي نتيجة صحيحة لسؤال آخر: اللقطة لا تحمل هذه الجداول.
--
-- **قواعد التنفيذ:** كل استعلام منفصلًا. لا تُلصق ناتجًا يحوي مفتاحًا أو JWT —
-- هذه الاستعلامات لا تُخرجه أصلًا.
--
-- **الغرض:** الترحيلات 22 (`workspace_quotas`) و24 (`workspace_quota_reservations`)
-- و25 (`workspace_quota_provisioning`) تُطبَّق تلقائيًا عند دمجها على `main`، لكن
-- «التكامل فعلها» ادّعاء لا قياس. هذه الاستعلامات تحوّله إلى قياس، وتُظهر أيضًا
-- ما إذا كانت `quota_policy` مضبوطة وما إذا كان هناك حسابات بلا صفّ حصة.
--
-- **قراءة فقط بلا أثر:** لا `insert` ولا `update` ولا `delete` ولا `alter` هنا.
-- والاستعلامان (4) و(5) يستدعيان كتالوج فقط:
--   pg_catalog.to_regclass · pg_catalog.has_table_privilege ·
--   pg_catalog.has_function_privilege · pg_catalog.pg_policies (عرض) ·
--   pg_catalog.pg_class · pg_catalog.pg_namespace
-- ومؤهَّلة بـ`pg_catalog.` كي لا يُظلِّلها تعريف في `public`.


-- 1) تسجيل الترحيلات الثلاثة في تاريخ الهجرات.
--    المتوقع: ثلاثة صفوف بالنسخ 20261222 / 20261224 / 20261226.
select version, name
from supabase_migrations.schema_migrations
where version like '2026122%'
order by version;


-- 2) وجود الكائنات الأربعة (جدولان وحصص + دالة بذر).
--    المتوقع: الأعمدة الأربعة غير فارغة (النوع ليس null).
select pg_catalog.to_regclass('public.workspace_quotas')             as workspace_quotas,
       pg_catalog.to_regclass('public.workspace_quota_reservations') as reservations,
       pg_catalog.to_regclass('public.quota_policy')                 as quota_policy,
       pg_catalog.to_regprocedure('public.ensure_workspace_quota(uuid)') as ensure_fn;


-- 3) حالة RLS والسياسات على الجدولين الجديدين.
--    المتوقع: rls = true لكل واحد، و policies = 0 (منعٌ افتراضي بلا سياسات).
select c.relname as tbl,
       c.relrowsecurity as rls,
       (select count(*) from pg_catalog.pg_policies p
         where p.schemaname = 'public' and p.tablename = c.relname) as policies
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('workspace_quotas', 'workspace_quota_reservations', 'quota_policy')
order by c.relname;


-- 4) الصلاحيات: service_role فقط، و anon/authenticated ممنوعان.
--    المتوقع في كل صف: anon_* = false · auth_* = false · service_* = true
--    (وبلا delete لـservice_role على الجدولين).
select c.relname as tbl,
       pg_catalog.has_table_privilege('anon', c.oid, 'select')          as anon_select,
       pg_catalog.has_table_privilege('authenticated', c.oid, 'select') as auth_select,
       pg_catalog.has_table_privilege('service_role', c.oid, 'select')  as service_select,
       pg_catalog.has_table_privilege('service_role', c.oid, 'insert')  as service_insert,
       pg_catalog.has_table_privilege('service_role', c.oid, 'update')  as service_update,
       pg_catalog.has_table_privilege('service_role', c.oid, 'delete')  as service_delete
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('workspace_quotas', 'workspace_quota_reservations', 'quota_policy')
order by c.relname;


-- 5) تنفيذ الدالة: service_role فقط.
--    المتوقع: anon = false · authenticated = false · service_role = true.
select pg_catalog.has_function_privilege('anon', 'public.ensure_workspace_quota(uuid)', 'execute')
         as anon_exec,
       pg_catalog.has_function_privilege('authenticated', 'public.ensure_workspace_quota(uuid)', 'execute')
         as auth_exec,
       pg_catalog.has_function_privilege('service_role', 'public.ensure_workspace_quota(uuid)', 'execute')
         as service_exec;


-- 6) حالة السياسة: هل السقف مضبوط؟ وبكم؟
--    المتوقع الآن: صفر صفوف ⇒ البذر خامل والفشل المغلق P0011 قائم (لا خطر ولا حماية).
--    بعد إدراج صفّ المالك: صفّ واحد بـ default_limit = 50.
--    (هذا الاستعلام لا يُدرج شيئًا. الإدراج قرار المالك: انظر ترويسة الترحيل 25.)
select count(*)          as policy_rows,
       min(default_limit) as default_limit
from public.quota_policy;


-- 7) حجم البذر المطلوب للحسابات القائمة (لا يُبذر شيئًا، يعدّ فقط).
--    يُشغَّل بعد تأكيد وجود `workspace_quotas` في (2). الرقم = عدد من سيصطدم بـ503
--    إن أُشعل الفرض قبل بذرهم.
select count(*) as users_without_quota_row
from auth.users u
where not exists (select 1 from public.workspace_quotas q where q.user_id = u.id);
