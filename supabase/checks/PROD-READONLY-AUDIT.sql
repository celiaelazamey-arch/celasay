-- PROD-READONLY-AUDIT.sql — فحص مشروع الإنتاج Supabase، قراءة فقط
--
-- لماذا هذا الملف: الإنتاج يخدم عبر مشروع Supabase مختلف عن المشروع الذي يراه
-- موصل Supabase (الدليل: redirect_uri في بدء دخول Google = fjvwinhmqrgpegcpkwwb).
-- والموصل يرفض ذلك المشروع بـ403، فنتحقق منه بيد المالك عبر SQL Editor.
--
-- **قبل اللصق:** تأكد أن شريط العنوان/المشروع يعرض `fjvwinhmqrgpegcpkwwb`.
-- تشغيلها على المشروع الخطأ يعطي نتيجة مضللة تبدو صحيحة.
--
-- **قواعد التنفيذ:**
--   1. كل استعلام يُشغَّل منفصلًا (لا تشغّل الملف كاملًا دفعة واحدة).
--   2. عند ضيق الوقت: **2 و4 أولًا** — هما المخاطرة الأمنية — ثم 1 → 3 → 5 → 6.
--   3. لا تُلصق ناتجًا يحتوي مفتاحًا أو JWT. هذه الاستعلامات لا تُخرجه أصلًا.
--
-- **لماذا «قراءة فقط» هنا ليست مجرد خلوّ من كلمات محجوزة:**
--   `select` نظريًا يستطيع استدعاء دالة لها أثر جانبي، فالضمان ليس الكلمة بل
--   **قائمة الدوال المستدعاة**. في هذا الملف خمس فقط، وكلها كتالوجية:
--     pg_catalog.to_regclass · pg_catalog.has_table_privilege ·
--     pg_catalog.has_function_privilege · pg_catalog.aclexplode ·
--     pg_catalog.acldefault
--   وكل المراجع مؤهَّلة بـ`pg_catalog.` حتى لا يُظلِّلها تعريف في `public`
--   عبر `search_path` (هذا هو الخطر الحقيقي في تشغيل SQL على مشروع حيّ).
--   ولا يُستدعى أي دالة معرّفة في `public`.
--
-- ما تحسمه هذه الاستعلامات: هل غياب `response_cache` و`offline_agent_queue` في
-- الإنتاج حقيقي (فتكون الذاكرة الدلالية والطابور معطّلين بصمت)، وحالة RLS في
-- مشروع الإنتاج — وهي الحالة التي وثّقناها حتى الآن على مشروع آخر فقط.


-- 2) الجداول القائمة: RLS مفعّل؟ وهل anon يستطيع القراءة/الكتابة مباشرة؟
--    المتوقع الآمن: rls = true لكل الجداول، و anon_select/anon_insert = false.
--    (يُشغَّل أولًا مع (4) عند ضيق الوقت.)
select c.relname                                     as tbl,
       c.relrowsecurity                              as rls,
       pg_catalog.has_table_privilege('anon', c.oid, 'select') as anon_select,
       pg_catalog.has_table_privilege('anon', c.oid, 'insert') as anon_insert,
       pg_catalog.has_table_privilege('anon', c.oid, 'update') as anon_update,
       pg_catalog.has_table_privilege('anon', c.oid, 'delete') as anon_delete
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by c.relname;


-- 2b) صلاحيات العرض التجميعي `semantic_probe_daily` من كتالوج PostgreSQL.
--      الاختبار المقابل يطبق الترحيلات محليًا؛ هذا الاستعلام وحده يثبت حالة
--      المشروع الحي الذي شُغّل عليه. المتوقع: relkind='v'، service_select=true،
--      وanon/authenticated/public_select=false. لا تستخدم مخرجات مشروع آخر.
select c.relname,
       c.relkind,
       c.relacl::text as acl,
       pg_catalog.has_table_privilege('anon', c.oid, 'select') as anon_select,
       pg_catalog.has_table_privilege('authenticated', c.oid, 'select') as authenticated_select,
       pg_catalog.has_table_privilege('service_role', c.oid, 'select') as service_select,
       exists (
         select 1
         from pg_catalog.aclexplode(coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))) a
         where a.grantee = 0 and a.privilege_type = 'SELECT'
       ) as public_select
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname = 'semantic_probe_daily' and c.relkind = 'v';


-- 4) السياسات الفعلية (إن وُجدت) — أي سياسة permissive على anon = خطر
--    (يُشغَّل ثانيًا مع (2).)
select schemaname, tablename, policyname, roles, cmd, qual is not null as has_using
from pg_catalog.pg_policies
where schemaname = 'public'
order by tablename, policyname;


-- 1) هل الجدولان موجودان؟ (null = غير موجود ⇒ الاستنتاج مثبت)
select pg_catalog.to_regclass('public.response_cache')      as response_cache,
       pg_catalog.to_regclass('public.offline_agent_queue') as offline_agent_queue;


-- 3) هل انسحبت صلاحيات anon/authenticated عن الدوال العامة؟
--    المتوقع الآمن: anon_exec = false و auth_exec = false لكل دالة فيها منطق.
select p.proname                                                                as fn,
       pg_catalog.has_function_privilege('anon', p.oid, 'execute')          as anon_exec,
       pg_catalog.has_function_privilege('authenticated', p.oid, 'execute') as auth_exec
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.prokind = 'f'
order by p.proname;


-- 5) سجل الترحيلات على الإنتاج — أسماء فقط ولا نصوص
--    إن أعاد خطأ «relation does not exist» فالمشروع لم يُدار بـCLI أصلًا،
--    وهذا بذاته إجابة (طريقة إدارة المخطط مختلفة عن المستودع).
--
--    **فحص تكامل GitHub↔Supabase (فجوة لم تُغلق برمجيًا):**
--    ابحث في ناتج الاستعلام الثاني عن الاسمين `harden_rls_and_owner_token`
--    و`fix_rows_today_revoke`:
--      • ظهرا ⇒ يوجد تطبيق تلقائي على الإنتاج. **أوقفه قبل أي تطبيق يدوي**،
--        وأبلغني — لأن أي دفع إلى `main` يمسّ `supabase/migrations/` يصبح
--        تنفيذًا على الإنتاج بلا مراجعة.
--      • لم يظهرا ⇒ لا تطبيق تلقائي (يطابق الدليل غير المباشر: الترحيلات على
--        `main` منذ أيام والجدولان غائبان).
--    وبالتوازي: Supabase → Project Settings → Integrations → GitHub → متصل؟
select pg_catalog.to_regclass('supabase_migrations.schema_migrations') as history_table;

select version, name
from supabase_migrations.schema_migrations
order by version;


-- 6) الامتدادات المثبَّتة — شرط إنشاء كائنات `response_cache`
--    العمود `embedding` يحتاج `vector` (pgvector)، وفهرس HNSW يحتاج إصدارًا
--    يدعمه. الترحيل يحرس الإنشاء صراحةً: إن غاب `vector` يصدر تحذيرًا ويتجاوز
--    إنشاء الجدول والفهرس والدالة؛ لا نستنتج من غيابه فشل الترحيل أو وجود الكائنات.
--    قارن الامتداد مع `to_regclass` وجرد `pg_class`/`pg_proc` أعلاه. لا تُفعّل
--    امتدادًا أثناء هذا التدقيق؛ التفعيل والتطبيق قراران منفصلان.
select extname, extversion
from pg_catalog.pg_extension
order by extname;
