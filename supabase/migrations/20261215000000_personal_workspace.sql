-- No extra profile store: the verified Auth UUID and existing workspace rows
-- are canonical. Existing purge preview, cascade and ownership rules still apply.
create or replace function public.ensure_personal_workspace(p_user_id uuid, p_language text)
returns jsonb language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  v_id text;
begin
  if p_user_id is null then
    raise exception 'missing user' using errcode = '22023';
  end if;
  -- Serialize first-login retries across devices. Never adopt anonymous rows.
  perform pg_advisory_xact_lock(hashtextextended('workspace:' || p_user_id::text, 0));
  select id into v_id from public.agent_sessions where user_id = p_user_id
    order by updated_at desc, id limit 1;
  if found then
    return jsonb_build_object('id', v_id, 'created', false);
  end if;
  insert into public.agent_sessions (id, title, user_id, owner_token)
    values ('sess_' || gen_random_uuid()::text,
      case when p_language = 'en' then 'New Agent Session' else 'مساحة عمل جديدة' end,
      p_user_id, '') returning id into v_id;
  return jsonb_build_object('id', v_id, 'created', true);
end;
$$;
revoke all on function public.ensure_personal_workspace(uuid, text) from public, anon, authenticated;
grant execute on function public.ensure_personal_workspace(uuid, text) to service_role;
