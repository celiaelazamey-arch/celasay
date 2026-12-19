-- A task is not a session or a run. Sessions may not have synced yet.
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id text,
  status text not null default 'active' check (status in ('active', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tasks_id_user_unique unique (id, user_id)
);
create index tasks_user_id_idx on public.tasks(user_id);
alter table public.tasks enable row level security;
revoke all on public.tasks from public, anon, authenticated;
grant select, insert, update, delete on public.tasks to service_role;

-- This deliberately fails closed if an old task-only row is malformed or orphaned.
alter table public.connector_tool_permissions
  drop constraint connector_permission_scope,
  alter column task_id type uuid using task_id::uuid,
  add constraint connector_permission_scope check (
    (permission_level = 'always_allow' and task_id is null) or
    (permission_level = 'task_only' and task_id is not null)
  ),
  add constraint connector_permission_task_owner_fk foreign key (task_id, user_id)
    references public.tasks(id, user_id) on delete cascade;

-- This function is server-only: p_user_id must come from authenticated identity.
-- Unsynced session ids are descriptive, never authority to access a session.
create function public.resolve_agent_task(p_user_id uuid, p_task_id uuid, p_session_id text)
returns uuid language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  v_owner uuid;
  v_task_id uuid;
begin
  if p_user_id is null then return null; end if;
  if p_session_id is not null then
    select user_id into v_owner from public.agent_sessions where id = p_session_id;
    if found and v_owner is distinct from p_user_id then return null; end if;
  end if;
  if p_task_id is not null then
    select id into v_task_id from public.tasks
      where id = p_task_id and user_id = p_user_id and status = 'active'
        and (p_session_id is null or session_id is null or session_id = p_session_id);
    return v_task_id;
  end if;
  insert into public.tasks(user_id, session_id) values (p_user_id, p_session_id)
    returning id into v_task_id;
  return v_task_id;
end;
$$;
revoke all on function public.resolve_agent_task(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.resolve_agent_task(uuid, uuid, text) to service_role;

-- Locking the task row serializes approvals against status transitions.
create function public.approve_connector_for_task(p_user_id uuid, p_task_id uuid, p_provider text)
returns boolean language plpgsql security invoker set search_path = pg_catalog, public as $$
begin
  perform 1 from public.tasks
    where id = p_task_id and user_id = p_user_id and status = 'active'
    for update;
  if not found then return false; end if;
  insert into public.connector_tool_permissions(user_id, provider, task_id, permission_level)
    values (p_user_id, p_provider, p_task_id, 'task_only')
    on conflict (user_id, provider, task_id)
    do update set permission_level = excluded.permission_level;
  return true;
end;
$$;
revoke all on function public.approve_connector_for_task(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.approve_connector_for_task(uuid, uuid, text) to service_role;

-- The agent must have an active owned task even for a global grant.
create function public.can_run_google_drive_agent_tool(p_user_id uuid, p_task_id uuid)
returns boolean language sql stable security invoker set search_path = pg_catalog, public as $$
  select exists (
    select 1 from public.tasks t
    where t.id = p_task_id and t.user_id = p_user_id and t.status = 'active'
      and exists (
        select 1 from public.connector_tool_permissions p
        where p.user_id = t.user_id and p.provider = 'google_drive'
          and ((p.permission_level = 'always_allow' and p.task_id is null)
            or (p.permission_level = 'task_only' and p.task_id = t.id))
      )
  );
$$;
revoke all on function public.can_run_google_drive_agent_tool(uuid, uuid) from public, anon, authenticated;
grant execute on function public.can_run_google_drive_agent_tool(uuid, uuid) to service_role;

-- A close that follows a successful approval removes it; a close that wins the
-- row lock causes the approval to fail. Terminal tasks cannot be reopened.
create function public.tasks_close_approvals() returns trigger
language plpgsql security invoker set search_path = pg_catalog, public as $$
begin
  if old.status <> 'active' and new.status <> old.status then
    raise exception 'task-already-closed';
  end if;
  if old.status = 'active' and new.status <> 'active' then
    delete from public.connector_tool_permissions where task_id = old.id and user_id = old.user_id;
  end if;
  return new;
end;
$$;
revoke all on function public.tasks_close_approvals() from public, anon, authenticated;
create trigger tasks_close_approvals before update of status on public.tasks
for each row execute function public.tasks_close_approvals();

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

  -- Use the same table order as execute_previewed_purge, including optional
  -- tables. EXCLUSIVE blocks the approval RPC's SELECT FOR UPDATE table lock.
  lock table public.agent_sessions, public.agent_messages, public.workspace_files,
             public.user_connectors, public.session_op_idempotency
    in share row exclusive mode;
  lock table public.tasks in exclusive mode;
  lock table public.connector_tool_permissions in share row exclusive mode;
  if to_regclass('public.response_cache') is not null then
    execute 'lock table public.response_cache in share row exclusive mode';
  end if;
  if to_regclass('public.offline_agent_queue') is not null then
    execute 'lock table public.offline_agent_queue in share row exclusive mode';
  end if;

  -- Messages and workspace files are deleted by the session foreign keys.
  delete from public.agent_sessions where user_id = p_user_id;
  get diagnostics v_sessions = row_count;
  delete from public.user_connectors where user_id = p_user_id;
  get diagnostics v_connectors = row_count;
  delete from public.session_op_idempotency where user_id = p_user_id;
  get diagnostics v_operations = row_count;

  -- Row/table lock ordering is tasks then permissions (the approval RPC also
  -- locks a task before touching permissions). Delete children explicitly.
  delete from public.connector_tool_permissions where user_id = p_user_id;
  delete from public.tasks where user_id = p_user_id;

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

revoke all on function public.purge_user_data(uuid) from public, anon, authenticated;
grant execute on function public.purge_user_data(uuid) to service_role;

-- Include these tables in both target inventory and the exact-set transaction.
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
  v_tasks int := 0;
  v_approvals int := 0;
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
  select count(*)::int into v_tasks from public.tasks where user_id = p_user_id;
  select count(*)::int into v_approvals from public.connector_tool_permissions where user_id = p_user_id;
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
      select 'task:' || t.id::text
        from public.tasks t where t.user_id = p_user_id
      union all
      select 'connector-approval:' || p.id::text
        from public.connector_tool_permissions p where p.user_id = p_user_id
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
      'tasks', v_tasks,
      'connectorPermissions', v_approvals,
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
  -- EXCLUSIVE also blocks SELECT FOR UPDATE in the task approval RPC.
  lock table public.tasks in exclusive mode;
  lock table public.connector_tool_permissions in share row exclusive mode;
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
