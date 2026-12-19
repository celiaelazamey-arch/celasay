-- 20261217000000_drive_file_index.sql — فهرس دلالي لملفات Google Drive في Supabase
--
-- الغرض: جعل ملفات مجلد عمل التطبيق في Google Drive («Celasay Arena Workspace»)
-- قابلة للبحث الدلالي من داخل النظام: كل ملف يُفهرس باسمه ومقتطف مموّه من
-- محتواه (حين يكون المحتوى معروفًا وقت المزامنة من الخادم)، وتضمين محلي
-- 128 بُعدًا (Feature Hashing ثنائي اللغة نفسه المستخدم في response_cache)،
-- ثم يُسترجع بأقرب الجيران عند سؤال المستخدم عبر دالة match_drive_files.
--
-- حدود صريحة (مفروضة في الكود لا هنا):
--   - النطاق الحالي للموصّل drive.file: لا نرى إلا ملفات أنشأها هذا التطبيق
--     داخل مجلد عمله — فهرسة درايف المستخدم كله تتطلب توسيع النطاق إلى
--     drive.readonly بموافقة OAuth جديدة، وهو قرار مالك لا يُتخذ هنا.
--   - المقتطف المخزّن مموّه بـ piiGuard قبل الكتابة، وبحد 800 حرف؛ لا يُخزَّن
--     جسم الملف كاملًا إلا كما هو أصلًا في workspace_files عند المزامنة.
--   - الفهرسة فعل مستخدم صريح (زر/استدعاء من الواجهة أو عند مزامنة ناجحة)،
--     لا زحف خلفي صامت.
--
-- العزل: صفوف لكل user_id، وRLS مفعّل بلا سياسات عميل، والوصول كله عبر
-- service_role. دالة المطابقة security invoker وبsearch_path مقفل، ومرشّحة
-- حصرًا بـ p_user_id المشتق من هوية موثّقة في المسار — لا من إدخال عميل.
--
-- الترحيل لا يُطبَّق حيًا من هذا الملف وحده: يبقى في الشجرة حتى يقرر المالك
-- تطبيقه (نفس قاعدة ترحيلي personal_workspace وsemantic_probe_daily_permissions).
-- حتى يُطبَّق، تعلن طبقة الكود (src/lib/driveIndex.ts) أن الفهرس غير متاح
-- بدل أن تدّعي نجاحًا صامتًا.
--
-- توافق PGlite: حيث لا pgvector يُتخطى الجدول والدالة كما في ترحيل 11،
-- ويبقى استبدال purge_user_data آمنًا بالحارس to_regclass.

do $$
begin
  create extension if not exists vector;
exception when others then
  raise warning 'drive_file_index: pgvector unavailable (%) — skipping', sqlerrm;
end $$;

do $$
begin
  if not exists (select 1 from pg_type where typname = 'vector') then
    raise warning 'drive_file_index: type vector missing — table/index/function not created';
    return;
  end if;

  create table if not exists public.drive_file_index (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null,
    drive_file_id text not null check (char_length(drive_file_id) between 1 and 200),
    name text not null check (char_length(name) between 1 and 500),
    mime_type text not null default '' check (char_length(mime_type) <= 200),
    web_view_link text check (web_view_link is null or char_length(web_view_link) <= 1000),
    -- مقتطف مموّه من المحتوى (piiGuard) بحد التطبيق 800 حرف؛ فارغ للفهرسة
    -- بالبيانات الوصفية وحدها.
    excerpt text not null default '' check (char_length(excerpt) <= 2000),
    embedding vector(128) not null,
    -- مصدر الصف: محتوى معروف وقت المزامنة، أو بيانات وصفية من قائمة المجلد.
    source text not null check (source in ('workspace-sync', 'drive-metadata')),
    content_hash text not null check (char_length(content_hash) = 64),
    drive_modified_at timestamptz,
    indexed_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint drive_file_index_user_file_key unique (user_id, drive_file_id)
  );

  create index if not exists drive_file_index_embedding_idx
    on public.drive_file_index using hnsw (embedding vector_cosine_ops);

  create index if not exists drive_file_index_user_updated_idx
    on public.drive_file_index (user_id, updated_at desc);

  create or replace function public.match_drive_files(
    p_user_id uuid,
    p_query_embedding vector(128),
    p_threshold float8 default 0.35,
    p_match_count int default 8
  )
  returns table (
    drive_file_id text,
    name text,
    mime_type text,
    web_view_link text,
    excerpt text,
    source text,
    similarity float8
  )
  language sql
  stable
  security invoker
  set search_path = pg_catalog, public
  as $fn$
    select f.drive_file_id,
           f.name,
           f.mime_type,
           f.web_view_link,
           f.excerpt,
           f.source,
           1 - (f.embedding <=> p_query_embedding) as similarity
    from public.drive_file_index f
    where f.user_id = p_user_id
      and 1 - (f.embedding <=> p_query_embedding) >= p_threshold
    order by f.embedding <=> p_query_embedding asc
    limit greatest(1, least(coalesce(p_match_count, 8), 20));
  $fn$;
end $$;

-- عزل الوصول: الجدول للخدمة فقط؛ والدالة مسحوبة من الأدوار الثلاثة أخيرًا
-- بلا أي منح بعدها (درس 20261213000001: منح service_role بعد السحب يعيد
-- تطبيق default privileges في Supabase فيرجع anon).‏ service_role يحتفظ
-- بتنفيذ الدالة من default privileges ومن أي منح سابق.
do $$
begin
  if to_regclass('public.drive_file_index') is not null then
    execute 'alter table public.drive_file_index enable row level security';
    execute 'revoke all on public.drive_file_index from public, anon, authenticated';
    execute 'grant select, insert, update, delete on public.drive_file_index to service_role';
  end if;
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'match_drive_files'
  ) then
    execute 'revoke all on function public.match_drive_files(uuid, vector, float8, int) from public, anon, authenticated';
  end if;
end $$;

-- توسيع الحذف الكامل للبيانات ليشمل فهرس درايف (نفس عقد الإرجاع حرفيًا،
-- والحذف صامت بلا عدّاد جديد — كما فُعل مع response_cache في ترحيل 11).
create or replace function public.purge_user_data(p_user_id uuid)
returns jsonb
language plpgsql security invoker
set search_path = pg_catalog, public
as $$
declare
  v_sessions int;
  v_connectors int;
  v_operations int;
begin
  if p_user_id is null then
    raise exception 'invalid-user-id' using errcode = '22023';
  end if;

  -- Messages and workspace files are deleted by the session foreign keys.
  delete from public.agent_sessions where user_id = p_user_id;
  get diagnostics v_sessions = row_count;
  delete from public.user_connectors where user_id = p_user_id;
  get diagnostics v_connectors = row_count;
  delete from public.session_op_idempotency where user_id = p_user_id;
  get diagnostics v_operations = row_count;

  -- الذاكرتان الدلاليتان والطابور (لا يُفصح عن أعدادها في العقد العام).
  -- الجسم يبني على تعريف 20261211000000 الأخير حرفيًا ثم يضيف الفهرس —
  -- الحارس في tests/migrationOwnership.test.ts يسقط إن أُسقط أي جدول.
  if to_regclass('public.response_cache') is not null then
    delete from public.response_cache where user_id = p_user_id;
  end if;
  if to_regclass('public.offline_agent_queue') is not null then
    delete from public.offline_agent_queue where user_id = p_user_id;
  end if;
  if to_regclass('public.drive_file_index') is not null then
    delete from public.drive_file_index where user_id = p_user_id;
  end if;

  return jsonb_build_object('deletedSessions', v_sessions,
    'deletedConnectors', v_connectors, 'deletedIdempotencyRows', v_operations);
end;
$$;
