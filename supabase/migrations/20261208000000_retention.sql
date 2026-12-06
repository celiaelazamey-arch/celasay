-- سياسة الاحتفاظ بالبيانات (Retention) — تنفيذ قابل للقياس
--
-- ما يفعله هذا الملف:
--   1) public.purge_expired_data(days, hours)  → حذف الجلسات المنتهية + بقايا
--      الـidempotency القديمة، وإرجاع عدّادات صريحة لما حُذف.
--   2) public.purge_owner_data(owner_token)    → حذف فوري لكل بيانات مالك واحد
--      (حق «امسح بياناتي») بلا انتظار انتهاء المدة.
--
-- ما لا يفعله:
--   - لا يجدول نفسه. لا `pg_cron` ولا أي مؤقّت داخل القاعدة. من يشغّل الدالة
--     يجب أن يكون دورًا مجدولًا (Supabase Scheduled Function / pg_cron) — وهذا
--     **غير مُفعَّل في المشروع الحي**، وهو حد موثّق في docs/DATA-RETENTION.md.
--   - لا يلمس public.user_connectors: مفاتيح الربط تُحذف بفصل المستخدم نفسه،
--     لا بمؤقّت صامت (حذف سرّ فجأة أسوأ من الاحتفاظ به).
--
-- الحدود الافتراضية: جلسات 90 يومًا (بحسب updated_at)، idempotency 24 ساعة.
-- الحذف من agent_sessions يتسلسل تلقائيًا إلى agent_messages وworkspace_files
-- (on delete cascade) — والعدّادات تُحسب قبل الحذف من نفس اللقطة.

create or replace function public.purge_expired_data(
  p_session_days int default 90,
  p_idempotency_hours int default 24
) returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_sessions int := 0;
  v_messages int := 0;
  v_files int := 0;
  v_ops int := 0;
begin
  if p_session_days is null or p_session_days < 1 or p_session_days > 3650 then
    raise exception 'invalid-session-days: %', p_session_days using errcode = '22023';
  end if;
  if p_idempotency_hours is null or p_idempotency_hours < 1 or p_idempotency_hours > 8760 then
    raise exception 'invalid-idempotency-hours: %', p_idempotency_hours using errcode = '22023';
  end if;

  with expired as (
    select id from public.agent_sessions
    where updated_at < now() - make_interval(days => p_session_days)
  ),
  doomed_messages as (
    select id from public.agent_messages where session_id in (select id from expired)
  ),
  doomed_files as (
    select id from public.workspace_files where session_id in (select id from expired)
  ),
  deleted as (
    delete from public.agent_sessions where id in (select id from expired) returning id
  )
  select
    (select count(*) from deleted),
    (select count(*) from doomed_messages),
    (select count(*) from doomed_files)
  into v_sessions, v_messages, v_files;

  with gone as (
    delete from public.session_op_idempotency
    where created_at < now() - make_interval(hours => p_idempotency_hours)
    returning 1
  )
  select count(*) into v_ops from gone;

  return jsonb_build_object(
    'deletedSessions', v_sessions,
    'deletedMessages', v_messages,
    'deletedFiles', v_files,
    'deletedIdempotencyRows', v_ops,
    'sessionCutoffDays', p_session_days,
    'idempotencyCutoffHours', p_idempotency_hours
  );
end;
$$;

create or replace function public.purge_owner_data(p_owner_token text)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_sessions int := 0;
  v_messages int := 0;
  v_files int := 0;
begin
  if p_owner_token is null or length(p_owner_token) < 8 or length(p_owner_token) > 256 then
    raise exception 'invalid-owner-token' using errcode = '22023';
  end if;

  with expired as (
    select id from public.agent_sessions where owner_token = p_owner_token
  ),
  doomed_messages as (
    select id from public.agent_messages where session_id in (select id from expired)
  ),
  doomed_files as (
    select id from public.workspace_files where session_id in (select id from expired)
  ),
  deleted as (
    delete from public.agent_sessions where id in (select id from expired) returning id
  )
  select
    (select count(*) from deleted),
    (select count(*) from doomed_messages),
    (select count(*) from doomed_files)
  into v_sessions, v_messages, v_files;

  return jsonb_build_object(
    'deletedSessions', v_sessions,
    'deletedMessages', v_messages,
    'deletedFiles', v_files
  );
end;
$$;

-- الدالة تعمل بصلاحيات المستدعي نفسه، والمستدعي المسموح هو service_role وحده
-- (revoke/grant أدناه): لا تُنفَّذ بهوية المالك ولا قفزة صلاحيات خفية.
-- الخدمة فقط: الدور المجهول لا يستطيع محو بيانات أحد، ولا حتى بياناته.
revoke all on function public.purge_expired_data(int, int) from public, anon, authenticated;
revoke all on function public.purge_owner_data(text) from public, anon, authenticated;
grant execute on function public.purge_expired_data(int, int) to service_role;
grant execute on function public.purge_owner_data(text) to service_role;
