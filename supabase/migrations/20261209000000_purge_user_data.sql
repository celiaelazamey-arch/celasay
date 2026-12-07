-- Foundation for a future authenticated erase flow. Not exposed as an API:
-- the caller must derive p_user_id from a verified identity, never from input.
-- This removes local connector credentials, not the provider's authorization.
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

  return jsonb_build_object('deletedSessions', v_sessions,
    'deletedConnectors', v_connectors, 'deletedIdempotencyRows', v_operations);
end;
$$;

revoke all on function public.purge_user_data(uuid) from public, anon, authenticated;
grant execute on function public.purge_user_data(uuid) to service_role;
