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
