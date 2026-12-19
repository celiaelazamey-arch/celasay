-- Separate agent approvals from OAuth grants. No direct client access.
-- Task IDs are opaque execution IDs, not agent_sessions IDs.
create table public.connector_tool_permissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('google_drive')),
  task_id text,
  permission_level text not null check (permission_level in ('task_only', 'always_allow')),
  created_at timestamptz not null default now(),
  constraint connector_permission_scope check (
    (permission_level = 'always_allow' and task_id is null) or
    (permission_level = 'task_only' and task_id is not null and length(task_id) between 1 and 128)
  ),
  constraint connector_permission_unique unique nulls not distinct (user_id, provider, task_id)
);
alter table public.connector_tool_permissions enable row level security;
revoke all on public.connector_tool_permissions from public, anon, authenticated;
grant select, insert, update, delete on public.connector_tool_permissions to service_role;

-- Preserve the existing purge contract and include connector approvals.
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

  -- Connector approvals are user data too; preserve the existing return contract.
  delete from public.connector_tool_permissions where user_id = p_user_id;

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
