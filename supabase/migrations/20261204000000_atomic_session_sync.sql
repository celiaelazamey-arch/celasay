-- All authorization and writes are in one transaction. Only the server's
-- service role can call this function; callers never choose p_user_id directly.
create or replace function public.sync_owned_session(
  p_action text, p_user_id uuid, p_owner_token text, p_session jsonb,
  p_files jsonb, p_messages jsonb, p_prune boolean
) returns jsonb
language plpgsql security invoker set search_path = pg_catalog, public
as $$
declare
  v_session public.agent_sessions%rowtype;
  v_file jsonb;
  v_message jsonb;
  v_count integer;
  v_pruned integer := 0;
begin
  if p_action not in ('sync', 'claim') or p_owner_token is null or length(p_owner_token) < 16
     or length(p_owner_token) > 128 or coalesce(p_session->>'id', '') = '' then
    raise exception 'invalid request';
  end if;

  if p_action = 'claim' then
    if p_user_id is null then return jsonb_build_object('error', 'forbidden'); end if;
    select * into v_session from public.agent_sessions where id = p_session->>'id' for update;
    if not found then return jsonb_build_object('error', 'not-found'); end if;
    if v_session.user_id is not null or v_session.owner_token <> p_owner_token then
      return jsonb_build_object('error', 'forbidden');
    end if;
    update public.agent_sessions set user_id = p_user_id, owner_token = '', updated_at = now()
      where id = v_session.id;
    return jsonb_build_object('ok', true, 'claimed', true);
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

  for v_message in select value from jsonb_array_elements(p_messages) loop
    insert into public.agent_messages as m (id, session_id, role, content, thinking, thinking_duration_ms, tool_calls, battle_candidates, battle_vote)
    values (v_message->>'id', v_session.id, v_message->>'role', v_message->>'content', v_message->>'thinking',
      (v_message->>'thinking_duration_ms')::integer, v_message->'tool_calls', v_message->'battle_candidates', v_message->>'battle_vote')
    on conflict (id) do update set role = excluded.role, content = excluded.content, thinking = excluded.thinking,
      thinking_duration_ms = excluded.thinking_duration_ms, tool_calls = excluded.tool_calls,
      battle_candidates = excluded.battle_candidates, battle_vote = excluded.battle_vote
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
revoke all on function public.sync_owned_session(text, uuid, text, jsonb, jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.sync_owned_session(text, uuid, text, jsonb, jsonb, jsonb, boolean) to service_role;
