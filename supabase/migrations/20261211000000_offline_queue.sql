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
