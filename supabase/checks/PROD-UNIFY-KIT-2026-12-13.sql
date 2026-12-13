-- PROD-UNIFY-KIT-2026-12-13.sql — حزمة توحيد مشروعَي Supabase نحو الإنتاج
--
-- **تحديث 2026-12-13 (بعد جلسة المالك):** الجداول طُبِّقت على الإنتاج فعليًا
-- عبر تكامل GitHub↔Supabase (Deploy to production مفعّل — ينفذ سجل الترحيلات
-- عند كل دمج إلى main)، لا عبر لصق هذه الحزمة يدويًا. الحزمة تبقى:
-- (1) مسارًا احتياطيًا إن عُطِّل التكامل، (2) أقسامَ تدقيق وتحقق صالحة دائمًا.
-- القاعدة: أي ملف في supabase/migrations/ هو SQL إنتاج — مراجعته مراجعة إنتاج.
--
-- الغرض: الإنتاج (fjvwinhmqrgpegcpkwwb) هو المشروع الأصلي بعد قرار المالك
-- 2026-12-13 (ألغى فكرة النقل إلى yqzhgogmtscoqejuxplv — كسر دخول ونقل
-- auth.users). هذا الملف يوحّد المخطط على الإنتاج: يمنحه جداول ودوال حفظ
-- الجلسات كاملة، وينشئ الجدولين الناقصين (response_cache وoffline_agent_queue)
-- اللذين تُعلن عنهما /api/health بحالة pending-migration.
--
-- **قبل كل لصقة:** تأكد أن شريط العنوان/المشروع في SQL Editor يعرض
-- `fjvwinhmqrgpegcpkwwb`. التشغيل على المشروع الخطأ يعطي نتيجة مضللة.
--
-- **قواعد التنفيذ:**
--   1. الأقسام بالترتيب: 1 تدقيق → 2 جلسات → 3 الجدولان الناقصان → 4 تحقق.
--   2. كل قسم يُلصق وحده في محرر SQL ويُشغَّل قبل التالي.
--   3. القسم 1 قراءة فقط؛ استعلاماتُه تُشغَّل منفصلة (لا الملف كاملًا).
--   4. الأقسام 2 و3 مُضافة لا تمسّ بيانات قائمة (create if not exists /
--      add column if not exists / create or replace دوال) — تشغيلها على مشروع
--      مُدار بالفعل لا يغيّر شيئًا ذا بال.
--   5. لا تُلصق ناتجًا يحتوي مفتاحًا أو JWT. هذه الاستعلامات لا تُخرجه أصلًا.
--
-- المصدر: نصوص الأقسام 2 و3 منقول حرفيًا من supabase/migrations/ في المستودع
-- (harden_rls_and_owner_token · add_user_id_auth · message_ordering (الدوال
-- الأقدم مستبدلة) · user_connectors · claim_idempotency · response_cache ·
-- offline_queue). الترتيب هنا هو ترتيب التبعيات: الجداول قبل الدوال.

-- ============================================================
-- [1] التدقيق — قبل أي تغيير (قراءة فقط) — شغّل كل استعلام منفصلًا
-- ============================================================

-- 1-أ) هل الكائنات المطلوبة موجودة؟ (null = غير موجود)
select pg_catalog.to_regclass('public.agent_sessions')        as agent_sessions,
       pg_catalog.to_regclass('public.agent_messages')        as agent_messages,
       pg_catalog.to_regclass('public.workspace_files')       as workspace_files,
       pg_catalog.to_regclass('public.user_connectors')       as user_connectors,
       pg_catalog.to_regclass('public.session_op_idempotency') as session_op_idempotency,
       pg_catalog.to_regclass('public.response_cache')        as response_cache,
       pg_catalog.to_regclass('public.offline_agent_queue')   as offline_agent_queue,
       pg_catalog.to_regprocedure('public.sync_owned_session(text, uuid, text, jsonb, jsonb, jsonb, boolean, text)') as sync_owned_session,
       pg_catalog.to_regprocedure('public.match_response_cache(uuid, vector, float8, int)') as match_response_cache,
       pg_catalog.to_regprocedure('public.claim_offline_jobs(int, uuid)') as claim_offline_jobs;

-- 1-ب) RLS وصلاحيات anon على كل جدول (المتوقع الآمن: rls=true و anon_* = false)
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

-- 1-ج) السياسات الفعلية (إن وُجدت) — أي سياسة permissive على anon = خطر
select schemaname, tablename, policyname, roles, cmd, qual is not null as has_using
from pg_catalog.pg_policies
where schemaname = 'public'
order by tablename, policyname;

-- 1-د) صلاحيات الدوال (المتوقع الآمن: anon_exec=false و auth_exec=false)
select p.proname                                                                as fn,
       pg_catalog.has_function_privilege('anon', p.oid, 'execute')          as anon_exec,
       pg_catalog.has_function_privilege('authenticated', p.oid, 'execute') as auth_exec
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.prokind = 'f'
order by p.proname;

-- 1-هـ) سجل الترحيلات على الإنتاج — أسماء فقط ولا نصوص.
--   إن أعاد خطأ «relation does not exist» فالمشروع لم يُدار بـCLI أصلًا.
--   **فحص تكامل GitHub↔Supabase:** ابحث عن harden_rls_and_owner_token
--   وfix_rows_today_revoke: ظهرا ⇒ يوجد تطبيق تلقائي — أوقفه قبل المتابعة
--   وأبلغ الوكيل؛ لم يظهرا ⇒ لا تطبيق تلقائي.
select pg_catalog.to_regclass('supabase_migrations.schema_migrations') as history_table;

select version, name
from supabase_migrations.schema_migrations
order by version;

-- 1-و) الامتدادات — شرط مسبق لترحيل response_cache (يحتاج vector/pgvector)
select extname, extversion
from pg_catalog.pg_extension
order by extname;

-- ============================================================
-- [2] جداول ودوال حفظ الجلسات (مُضاف لا يمسّ بيانات)
-- ============================================================
-- منقول حرفيًا من: 20261203145012_harden_rls_and_owner_token.sql (جسم الجداول)،
-- 20261203000001_add_user_id_auth.sql، 20261205000000_message_ordering.sql
-- (العمود والفهرس فقط — دالتاها مستبدلتان بالنسخة 8-وسيط أدناه)،
-- 20261206000000_user_connectors.sql، 20261207000000_claim_idempotency.sql.
-- الجداول قبل الدوال لأن sync_owned_session تشير إلى session_op_idempotency.

create table if not exists public.agent_sessions (
  id text primary key,
  title text not null,
  mode text not null default 'agent',
  model_id text not null default 'auto',
  repo text not null default 'celiaelazamey-arch/celasay',
  branch text not null default 'main',
  owner_token text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.agent_sessions
  add column if not exists owner_token text not null default '';

create table if not exists public.agent_messages (
  id text primary key,
  session_id text not null references public.agent_sessions(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  thinking text,
  thinking_duration_ms integer,
  tool_calls jsonb default '[]'::jsonb,
  battle_candidates jsonb,
  battle_vote text,
  created_at timestamptz not null default now()
);

create table if not exists public.workspace_files (
  id bigserial primary key,
  session_id text not null references public.agent_sessions(id) on delete cascade,
  path text not null,
  language text not null default 'html',
  content text not null,
  updated_at timestamptz not null default now(),
  unique (session_id, path)
);

create index if not exists idx_agent_messages_session on public.agent_messages(session_id);
create index if not exists idx_workspace_files_session on public.workspace_files(session_id);
create index if not exists idx_agent_sessions_owner on public.agent_sessions(owner_token);

alter table public.agent_sessions enable row level security;
alter table public.agent_messages enable row level security;
alter table public.workspace_files enable row level security;

drop policy if exists "Allow public workspace session access" on public.agent_sessions;
drop policy if exists "Allow public workspace messages access" on public.agent_messages;
drop policy if exists "Allow public workspace files access" on public.workspace_files;

revoke all on public.agent_sessions from anon, authenticated;
revoke all on public.agent_messages from anon, authenticated;
revoke all on public.workspace_files from anon, authenticated;
revoke usage, select on all sequences in schema public from anon, authenticated;
-- Add nullable user_id for Supabase Auth (apply after 20261203000000_init_schema.sql)
-- Keeps owner_token for legacy/anonymous sessions; RLS remains deny-by-default.

alter table public.agent_sessions
  add column if not exists user_id uuid
  references auth.users(id) on delete cascade;

create index if not exists idx_agent_sessions_user
  on public.agent_sessions(user_id);

-- Preserve deterministic message ordering across batch syncs (apply after 20261204000000_atomic_session_sync.sql).
-- Rows inserted in the same PostgreSQL transaction share the same now() timestamp;
-- storing the array position prevents message shuffling on cloud restore.

alter table public.agent_messages
  add column if not exists position integer not null default 0;

create index if not exists idx_agent_messages_session_order
  on public.agent_messages(session_id, position, created_at);

-- Encrypted per-user OAuth connector storage (Incremental Consent).
-- Reachable ONLY from server-side routes using SUPABASE_SERVICE_ROLE_KEY.
-- RLS is enabled with NO anon/authenticated policies (deny-by-default).

create table if not exists public.user_connectors (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  account_email text,
  scope text not null default '',
  encrypted_refresh_token text not null,
  encrypted_access_token text,
  access_token_expires_at timestamptz,
  drive_folder_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create index if not exists idx_user_connectors_user_provider
  on public.user_connectors(user_id, provider);

alter table public.user_connectors enable row level security;

revoke all on public.user_connectors from anon, authenticated;
revoke usage, select on sequence public.user_connectors_id_seq from anon, authenticated;
grant all on public.user_connectors to service_role;
grant usage, select on sequence public.user_connectors_id_seq to service_role;

-- F9a — idempotent session claim.
--
-- Problem (docs/security-01-reproducible-report.md §"Ambiguous 502"): a `claim`
-- may commit and then lose its HTTP response, so the client cannot tell
-- "committed" from "not applied". The recorded replay behaviour was `forbidden`
-- on retry — which is a lie, because the write did happen.
--
-- Fix: an actor-scoped idempotency key. A replayed key by the same user returns
-- the stored result verbatim instead of re-executing. Scoped by (user_id, key),
-- so one actor can never read another actor's result.
--
-- Scope, deliberately small: `claim` only (the state transition that breaks the
-- app on retry). `sync` keeps its existing convergent-upsert semantics; its own
-- replay gap is tracked separately and is NOT claimed as fixed here.
--
-- IMPORTANT: this function is built from the LATEST definition
-- (20261205000000_message_ordering.sql), which carries the `position` column
-- logic. Basing it on the older 0400 version would silently drop message
-- ordering — a real regression, and one the suite catches.

create table if not exists public.session_op_idempotency (
  user_id uuid not null references auth.users (id) on delete cascade,
  idempotency_key text not null,
  action text not null,
  payload_fingerprint text not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, idempotency_key),
  constraint session_op_idempotency_key_len check (length(idempotency_key) between 8 and 128),
  constraint session_op_idempotency_action check (action in ('claim'))
);

alter table public.session_op_idempotency enable row level security;
-- Deny-by-default: no policies at all. Only the service role reaches this table,
-- and only through the function below. No sequence exists (composite PK) — nothing to revoke.
revoke all on table public.session_op_idempotency from public, anon, authenticated;

-- Drop the legacy 7-argument signature first. Otherwise `create or replace` with an
-- extra defaulted parameter creates a SECOND overload and a 7-argument call becomes
-- ambiguous ("function ... is not unique"). With the old signature gone, the 7-arg
-- call resolves through the default — backward compatible and unambiguous.
drop function if exists public.sync_owned_session(text, uuid, text, jsonb, jsonb, jsonb, boolean);

create or replace function public.sync_owned_session(
  p_action text, p_user_id uuid, p_owner_token text, p_session jsonb,
  p_files jsonb, p_messages jsonb, p_prune boolean,
  p_idempotency_key text default null
) returns jsonb
language plpgsql security invoker set search_path = pg_catalog, public
as $$
declare
  v_session public.agent_sessions%rowtype;
  v_file jsonb;
  v_row record;
  v_message jsonb;
  v_pos integer;
  v_count integer;
  v_pruned integer := 0;
  v_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_fingerprint text;
  v_stored public.session_op_idempotency%rowtype;
  v_result jsonb;
begin
  if p_action not in ('sync', 'claim') or p_owner_token is null or length(p_owner_token) < 16
     or length(p_owner_token) > 128 or coalesce(p_session->>'id', '') = '' then
    raise exception 'invalid request';
  end if;

  if p_action = 'claim' then
    if p_user_id is null then return jsonb_build_object('error', 'forbidden'); end if;

    -- Fingerprint binds the key to the exact target session: reusing a key for a
    -- different session is rejected rather than silently answered with a stale row.
    v_fingerprint := coalesce(p_session->>'id', '');

    if v_key is not null then
      insert into public.session_op_idempotency as k
        (user_id, idempotency_key, action, payload_fingerprint, result)
      values (p_user_id, v_key, 'claim', v_fingerprint, '{}'::jsonb)
      on conflict (user_id, idempotency_key) do nothing;

      -- Lock the key row for the whole transaction: a concurrent duplicate waits
      -- here, then reads the committed result instead of racing the mutation.
      select * into v_stored from public.session_op_idempotency
        where user_id = p_user_id and idempotency_key = v_key
        for update;

      if v_stored.payload_fingerprint <> v_fingerprint then
        raise exception 'idempotency key reused with a different payload';
      end if;

      if v_stored.result <> '{}'::jsonb then
        return v_stored.result;  -- replay: return the recorded outcome verbatim
      end if;
    end if;

    select * into v_session from public.agent_sessions where id = p_session->>'id' for update;
    if not found then
      v_result := jsonb_build_object('error', 'not-found');
    elsif v_session.user_id is not null or v_session.owner_token <> p_owner_token then
      v_result := jsonb_build_object('error', 'forbidden');
    else
      update public.agent_sessions set user_id = p_user_id, owner_token = '', updated_at = now()
        where id = v_session.id;
      v_result := jsonb_build_object('ok', true, 'claimed', true);
    end if;

    if v_key is not null then
      update public.session_op_idempotency set result = v_result
        where user_id = p_user_id and idempotency_key = v_key;
    end if;
    return v_result;
  end if;

  -- ON CONFLICT locks the row and rechecks the ownership predicate after any
  -- concurrent writer commits. Failure returns no row and causes no mutation.
  insert into public.agent_sessions as s (id, title, mode, model_id, repo, branch, owner_token, user_id, updated_at)
  values (p_session->>'id', p_session->>'title', p_session->>'mode', p_session->>'model_id',
          p_session->>'repo', p_session->>'branch', case when p_user_id is null then p_owner_token else '' end, p_user_id, now())
  on conflict (id) do update set title = excluded.title, mode = excluded.mode,
    model_id = excluded.model_id, repo = excluded.repo, branch = excluded.branch, updated_at = now()
  where (p_user_id is not null and s.user_id = p_user_id)
     or (p_user_id is null and s.user_id is null and s.owner_token = p_owner_token)
  returning s.* into v_session;
  if not found then return jsonb_build_object('error', 'forbidden'); end if;

  for v_file in select value from jsonb_array_elements(p_files) loop
    insert into public.workspace_files (session_id, path, language, content, updated_at)
    values (v_session.id, v_file->>'path', v_file->>'language', v_file->>'content', now())
    on conflict (session_id, path) do update set language = excluded.language, content = excluded.content, updated_at = now();
  end loop;

  for v_row in
    select elem, (ord - 1)::integer as pos
    from jsonb_array_elements(p_messages) with ordinality as t(elem, ord)
  loop
    v_message := v_row.elem;
    v_pos := coalesce((v_message->>'position')::integer, v_row.pos);
    insert into public.agent_messages as m (
      id, session_id, role, content, thinking, thinking_duration_ms,
      tool_calls, battle_candidates, battle_vote, position
    )
    values (
      v_message->>'id', v_session.id, v_message->>'role', v_message->>'content',
      v_message->>'thinking', (v_message->>'thinking_duration_ms')::integer,
      v_message->'tool_calls', v_message->'battle_candidates',
      v_message->>'battle_vote', v_pos
    )
    on conflict (id) do update set
      role = excluded.role,
      content = excluded.content,
      thinking = excluded.thinking,
      thinking_duration_ms = excluded.thinking_duration_ms,
      tool_calls = excluded.tool_calls,
      battle_candidates = excluded.battle_candidates,
      battle_vote = excluded.battle_vote,
      position = excluded.position
    where m.session_id = excluded.session_id;
    get diagnostics v_count = row_count;
    if v_count = 0 then raise exception 'message conflict'; end if;
  end loop;

  if p_prune and jsonb_array_length(p_messages) > 0 then
    delete from public.agent_messages where session_id = v_session.id
      and id not in (select value->>'id' from jsonb_array_elements(p_messages));
    get diagnostics v_pruned = row_count;
  end if;

  return jsonb_build_object('ok', true, 'counts', jsonb_build_object(
    'files', jsonb_array_length(p_files), 'messages', jsonb_array_length(p_messages), 'prunedOlderMessages', v_pruned));
end;
$$;
-- One signature only (8 args, last defaulted): 7-argument callers keep working.
revoke all on function public.sync_owned_session(text, uuid, text, jsonb, jsonb, jsonb, boolean, text) from public, anon, authenticated;
grant execute on function public.sync_owned_session(text, uuid, text, jsonb, jsonb, jsonb, boolean, text) to service_role;

-- ============================================================
-- [3] الجدولان الناقصان: response_cache و offline_agent_queue
-- ============================================================
-- منقول حرفيًا من 20261210000000_response_cache.sql ثم
-- 20261211000000_offline_queue.sql. هذان هما اللذان تُعلن عنهما /api/health
-- بحالة pending-migration (الذاكرة الدلالية وطابور الوضع غير المتصل).
-- بعد نجاح هذا القسم يجب أن تنقلب الحالتان إلى وضعهما الطبيعي.

-- 20261210000000_response_cache.sql — الذاكرة الدلالية للاستجابات (pgvector)
--
-- الغرض: إعادة استخدام إجابة سابقة عند تكرار سؤال مماثل دلالياً، فتوفّر حصة
-- النماذج (خطة $0) وزمن الاستجابة. التضمين يُحسب محلياً في TypeScript
-- (Feature Hashing ثنائي اللغة، 128 بُعداً، بلا أي API خارجي) — انظر
-- src/lib/semanticMemory.ts.
--
-- حدود مقصودة (مفروضة في الكود لا هنا):
--   - لا تُخزَّن أي طلب حجب فيه piiGuard بيانات شخصية (total > 0).
--   - لا تُخزَّن طلبات تحمل سياقاً معقّداً (history/files/connectors) لأن
--     تطابق الموجّه وحده لا يضمن تطابق الإجابة.
--   - العتبة الصارمة (0.92) تُطبَّق هنا وفي الكود معاً.
--
-- النطاق: صفوف لكل مستخدم (user_id) — لا كاش مشترك بين المستخدمين، مفتاح
-- التطابق الدقيق (user_id, prompt_hash) يمنع خلط السياق ويقطع أي تسريب جانبي.
--
-- ملاحظة توافق: بعض بيئات الاختبار المحلية (PGlite في هذا المستودع) لا تحمل
-- إضافة pgvector؛ لذا يُنشأ كل الكائنات داخل حراسة تفقّد وجود النوع. على
-- Supabase (حيث pgvector متاح دائماً) ينشئ الترحيل الجدول والفهرس والدالة كاملة.

-- 1) الإضافة (متاحة في كل مشاريع Supabase مجاناً).
do $$
begin
  create extension if not exists vector;
exception when others then
  raise warning 'response_cache: pgvector unavailable (%) — skipping', sqlerrm;
end $$;

-- 2) الجدول + الفهرس + دالة المطابقة — فقط إن توفّر النوع vector.
do $$
begin
  if not exists (select 1 from pg_type where typname = 'vector') then
    raise warning 'response_cache: type vector missing — table/index/function not created';
    return;
  end if;

  create table if not exists public.response_cache (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null,
    prompt_hash text not null check (char_length(prompt_hash) = 64),
    embedding vector(128) not null,
    prompt_text text not null check (char_length(prompt_text) between 1 and 20000),
    response_text text not null check (char_length(response_text) between 1 and 200000),
    model text not null check (char_length(model) between 1 and 200),
    created_at timestamptz not null default now(),
    -- تطابق دقيق فوري (أرخص من البحث المتجهي) ويمنع تكرار الصف نفسه.
    constraint response_cache_user_prompt_key unique (user_id, prompt_hash)
  );

  -- فهرس HNSW لبحث جيبي سريع؛ يفيد حتى مع أحجام صغيرة ويتحمّل النمو.
  create index if not exists response_cache_embedding_idx
    on public.response_cache using hnsw (embedding vector_cosine_ops);

  create index if not exists response_cache_user_created_idx
    on public.response_cache (user_id, created_at desc);

  -- 3) دالة المطابقة: تعيد أفضل صف واحد فوق العتبة، لمستخدم واحد فقط.
  --    security invoker + search_path مقفل: لا تصعيد صلاحيات.
  create or replace function public.match_response_cache(
    p_user_id uuid,
    p_query_embedding vector(128),
    p_threshold float8 default 0.92,
    p_match_count int default 1
  )
  returns table (id uuid, response_text text, model text, similarity float8)
  language sql
  stable
  security invoker
  set search_path = pg_catalog, public
  as $fn$
    select c.id,
           c.response_text,
           c.model,
           1 - (c.embedding <=> p_query_embedding) as similarity
    from public.response_cache c
    where c.user_id = p_user_id
      and 1 - (c.embedding <=> p_query_embedding) >= p_threshold
    order by c.embedding <=> p_query_embedding asc
    limit greatest(1, least(coalesce(p_match_count, 1), 5));
  $fn$;
end $$;

-- 4) عزل الوصول: لا وصول للعميل إطلاقاً — الخدمة فقط (service_role).
do $$
begin
  if to_regclass('public.response_cache') is null then
    return;
  end if;
  execute 'alter table public.response_cache enable row level security';
  execute 'revoke all on public.response_cache from anon, authenticated';
  execute 'grant select, insert, update, delete on public.response_cache to service_role';
  execute 'revoke all on function public.match_response_cache(uuid, vector, float8, int) from anon, authenticated';
  execute 'grant execute on function public.match_response_cache(uuid, vector, float8, int) to service_role';
end $$;

-- 5) توسيع الحذف الكامل للبيانات (GDPR) ليشمل كاش الاستجابات.
--    نفس عقد الإرجاع السابق حرفياً (لا مفاتيح جديدة) فلا ينكسر أي مستهلك،
--    والإضافة محروسة بـ to_regclass لأن الجدول قد يكون غائباً حيث لا pgvector.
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

  -- الذاكرة الدلالية (لا تُفصح عن عددها في العقد العام؛ تُحذف بصمت).
  if to_regclass('public.response_cache') is not null then
    delete from public.response_cache where user_id = p_user_id;
  end if;

  return jsonb_build_object('deletedSessions', v_sessions,
    'deletedConnectors', v_connectors, 'deletedIdempotencyRows', v_operations);
end;
$$;

-- 20261211000000_offline_queue.sql — طابور المهام للوضع غير المتصل
--
-- الغرض: حين تفشل كل المزوّدات المتاحة بالحصة (HTTP 429) أو بالشبكة، لا نرمي
-- عمل المستخدم: يُحفظ الطلب كمهمة مؤجلة (202 Accepted + jobId) ويُنفَّذ لاحقاً
-- عبر معالج تصريف خفيف. لا يُخزَّن أي مفتاح API هنا (BYOK لا يُثبَّت في القاعدة):
-- المهام المؤجلة تُنفَّذ بمزوّدي الخادم المهيّئين فقط.
--
-- عزل ملكية: مفتاح فريد (user_id, idempotency_key) يمنع تكرار نفس الطلب، ولكل
-- مستخدم رؤية مهامه فقط — ولا وصول لأي دور عام إطلاقاً.

do $$
begin
  create table if not exists public.offline_agent_queue (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    idempotency_key text not null,
    payload jsonb not null,
    status text not null default 'queued',
    attempts int not null default 0,
    max_attempts int not null default 3,
    last_error text,
    result_text text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint offline_agent_queue_key_len check (length(idempotency_key) between 8 and 128),
    constraint offline_agent_queue_status check (status in ('queued', 'processing', 'completed', 'failed')),
    constraint offline_agent_queue_attempts check (attempts >= 0 and max_attempts between 1 and 10),
    constraint offline_agent_queue_payload_size check (pg_column_size(payload) <= 131072),
    constraint offline_agent_queue_user_key unique (user_id, idempotency_key)
  );

  create index if not exists offline_agent_queue_status_created_idx
    on public.offline_agent_queue (status, created_at);

  create index if not exists offline_agent_queue_user_created_idx
    on public.offline_agent_queue (user_id, created_at desc);

  alter table public.offline_agent_queue enable row level security;
  -- Deny-by-default: لا سياسات إطلاقاً؛ الخدمة فقط عبر الدوال أدناه.
  revoke all on table public.offline_agent_queue from public, anon, authenticated;
exception when insufficient_privilege or undefined_table then
  raise warning 'offline_agent_queue: skipped (%)', sqlerrm;
end $$;

-- سحب ذرّي لدفعة مهام: يمنع معالجين متزامنين من أخذ نفس المهمة
-- (for update skip locked)، ويحترم سقف المحاولات. يعيد المهام المعلّقة فقط.
create or replace function public.claim_offline_jobs(
  p_limit int default 3,
  p_user_id uuid default null
)
returns setof public.offline_agent_queue
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_limit int := greatest(1, least(coalesce(p_limit, 3), 10));
begin
  if to_regclass('public.offline_agent_queue') is null then
    return;
  end if;

  return query
  with batch as (
    select q.id
    from public.offline_agent_queue q
    where q.status = 'queued'
      and q.attempts < q.max_attempts
      and (p_user_id is null or q.user_id = p_user_id)
    order by q.created_at asc
    for update skip locked
    limit v_limit
  )
  update public.offline_agent_queue q
     set status = 'processing',
         attempts = q.attempts + 1,
         updated_at = now()
    from batch
   where q.id = batch.id
  returning q.*;
end;
$$;

revoke all on function public.claim_offline_jobs(int, uuid) from public, anon, authenticated;
grant execute on function public.claim_offline_jobs(int, uuid) to service_role;

-- إعادة المهام المعلّقة التي مات معالجها (status=processing ومنتهية الصلاحية)
-- إلى الطابور، حتى لا تعلق مهمة إلى الأبد بعد قتل دالة Serverless.
create or replace function public.requeue_stale_offline_jobs(p_stale_seconds int default 600)
returns int
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_count int;
  v_seconds int := greatest(60, least(coalesce(p_stale_seconds, 600), 86400));
begin
  if to_regclass('public.offline_agent_queue') is null then
    return 0;
  end if;

  update public.offline_agent_queue
     set status = case when attempts >= max_attempts then 'failed' else 'queued' end,
         last_error = coalesce(last_error, 'stale-processing-reset'),
         updated_at = now()
   where status = 'processing'
     and updated_at < now() - make_interval(secs => v_seconds);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.requeue_stale_offline_jobs(int) from public, anon, authenticated;
grant execute on function public.requeue_stale_offline_jobs(int) to service_role;

-- الحذف الكامل للبيانات يشمل الطابور (نفس عقد الإرجاع السابق حرفياً).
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

  -- الذاكرة الدلالية والطابور (لا يُفصح عن عددهما في العقد العام).
  if to_regclass('public.response_cache') is not null then
    delete from public.response_cache where user_id = p_user_id;
  end if;
  if to_regclass('public.offline_agent_queue') is not null then
    delete from public.offline_agent_queue where user_id = p_user_id;
  end if;

  return jsonb_build_object('deletedSessions', v_sessions,
    'deletedConnectors', v_connectors, 'deletedIdempotencyRows', v_operations);
end;
$$;

-- ============================================================
-- [4] التحقق بعد التنفيذ (قراءة فقط) — شغّل كل استعلام منفصلًا
-- ============================================================

-- 4-أ) إعادة استعلام الوجود (1-أ): المتوقع أن تظهر كل القيم غير null.
select pg_catalog.to_regclass('public.agent_sessions')        as agent_sessions,
       pg_catalog.to_regclass('public.agent_messages')        as agent_messages,
       pg_catalog.to_regclass('public.workspace_files')       as workspace_files,
       pg_catalog.to_regclass('public.user_connectors')       as user_connectors,
       pg_catalog.to_regclass('public.session_op_idempotency') as session_op_idempotency,
       pg_catalog.to_regclass('public.response_cache')        as response_cache,
       pg_catalog.to_regclass('public.offline_agent_queue')   as offline_agent_queue,
       pg_catalog.to_regprocedure('public.sync_owned_session(text, uuid, text, jsonb, jsonb, jsonb, boolean, text)') as sync_owned_session,
       pg_catalog.to_regprocedure('public.match_response_cache(uuid, vector, float8, int)') as match_response_cache,
       pg_catalog.to_regprocedure('public.claim_offline_jobs(int, uuid)') as claim_offline_jobs;

-- 4-ب) RLS مفعّل و anon بلا صلاحيات على الجداول السبعة.
select c.relname                                     as tbl,
       c.relrowsecurity                              as rls,
       pg_catalog.has_table_privilege('anon', c.oid, 'select') as anon_select,
       pg_catalog.has_table_privilege('anon', c.oid, 'insert') as anon_insert
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
  and c.relname in ('agent_sessions','agent_messages','workspace_files',
                    'user_connectors','session_op_idempotency',
                    'response_cache','offline_agent_queue')
order by c.relname;

-- 4-ج) عدّ الصفوف (صفر مشروع الآن — لا بيانات لنقلها؛ التحقّق أن الجداول
--       تستقبل الكتابة لاحقًا عبر التطبيق).
select (select count(*) from public.agent_sessions)        as sessions,
       (select count(*) from public.agent_messages)        as messages,
       (select count(*) from public.workspace_files)       as files;

