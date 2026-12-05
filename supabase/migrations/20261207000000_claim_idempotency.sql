-- F9a — idempotent session claim.
--
-- Problem (docs/security-01-reproducible-report.md §"Ambiguous 502"): a `claim`
-- may commit and then lose its HTTP response, so the client cannot tell
-- "committed" from "not applied". The recorded replay behaviour was `forbidden`
-- on retry — which is a lie, because the write did happen.
--
-- Fix: an actor-scoped idempotency key. A replayed key by the same user returns
-- the stored result verbatim instead of re-executing. Scoped by (user_id, key),
-- so one actor can never read another actor's result.
--
-- Scope, deliberately small: `claim` only (the state transition that breaks the
-- app on retry). `sync` keeps its existing convergent-upsert semantics; its own
-- replay gap is tracked separately and is NOT claimed as fixed here.
--
-- IMPORTANT: this function is built from the LATEST definition
-- (20261205000000_message_ordering.sql), which carries the `position` column
-- logic. Basing it on the older 0400 version would silently drop message
-- ordering — a real regression, and one the suite catches.

create table if not exists public.session_op_idempotency (
  user_id uuid not null references auth.users (id) on delete cascade,
  idempotency_key text not null,
  action text not null,
  payload_fingerprint text not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, idempotency_key),
  constraint session_op_idempotency_key_len check (length(idempotency_key) between 8 and 128),
  constraint session_op_idempotency_action check (action in ('claim'))
);

alter table public.session_op_idempotency enable row level security;
-- Deny-by-default: no policies at all. Only the service role reaches this table,
-- and only through the function below. No sequence exists (composite PK) — nothing to revoke.
revoke all on table public.session_op_idempotency from public, anon, authenticated;

-- Drop the legacy 7-argument signature first. Otherwise `create or replace` with an
-- extra defaulted parameter creates a SECOND overload and a 7-argument call becomes
-- ambiguous ("function ... is not unique"). With the old signature gone, the 7-arg
-- call resolves through the default — backward compatible and unambiguous.
drop function if exists public.sync_owned_session(text, uuid, text, jsonb, jsonb, jsonb, boolean);

create or replace function public.sync_owned_session(
  p_action text, p_user_id uuid, p_owner_token text, p_session jsonb,
  p_files jsonb, p_messages jsonb, p_prune boolean,
  p_idempotency_key text default null
) returns jsonb
language plpgsql security invoker set search_path = pg_catalog, public
as $$
declare
  v_session public.agent_sessions%rowtype;
  v_file jsonb;
  v_row record;
  v_message jsonb;
  v_pos integer;
  v_count integer;
  v_pruned integer := 0;
  v_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_fingerprint text;
  v_stored public.session_op_idempotency%rowtype;
  v_result jsonb;
begin
  if p_action not in ('sync', 'claim') or p_owner_token is null or length(p_owner_token) < 16
     or length(p_owner_token) > 128 or coalesce(p_session->>'id', '') = '' then
    raise exception 'invalid request';
  end if;

  if p_action = 'claim' then
    if p_user_id is null then return jsonb_build_object('error', 'forbidden'); end if;

    -- Fingerprint binds the key to the exact target session: reusing a key for a
    -- different session is rejected rather than silently answered with a stale row.
    v_fingerprint := coalesce(p_session->>'id', '');

    if v_key is not null then
      insert into public.session_op_idempotency as k
        (user_id, idempotency_key, action, payload_fingerprint, result)
      values (p_user_id, v_key, 'claim', v_fingerprint, '{}'::jsonb)
      on conflict (user_id, idempotency_key) do nothing;

      -- Lock the key row for the whole transaction: a concurrent duplicate waits
      -- here, then reads the committed result instead of racing the mutation.
      select * into v_stored from public.session_op_idempotency
        where user_id = p_user_id and idempotency_key = v_key
        for update;

      if v_stored.payload_fingerprint <> v_fingerprint then
        raise exception 'idempotency key reused with a different payload';
      end if;

      if v_stored.result <> '{}'::jsonb then
        return v_stored.result;  -- replay: return the recorded outcome verbatim
      end if;
    end if;

    select * into v_session from public.agent_sessions where id = p_session->>'id' for update;
    if not found then
      v_result := jsonb_build_object('error', 'not-found');
    elsif v_session.user_id is not null or v_session.owner_token <> p_owner_token then
      v_result := jsonb_build_object('error', 'forbidden');
    else
      update public.agent_sessions set user_id = p_user_id, owner_token = '', updated_at = now()
        where id = v_session.id;
      v_result := jsonb_build_object('ok', true, 'claimed', true);
    end if;

    if v_key is not null then
      update public.session_op_idempotency set result = v_result
        where user_id = p_user_id and idempotency_key = v_key;
    end if;
    return v_result;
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

  for v_row in
    select elem, (ord - 1)::integer as pos
    from jsonb_array_elements(p_messages) with ordinality as t(elem, ord)
  loop
    v_message := v_row.elem;
    v_pos := coalesce((v_message->>'position')::integer, v_row.pos);
    insert into public.agent_messages as m (
      id, session_id, role, content, thinking, thinking_duration_ms,
      tool_calls, battle_candidates, battle_vote, position
    )
    values (
      v_message->>'id', v_session.id, v_message->>'role', v_message->>'content',
      v_message->>'thinking', (v_message->>'thinking_duration_ms')::integer,
      v_message->'tool_calls', v_message->'battle_candidates',
      v_message->>'battle_vote', v_pos
    )
    on conflict (id) do update set
      role = excluded.role,
      content = excluded.content,
      thinking = excluded.thinking,
      thinking_duration_ms = excluded.thinking_duration_ms,
      tool_calls = excluded.tool_calls,
      battle_candidates = excluded.battle_candidates,
      battle_vote = excluded.battle_vote,
      position = excluded.position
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
-- One signature only (8 args, last defaulted): 7-argument callers keep working.
revoke all on function public.sync_owned_session(text, uuid, text, jsonb, jsonb, jsonb, boolean, text) from public, anon, authenticated;
grant execute on function public.sync_owned_session(text, uuid, text, jsonb, jsonb, jsonb, boolean, text) to service_role;
