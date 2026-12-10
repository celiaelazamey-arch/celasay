-- PROD-READONLY-AUDIT.sql — فحص مشروع الإنتاج Supabase، قراءة فقط
--
-- لماذا هذا الملف: الإنتاج يخدم عبر مشروع Supabase مختلف عن المشروع الذي يراه
-- موصل Supabase (الدليل: redirect_uri في بدء دخول Google = fjvwinhmqrgpegcpkwwb).
-- لا وصول برمجي لنا إلى ذلك المشروع، فنتحقق منه بيد المالك عبر SQL Editor.
--
-- **قواعد التنفيذ:**
--   1. كل استعلام يُشغَّل منفصلًا (لا تشغّل الملف كاملًا دفعة واحدة).
--   2. كلها `select` فقط — لا `insert` ولا `update` ولا `alter` ولا `drop`.
--   3. لا تُلصق ناتجًا يحتوي مفتاحًا أو JWT. هذه الاستعلامات لا تُخرجه أصلًا.
--
-- ما تحسمه هذه الاستعلامات: هل غياب `response_cache` و`offline_agent_queue` في
-- الإنتاج حقيقي (فتكون الذاكرة الدلالية والطابور معطّلين بصمت)، وحالة RLS في
-- مشروع الإنتاج — وهي الحالة التي وثّقناها حتى الآن على مشروع آخر فقط.


-- 1) هل الجدولان موجودان؟ (null = غير موجود ⇒ الاستنتاج مثبت)
select to_regclass('public.response_cache')      as response_cache,
       to_regclass('public.offline_agent_queue') as offline_agent_queue;


-- 2) الجداول القائمة: RLS مفعّل؟ وهل anon يستطيع القراءة/الكتابة مباشرة؟
--    المتوقع الآمن: rls = true لكل الجداول، و anon_select/anon_insert = false.
select c.relname                                  as tbl,
       c.relrowsecurity                           as rls,
       has_table_privilege('anon', c.oid, 'select') as anon_select,
       has_table_privilege('anon', c.oid, 'insert') as anon_insert,
       has_table_privilege('anon', c.oid, 'update') as anon_update,
       has_table_privilege('anon', c.oid, 'delete') as anon_delete
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by c.relname;


-- 3) هل انسحبت صلاحيات anon/authenticated عن الدوال العامة؟
--    المتوقع الآمن: anon_exec = false و auth_exec = false لكل دالة فيها منطق.
select p.proname                                                       as fn,
       has_function_privilege('anon', p.oid, 'execute')          as anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') as auth_exec
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.prokind = 'f'
order by p.proname;


-- 4) السياسات الفعلية (إن وُجدت) — أي سياسة permissive على anon = خطر
select schemaname, tablename, policyname, roles, cmd, qual is not null as has_using
from pg_policies
where schemaname = 'public'
order by tablename, policyname;


-- 5) سجل الترحيلات على الإنتاج — أسماء فقط ولا نصوص
--    إن أعاد خطأ «relation does not exist» فالمشروع لم يُدار بـCLI أصلًا،
--    وهذا بذاته إجابة (طريقة إدارة المخطط مختلفة عن المستودع).
select to_regclass('supabase_migrations.schema_migrations') as history_table;

select version, name
from supabase_migrations.schema_migrations
order by version;


-- 6) الامتدادات المثبَّتة — شرط مسبق لترحيل `response_cache`
--    العمود `embedding` يحتاج `vector` (pgvector)، وفهرس HNSW يحتاج إصدارًا
--    يدعمه. إن غاب `vector` فترحيل `response_cache` **سيفشل** على هذا المشروع،
--    ويُفعَّل أولًا من: Database → Extensions → vector.
select extname, extversion
from pg_extension
order by extname;
