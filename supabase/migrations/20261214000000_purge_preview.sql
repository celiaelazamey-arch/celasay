-- Controlled purge preview / verification (#111).
--
-- Read-only inventory for the authenticated user's server-derived UUID. The API
-- never accepts p_user_id from the browser and never returns `targets`; it hashes
-- them server-side and returns counts only. Calling the same function after
-- purge_user_data is the independent post-execution verification step.
--
-- This migration DOES NOT enable purge and DOES NOT modify purge_user_data.
-- `PURGE_OPS_ENABLED=false` remains the default application kill switch.

create or replace function public.preview_user_data(p_user_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_targets jsonb := '[]'::jsonb;
  v_optional jsonb := '[]'::jsonb;
  v_sessions int := 0;
  v_messages int := 0;
  v_files int := 0;
  v_connectors int := 0;
  v_operations int := 0;
  v_cache int := 0;
  v_queue int := 0;
begin
  if p_user_id is null then
    raise exception 'invalid-user-id' using errcode = '22023';
  end if;

  select count(*)::int into v_sessions
    from public.agent_sessions where user_id = p_user_id;
  select count(*)::int into v_messages
    from public.agent_messages m
    join public.agent_sessions s on s.id = m.session_id
   where s.user_id = p_user_id;
  select count(*)::int into v_files
    from public.workspace_files f
    join public.agent_sessions s on s.id = f.session_id
   where s.user_id = p_user_id;
  select count(*)::int into v_connectors
    from public.user_connectors where user_id = p_user_id;
  select count(*)::int into v_operations
    from public.session_op_idempotency where user_id = p_user_id;

  select coalesce(jsonb_agg(target order by target), '[]'::jsonb)
    into v_targets
    from (
      select 'session:' || s.id as target
        from public.agent_sessions s where s.user_id = p_user_id
      union all
      select 'message:' || m.id
        from public.agent_messages m
        join public.agent_sessions s on s.id = m.session_id
       where s.user_id = p_user_id
      union all
      select 'file:' || f.id::text
        from public.workspace_files f
        join public.agent_sessions s on s.id = f.session_id
       where s.user_id = p_user_id
      union all
      select 'connector:' || c.id::text
        from public.user_connectors c where c.user_id = p_user_id
      union all
      select 'idempotency:' || o.idempotency_key
        from public.session_op_idempotency o where o.user_id = p_user_id
    ) core_targets;

  -- Optional tables are dynamic because PGlite and installations without
  -- pgvector may legitimately not have response_cache.
  if to_regclass('public.response_cache') is not null then
    execute $sql$
      select count(*)::int,
             coalesce(jsonb_agg('response-cache:' || id::text order by id::text), '[]'::jsonb)
        from public.response_cache
       where user_id = $1
    $sql$ using p_user_id into v_cache, v_optional;
    v_targets := v_targets || v_optional;
  end if;

  if to_regclass('public.offline_agent_queue') is not null then
    execute $sql$
      select count(*)::int,
             coalesce(jsonb_agg('offline-queue:' || id::text order by id::text), '[]'::jsonb)
        from public.offline_agent_queue
       where user_id = $1
    $sql$ using p_user_id into v_queue, v_optional;
    v_targets := v_targets || v_optional;
  end if;

  return jsonb_build_object(
    'counts', jsonb_build_object(
      'sessions', v_sessions,
      'messages', v_messages,
      'files', v_files,
      'connectors', v_connectors,
      'idempotencyRows', v_operations,
      'responseCacheRows', v_cache,
      'offlineQueueRows', v_queue,
      'totalTargets', jsonb_array_length(v_targets)
    ),
    'targets', v_targets
  );
end;
$$;

revoke all on function public.preview_user_data(uuid) from public, anon, authenticated;
grant execute on function public.preview_user_data(uuid) to service_role;

-- Execute the exact preview inside one database transaction. The short table
-- locks close the check/delete TOCTOU window: a concurrent writer cannot insert
-- an unpreviewed child that is then silently cascade-deleted. This operation is
-- rare, user-initiated, and disabled by the application flag by default.
create or replace function public.execute_previewed_purge(
  p_user_id uuid,
  p_expected_targets jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_before jsonb;
  v_after jsonb;
  v_deleted jsonb;
  v_expected jsonb;
  v_current jsonb;
begin
  if p_user_id is null then
    raise exception 'invalid-user-id' using errcode = '22023';
  end if;
  if p_expected_targets is null or jsonb_typeof(p_expected_targets) <> 'array' then
    raise exception 'invalid-preview-targets' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_expected_targets) as item(value)
     where jsonb_typeof(value) <> 'string'
  ) then
    raise exception 'invalid-preview-targets' using errcode = '22023';
  end if;

  -- Bound waiting: lock contention cannot hang a serverless request forever.
  perform set_config('lock_timeout', '2000ms', true);
  lock table public.agent_sessions,
             public.agent_messages,
             public.workspace_files,
             public.user_connectors,
             public.session_op_idempotency
    in share row exclusive mode;
  if to_regclass('public.response_cache') is not null then
    execute 'lock table public.response_cache in share row exclusive mode';
  end if;
  if to_regclass('public.offline_agent_queue') is not null then
    execute 'lock table public.offline_agent_queue in share row exclusive mode';
  end if;

  v_before := public.preview_user_data(p_user_id);
  select coalesce(jsonb_agg(value order by value), '[]'::jsonb)
    into v_expected
    from jsonb_array_elements_text(p_expected_targets) as expected(value);
  select coalesce(jsonb_agg(value order by value), '[]'::jsonb)
    into v_current
    from jsonb_array_elements_text(v_before->'targets') as current(value);

  if v_expected <> v_current then
    return jsonb_build_object(
      'status', 'preview-changed',
      'remaining', v_before->'counts'
    );
  end if;

  v_deleted := public.purge_user_data(p_user_id);
  v_after := public.preview_user_data(p_user_id);
  if coalesce((v_after->'counts'->>'totalTargets')::int, -1) <> 0 then
    return jsonb_build_object(
      'status', 'partial',
      'deleted', v_deleted,
      'remaining', v_after->'counts'
    );
  end if;

  return jsonb_build_object(
    'status', 'verified',
    'deleted', v_deleted,
    'remaining', v_after->'counts'
  );
end;
$$;

revoke all on function public.execute_previewed_purge(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.execute_previewed_purge(uuid, jsonb) to service_role;
