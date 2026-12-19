-- Bounded decision tombstones live with the owned task, so deleting the task
-- also deletes them and existing purge previews do not gain another target.
-- This is only the decision primitive; it does not store or resume loop state.
alter table public.tasks
  add column drive_step_decisions jsonb not null default '[]'::jsonb
    check (jsonb_typeof(drive_step_decisions) = 'array'),
  add column drive_step_contexts jsonb not null default '[]'::jsonb
    check (jsonb_typeof(drive_step_contexts) = 'array');

-- Only a server that has verified the encrypted envelope may call this RPC.
-- Task locking serializes closure, approval, rejection and repeated consumption.
-- No network operation is performed while this transaction holds the lock.
create function public.decide_pending_drive_step(
  p_user_id uuid, p_task_id uuid, p_step_id uuid, p_expires_ms bigint, p_decision text
) returns text language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  v_decisions jsonb;
  v_now_ms bigint;
begin
  if p_user_id is null or p_task_id is null or p_step_id is null or p_expires_ms is null
     or p_decision is null or p_decision not in ('allow', 'reject') then
    return 'invalid';
  end if;
  select drive_step_decisions into v_decisions from public.tasks
    where id = p_task_id and user_id = p_user_id and status = 'active'
    for update;
  if not found then return 'unavailable'; end if;

  -- Check after acquiring the lock so a request waiting on another transaction
  -- cannot consume an already-expired envelope.
  v_now_ms := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
  if p_expires_ms <= v_now_ms or p_expires_ms > v_now_ms + 600000 then return 'expired'; end if;
  select coalesce(jsonb_agg(item), '[]'::jsonb) into v_decisions
    from jsonb_array_elements(v_decisions) item
    where (item->>'expires_ms')::bigint > v_now_ms;
  if exists (select 1 from jsonb_array_elements(v_decisions) item where item->>'step_id' = p_step_id::text) then
    return 'conflict';
  end if;
  if jsonb_array_length(v_decisions) >= 1000 then return 'capacity'; end if;

  if p_decision = 'allow' then
    insert into public.connector_tool_permissions(user_id, provider, task_id, permission_level)
      values (p_user_id, 'google_drive', p_task_id, 'task_only')
      on conflict (user_id, provider, task_id)
      do update set permission_level = excluded.permission_level;
  end if;
  update public.tasks set drive_step_decisions = v_decisions || jsonb_build_array(
    jsonb_build_object('step_id', p_step_id, 'expires_ms', p_expires_ms, 'decision', p_decision,
      'status', case when p_decision = 'allow' then 'approved' else 'rejected' end)
  ), drive_step_contexts = case when p_decision = 'reject' then
    (select coalesce(jsonb_agg(item), '[]'::jsonb) from jsonb_array_elements(drive_step_contexts) item
      where item->>'step_id' <> p_step_id::text)
    else drive_step_contexts end
  where id = p_task_id and user_id = p_user_id;
  return case when p_decision = 'allow' then 'consumed' else 'rejected' end;
end;
$$;
revoke all on function public.decide_pending_drive_step(uuid, uuid, uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.decide_pending_drive_step(uuid, uuid, uuid, bigint, text) to service_role;

-- Leases fence concurrent workers; expired leases may be retried. They cannot
-- cancel a network request already started by a stale worker, so the Drive
-- operation must remain read-only and every invocation rechecks policy.
create function public.claim_pending_drive_step(
  p_user_id uuid, p_task_id uuid, p_step_id uuid, p_lease_id uuid
) returns text language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  v_decisions jsonb;
  v_step jsonb;
  v_now_ms bigint;
begin
  if p_user_id is null or p_task_id is null or p_step_id is null or p_lease_id is null then return 'invalid'; end if;
  select drive_step_decisions into v_decisions from public.tasks
    where id = p_task_id and user_id = p_user_id and status = 'active' for update;
  if not found then return 'unavailable'; end if;
  select item into v_step from jsonb_array_elements(v_decisions) item where item->>'step_id' = p_step_id::text;
  if v_step is null or v_step->>'decision' <> 'allow' then return 'unavailable'; end if;
  v_now_ms := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
  if (v_step->>'expires_ms')::bigint <= v_now_ms then return 'expired'; end if;
  if v_step->>'status' = 'tool_completed' then return 'result_ready'; end if;
  if v_step->>'status' = 'completed' then return 'conflict'; end if;
  if v_step->>'status' = 'in_flight' and (v_step->>'lease_until_ms')::bigint > v_now_ms then return 'busy'; end if;
  if v_step->>'status' not in ('approved', 'retryable_failed', 'in_flight') then return 'invalid'; end if;
  if not public.can_run_google_drive_agent_tool(p_user_id, p_task_id) then return 'permission_required'; end if;
  select coalesce(jsonb_agg(case when item->>'step_id' = p_step_id::text then
    item || jsonb_build_object('status', 'in_flight', 'lease_id', p_lease_id,
      'lease_until_ms', least((item->>'expires_ms')::bigint, v_now_ms + 60000))
    else item end), '[]'::jsonb) into v_decisions from jsonb_array_elements(v_decisions) item;
  update public.tasks set drive_step_decisions = v_decisions where id = p_task_id and user_id = p_user_id;
  return 'claimed';
end;
$$;
revoke all on function public.claim_pending_drive_step(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_pending_drive_step(uuid, uuid, uuid, uuid) to service_role;

-- A stale or expired worker cannot finish the current lease. The encrypted
-- tool output and tool_completed state are committed together; this does not
-- mark the model continuation as complete.
create function public.finish_pending_drive_step(
  p_user_id uuid, p_task_id uuid, p_step_id uuid, p_lease_id uuid, p_succeeded boolean, p_result_ciphertext text
) returns text language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  v_decisions jsonb;
  v_step jsonb;
  v_now_ms bigint;
  v_status text;
begin
  if p_user_id is null or p_task_id is null or p_step_id is null or p_lease_id is null or p_succeeded is null then return 'invalid'; end if;
  select drive_step_decisions into v_decisions from public.tasks
    where id = p_task_id and user_id = p_user_id and status = 'active' for update;
  if not found then return 'unavailable'; end if;
  select item into v_step from jsonb_array_elements(v_decisions) item where item->>'step_id' = p_step_id::text;
  v_now_ms := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
  if v_step is null or v_step->>'status' is distinct from 'in_flight'
     or v_step->>'lease_id' is distinct from p_lease_id::text
     or coalesce((v_step->>'lease_until_ms')::bigint, 0) <= v_now_ms then return 'conflict'; end if;
  if p_succeeded and (p_result_ciphertext is null or length(p_result_ciphertext) = 0 or length(p_result_ciphertext) > 24000) then return 'invalid'; end if;
  if not p_succeeded and p_result_ciphertext is not null then return 'invalid'; end if;
  v_status := case when p_succeeded then 'tool_completed' else 'retryable_failed' end;
  select coalesce(jsonb_agg(case when item->>'step_id' = p_step_id::text then
    (item - 'lease_id' - 'lease_until_ms') || jsonb_build_object('status', v_status) ||
      case when p_succeeded then jsonb_build_object('result_ciphertext', p_result_ciphertext) else '{}'::jsonb end
    else item end), '[]'::jsonb) into v_decisions from jsonb_array_elements(v_decisions) item;
  update public.tasks set drive_step_decisions = v_decisions where id = p_task_id and user_id = p_user_id;
  return v_status;
end;
$$;
revoke all on function public.finish_pending_drive_step(uuid, uuid, uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.finish_pending_drive_step(uuid, uuid, uuid, uuid, boolean, text) to service_role;

-- Never expose the encrypted result after task closure, expiry, or permission
-- revocation. A caller must verify the envelope before asking for a result.
create function public.load_pending_drive_step_result(p_user_id uuid, p_task_id uuid, p_step_id uuid)
returns jsonb language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  v_step jsonb;
  v_now_ms bigint;
begin
  if p_user_id is null or p_task_id is null or p_step_id is null then return jsonb_build_object('status', 'invalid'); end if;
  if not public.can_run_google_drive_agent_tool(p_user_id, p_task_id) then return jsonb_build_object('status', 'unavailable'); end if;
  select item into v_step from public.tasks t, lateral jsonb_array_elements(t.drive_step_decisions) item
    where t.id = p_task_id and t.user_id = p_user_id and t.status = 'active' and item->>'step_id' = p_step_id::text;
  if v_step is null then return jsonb_build_object('status', 'unavailable'); end if;
  v_now_ms := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
  if (v_step->>'expires_ms')::bigint <= v_now_ms then return jsonb_build_object('status', 'expired'); end if;
  if v_step->>'status' is distinct from 'tool_completed' or v_step->>'result_ciphertext' is null then
    return jsonb_build_object('status', 'not_ready');
  end if;
  return jsonb_build_object('status', 'ready', 'result_ciphertext', v_step->>'result_ciphertext');
end;
$$;
revoke all on function public.load_pending_drive_step_result(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.load_pending_drive_step_result(uuid, uuid, uuid) to service_role;

-- Model context contains only ciphertext supplied by the trusted server. It is
-- kept with its task for purge ownership; expiry blocks reads, while physical
-- cleanup happens at a later registration, rejection, or deletion of the task.
create function public.register_pending_drive_context(
  p_user_id uuid, p_task_id uuid, p_step_id uuid, p_expires_ms bigint, p_ciphertext text
) returns text language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  v_contexts jsonb;
  v_decisions jsonb;
  v_now_ms bigint;
begin
  if p_user_id is null or p_task_id is null or p_step_id is null or p_expires_ms is null
     or p_ciphertext is null or length(p_ciphertext) = 0 or length(p_ciphertext) > 600000 then return 'invalid'; end if;
  select drive_step_contexts, drive_step_decisions into v_contexts, v_decisions from public.tasks
    where id = p_task_id and user_id = p_user_id and status = 'active' for update;
  if not found then return 'unavailable'; end if;
  v_now_ms := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
  if p_expires_ms <= v_now_ms or p_expires_ms > v_now_ms + 600000 then return 'expired'; end if;
  select coalesce(jsonb_agg(item), '[]'::jsonb) into v_contexts from jsonb_array_elements(v_contexts) item
    where (item->>'expires_ms')::bigint > v_now_ms;
  if exists (select 1 from jsonb_array_elements(v_contexts) item where item->>'step_id' = p_step_id::text)
    or exists (select 1 from jsonb_array_elements(v_decisions) item where item->>'step_id' = p_step_id::text) then return 'conflict'; end if;
  if jsonb_array_length(v_contexts) >= 4 then return 'capacity'; end if;
  update public.tasks set drive_step_contexts = v_contexts || jsonb_build_array(
    jsonb_build_object('step_id', p_step_id, 'expires_ms', p_expires_ms, 'ciphertext', p_ciphertext)
  ) where id = p_task_id and user_id = p_user_id;
  return 'registered';
end;
$$;
revoke all on function public.register_pending_drive_context(uuid, uuid, uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.register_pending_drive_context(uuid, uuid, uuid, bigint, text) to service_role;

create function public.load_pending_drive_context(p_user_id uuid, p_task_id uuid, p_step_id uuid)
returns jsonb language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  v_context jsonb;
  v_decision jsonb;
  v_now_ms bigint;
begin
  if p_user_id is null or p_task_id is null or p_step_id is null then return jsonb_build_object('status', 'invalid'); end if;
  if not public.can_run_google_drive_agent_tool(p_user_id, p_task_id) then return jsonb_build_object('status', 'unavailable'); end if;
  select c.item, d.item into v_context, v_decision from public.tasks t,
    lateral jsonb_array_elements(t.drive_step_contexts) c(item),
    lateral jsonb_array_elements(t.drive_step_decisions) d(item)
    where t.id = p_task_id and t.user_id = p_user_id and t.status = 'active'
      and c.item->>'step_id' = p_step_id::text and d.item->>'step_id' = p_step_id::text;
  if v_context is null or v_decision is null or v_decision->>'decision' is distinct from 'allow' then
    return jsonb_build_object('status', 'unavailable');
  end if;
  v_now_ms := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
  if (v_context->>'expires_ms')::bigint <= v_now_ms or (v_decision->>'expires_ms')::bigint <= v_now_ms then
    return jsonb_build_object('status', 'expired');
  end if;
  return jsonb_build_object('status', 'ready', 'context_ciphertext', v_context->>'ciphertext');
end;
$$;
revoke all on function public.load_pending_drive_context(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.load_pending_drive_context(uuid, uuid, uuid) to service_role;
