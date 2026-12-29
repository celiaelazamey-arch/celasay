-- PR4: complete content purge, explicit retention coverage, and resurrection prevention.
-- This migration is local until a separately approved production deployment.
-- Account entitlement/quota rows are governance data: they are inspected and
-- classified in preview, but are deliberately not deleted by content purge.

create table if not exists public.purge_tombstones (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id text not null check (char_length(session_id) between 1 and 500),
  purged_at timestamptz not null default now(),
  reason text not null default 'content-purge',
  primary key (user_id, session_id)
);

alter table public.purge_tombstones enable row level security;
revoke all on table public.purge_tombstones from public, anon, authenticated, service_role;
-- Tombstones are append-only for the service role.  In particular, no client
-- can clear one and make a deleted session writable again.
grant select, insert on table public.purge_tombstones to service_role;

-- The preview is the single inventory/coverage contract used by both execute
-- and the API.  Core tables and account-governance tables are required.  The
-- two pgvector tables may be absent only when pgvector itself is absent; if
-- pgvector exists but one of those tables is missing, coverage is incomplete.
create or replace function public.preview_user_data(p_user_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_sessions int := 0;
  v_messages int := 0;
  v_files int := 0;
  v_connectors int := 0;
  v_operations int := 0;
  v_cache int := 0;
  v_queue int := 0;
  v_drive int := 0;
  v_total int := 0;
  v_count int;
  v_optional jsonb;
  v_targets jsonb := '[]'::jsonb;
  v_content jsonb := '[]'::jsonb;
  v_retained jsonb := '[]'::jsonb;
  v_metadata jsonb := '[]'::jsonb;
  v_missing jsonb := '[]'::jsonb;
  v_optional_missing jsonb := '[]'::jsonb;
  v_complete boolean := true;
  v_vector boolean;
begin
  if p_user_id is null then
    raise exception 'invalid-user-id' using errcode = '22023';
  end if;

  v_vector := exists (select 1 from pg_type where typname = 'vector');

  if to_regclass('public.agent_sessions') is null then
    v_complete := false;
    v_missing := v_missing || jsonb_build_array('agent_sessions');
    v_content := v_content || jsonb_build_array(jsonb_build_object(
      'table', 'agent_sessions', 'status', 'missing', 'rows', 0, 'required', true));
  else
    select count(*)::int into v_count
      from public.agent_sessions where user_id = p_user_id;
    select coalesce(jsonb_agg('session:' || s.id order by s.id), '[]'::jsonb)
      into v_optional
      from public.agent_sessions s where s.user_id = p_user_id;
    v_sessions := v_count;
    v_total := v_total + v_count;
    v_targets := v_targets || v_optional;
    v_content := v_content || jsonb_build_array(jsonb_build_object(
      'table', 'agent_sessions', 'status', 'covered', 'rows', v_sessions, 'required', true));
  end if;

  if to_regclass('public.agent_messages') is null
     or to_regclass('public.agent_sessions') is null then
    v_complete := false;
    v_missing := v_missing || jsonb_build_array('agent_messages');
    v_content := v_content || jsonb_build_array(jsonb_build_object(
      'table', 'agent_messages', 'status', 'missing', 'rows', 0, 'required', true));
  else
    select count(*)::int into v_count
      from public.agent_messages m
      join public.agent_sessions s on s.id = m.session_id
     where s.user_id = p_user_id;
    select coalesce(jsonb_agg('message:' || m.id order by m.id), '[]'::jsonb)
      into v_optional
      from public.agent_messages m
      join public.agent_sessions s on s.id = m.session_id
     where s.user_id = p_user_id;
    v_messages := v_count;
    v_total := v_total + v_count;
    v_targets := v_targets || v_optional;
    v_content := v_content || jsonb_build_array(jsonb_build_object(
      'table', 'agent_messages', 'status', 'covered', 'rows', v_messages, 'required', true));
  end if;

  if to_regclass('public.workspace_files') is null
     or to_regclass('public.agent_sessions') is null then
    v_complete := false;
    v_missing := v_missing || jsonb_build_array('workspace_files');
    v_content := v_content || jsonb_build_array(jsonb_build_object(
      'table', 'workspace_files', 'status', 'missing', 'rows', 0, 'required', true));
  else
    select count(*)::int into v_count
      from public.workspace_files f
      join public.agent_sessions s on s.id = f.session_id
     where s.user_id = p_user_id;
    select coalesce(jsonb_agg('file:' || f.id::text order by f.id), '[]'::jsonb)
      into v_optional
      from public.workspace_files f
      join public.agent_sessions s on s.id = f.session_id
     where s.user_id = p_user_id;
    v_files := v_count;
    v_total := v_total + v_count;
    v_targets := v_targets || v_optional;
    v_content := v_content || jsonb_build_array(jsonb_build_object(
      'table', 'workspace_files', 'status', 'covered', 'rows', v_files, 'required', true));
  end if;

  if to_regclass('public.user_connectors') is null then
    v_complete := false;
    v_missing := v_missing || jsonb_build_array('user_connectors');
    v_content := v_content || jsonb_build_array(jsonb_build_object(
      'table', 'user_connectors', 'status', 'missing', 'rows', 0, 'required', true));
  else
    select count(*)::int into v_count
      from public.user_connectors where user_id = p_user_id;
    select coalesce(jsonb_agg('connector:' || c.id::text order by c.id), '[]'::jsonb)
      into v_optional
      from public.user_connectors c where c.user_id = p_user_id;
    v_connectors := v_count;
    v_total := v_total + v_count;
    v_targets := v_targets || v_optional;
    v_content := v_content || jsonb_build_array(jsonb_build_object(
      'table', 'user_connectors', 'status', 'covered', 'rows', v_connectors, 'required', true));
  end if;

  if to_regclass('public.session_op_idempotency') is null then
    v_complete := false;
    v_missing := v_missing || jsonb_build_array('session_op_idempotency');
    v_content := v_content || jsonb_build_array(jsonb_build_object(
      'table', 'session_op_idempotency', 'status', 'missing', 'rows', 0, 'required', true));
  else
    select count(*)::int into v_count
      from public.session_op_idempotency where user_id = p_user_id;
    select coalesce(jsonb_agg('idempotency:' || o.idempotency_key order by o.idempotency_key), '[]'::jsonb)
      into v_optional
      from public.session_op_idempotency o where o.user_id = p_user_id;
    v_operations := v_count;
    v_total := v_total + v_count;
    v_targets := v_targets || v_optional;
    v_content := v_content || jsonb_build_array(jsonb_build_object(
      'table', 'session_op_idempotency', 'status', 'covered', 'rows', v_operations, 'required', true));
  end if;

  if to_regclass('public.response_cache') is null then
    if v_vector then
      v_complete := false;
      v_missing := v_missing || jsonb_build_array('response_cache');
      v_content := v_content || jsonb_build_array(jsonb_build_object(
        'table', 'response_cache', 'status', 'missing', 'rows', 0, 'required', true));
    else
      v_optional_missing := v_optional_missing || jsonb_build_array('response_cache');
      v_content := v_content || jsonb_build_array(jsonb_build_object(
        'table', 'response_cache', 'status', 'not_present', 'rows', 0, 'required', false));
    end if;
  else
    execute $sql$
      select count(*)::int,
             coalesce(jsonb_agg('response-cache:' || id::text order by id::text), '[]'::jsonb)
        from public.response_cache
       where user_id = $1
    $sql$ using p_user_id into v_count, v_optional;
    v_cache := v_count;
    v_total := v_total + v_count;
    v_targets := v_targets || v_optional;
    v_content := v_content || jsonb_build_array(jsonb_build_object(
      'table', 'response_cache', 'status', 'covered', 'rows', v_cache, 'required', false));
  end if;

  if to_regclass('public.offline_agent_queue') is null then
    v_complete := false;
    v_missing := v_missing || jsonb_build_array('offline_agent_queue');
    v_content := v_content || jsonb_build_array(jsonb_build_object(
      'table', 'offline_agent_queue', 'status', 'missing', 'rows', 0, 'required', true));
  else
    execute $sql$
      select count(*)::int,
             coalesce(jsonb_agg('offline-queue:' || id::text order by id::text), '[]'::jsonb)
        from public.offline_agent_queue
       where user_id = $1
    $sql$ using p_user_id into v_count, v_optional;
    v_queue := v_count;
    v_total := v_total + v_count;
    v_targets := v_targets || v_optional;
    v_content := v_content || jsonb_build_array(jsonb_build_object(
      'table', 'offline_agent_queue', 'status', 'covered', 'rows', v_queue, 'required', true));
  end if;

  if to_regclass('public.drive_file_index') is null then
    if v_vector then
      v_complete := false;
      v_missing := v_missing || jsonb_build_array('drive_file_index');
      v_content := v_content || jsonb_build_array(jsonb_build_object(
        'table', 'drive_file_index', 'status', 'missing', 'rows', 0, 'required', true));
    else
      v_optional_missing := v_optional_missing || jsonb_build_array('drive_file_index');
      v_content := v_content || jsonb_build_array(jsonb_build_object(
        'table', 'drive_file_index', 'status', 'not_present', 'rows', 0, 'required', false));
    end if;
  else
    execute $sql$
      select count(*)::int,
             coalesce(jsonb_agg('drive-file:' || id::text order by id::text), '[]'::jsonb)
        from public.drive_file_index
       where user_id = $1
    $sql$ using p_user_id into v_count, v_optional;
    v_drive := v_count;
    v_total := v_total + v_count;
    v_targets := v_targets || v_optional;
    v_content := v_content || jsonb_build_array(jsonb_build_object(
      'table', 'drive_file_index', 'status', 'covered', 'rows', v_drive, 'required', false));
  end if;

  -- These rows are intentionally retained.  They are counted here, never
  -- added to targets or totalTargets, so a quota cannot be reset by purge.
  if to_regclass('public.account_entitlements') is null then
    v_complete := false;
    v_missing := v_missing || jsonb_build_array('account_entitlements');
    v_retained := v_retained || jsonb_build_array(jsonb_build_object(
      'table', 'account_entitlements', 'status', 'missing', 'rows', 0,
      'required', true, 'policy', 'retained_account_data'));
  else
    execute 'select count(*)::int from public.account_entitlements where user_id = $1'
      using p_user_id into v_count;
    v_retained := v_retained || jsonb_build_array(jsonb_build_object(
      'table', 'account_entitlements', 'status', 'covered', 'rows', v_count,
      'required', true, 'policy', 'retained_account_data'));
  end if;

  if to_regclass('public.workspace_quotas') is null then
    v_complete := false;
    v_missing := v_missing || jsonb_build_array('workspace_quotas');
    v_retained := v_retained || jsonb_build_array(jsonb_build_object(
      'table', 'workspace_quotas', 'status', 'missing', 'rows', 0,
      'required', true, 'policy', 'retained_account_data'));
  else
    execute 'select count(*)::int from public.workspace_quotas where user_id = $1'
      using p_user_id into v_count;
    v_retained := v_retained || jsonb_build_array(jsonb_build_object(
      'table', 'workspace_quotas', 'status', 'covered', 'rows', v_count,
      'required', true, 'policy', 'retained_account_data'));
  end if;

  if to_regclass('public.workspace_quota_reservations') is null then
    v_complete := false;
    v_missing := v_missing || jsonb_build_array('workspace_quota_reservations');
    v_retained := v_retained || jsonb_build_array(jsonb_build_object(
      'table', 'workspace_quota_reservations', 'status', 'missing', 'rows', 0,
      'required', true, 'policy', 'retained_account_data'));
  else
    execute 'select count(*)::int from public.workspace_quota_reservations where user_id = $1'
      using p_user_id into v_count;
    v_retained := v_retained || jsonb_build_array(jsonb_build_object(
      'table', 'workspace_quota_reservations', 'status', 'covered', 'rows', v_count,
      'required', true, 'policy', 'retained_account_data'));
  end if;

  -- Tombstones are metadata, not purge targets: deleting them would reopen the
  -- resurrection window.  Their presence is part of coverage, not content.
  if to_regclass('public.purge_tombstones') is null then
    v_complete := false;
    v_missing := v_missing || jsonb_build_array('purge_tombstones');
    v_metadata := v_metadata || jsonb_build_array(jsonb_build_object(
      'table', 'purge_tombstones', 'status', 'missing', 'rows', 0,
      'required', true, 'policy', 'retained_tombstone'));
  else
    execute 'select count(*)::int from public.purge_tombstones where user_id = $1'
      using p_user_id into v_count;
    v_metadata := v_metadata || jsonb_build_array(jsonb_build_object(
      'table', 'purge_tombstones', 'status', 'covered', 'rows', v_count,
      'required', true, 'policy', 'retained_tombstone'));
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
      'driveFileRows', v_drive,
      'totalTargets', v_total),
    'targets', v_targets,
    'coverage', jsonb_build_object(
      'version', 1,
      'complete', v_complete,
      'content', v_content,
      'retained_account_data', v_retained,
      'metadata', v_metadata,
      'missing', v_missing,
      'optional_missing', v_optional_missing));
end;
$$;

revoke all on function public.preview_user_data(uuid) from public, anon, authenticated;
grant execute on function public.preview_user_data(uuid) to service_role;

-- Delete all content owned by one authenticated user, while preserving account
-- governance rows.  The coverage check happens before the first write.
create or replace function public.purge_user_data(p_user_id uuid)
returns jsonb
language plpgsql security invoker
set search_path = pg_catalog, public
as $$
declare
  v_sessions int;
  v_connectors int;
  v_operations int;
  v_preview jsonb;
begin
  if p_user_id is null then
    raise exception 'invalid-user-id' using errcode = '22023';
  end if;

  perform set_config('lock_timeout', '2000ms', true);
  lock table public.agent_sessions in share row exclusive mode;
  lock table public.agent_messages in share row exclusive mode;
  lock table public.workspace_files in share row exclusive mode;
  lock table public.user_connectors in share row exclusive mode;
  lock table public.session_op_idempotency in share row exclusive mode;
  if to_regclass('public.response_cache') is not null then
    execute 'lock table public.response_cache in share row exclusive mode';
  end if;
  if to_regclass('public.offline_agent_queue') is not null then
    execute 'lock table public.offline_agent_queue in share row exclusive mode';
  end if;
  if to_regclass('public.drive_file_index') is not null then
    execute 'lock table public.drive_file_index in share row exclusive mode';
  end if;
  lock table public.purge_tombstones in share row exclusive mode;

  -- All purge paths and authenticated sync use this same key and lock order.
  perform pg_advisory_xact_lock(hashtextextended('celasay:purge:' || p_user_id::text, 0));

  v_preview := public.preview_user_data(p_user_id);
  if coalesce(v_preview->'coverage'->>'complete', 'false') <> 'true' then
    raise exception 'purge-coverage-incomplete' using errcode = 'P0001';
  end if;

  -- Tombstones are written before any session disappears.  They survive the
  -- content purge and prevent a stale device from inserting the same session.
  insert into public.purge_tombstones (user_id, session_id, reason)
  select p_user_id, s.id, 'purge_user_data'
    from public.agent_sessions s where s.user_id = p_user_id
  on conflict (user_id, session_id) do nothing;

  delete from public.agent_messages
   where session_id in (select id from public.agent_sessions where user_id = p_user_id);
  delete from public.workspace_files
   where session_id in (select id from public.agent_sessions where user_id = p_user_id);
  delete from public.agent_sessions where user_id = p_user_id;
  get diagnostics v_sessions = row_count;
  delete from public.user_connectors where user_id = p_user_id;
  get diagnostics v_connectors = row_count;
  delete from public.session_op_idempotency where user_id = p_user_id;
  get diagnostics v_operations = row_count;

  if to_regclass('public.response_cache') is not null then
    delete from public.response_cache where user_id = p_user_id;
  end if;
  if to_regclass('public.offline_agent_queue') is not null then
    delete from public.offline_agent_queue where user_id = p_user_id;
  end if;
  if to_regclass('public.drive_file_index') is not null then
    delete from public.drive_file_index where user_id = p_user_id;
  end if;

  -- Keep the established response contract unchanged.
  return jsonb_build_object('deletedSessions', v_sessions,
    'deletedConnectors', v_connectors, 'deletedIdempotencyRows', v_operations);
end;
$$;

revoke all on function public.purge_user_data(uuid) from public, anon, authenticated;
grant execute on function public.purge_user_data(uuid) to service_role;

-- Execute the exact preview in one transaction.  Coverage is checked in SQL,
-- not only in TypeScript, before any deletion and again after deletion.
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

  perform set_config('lock_timeout', '2000ms', true);
  lock table public.agent_sessions in share row exclusive mode;
  lock table public.agent_messages in share row exclusive mode;
  lock table public.workspace_files in share row exclusive mode;
  lock table public.user_connectors in share row exclusive mode;
  lock table public.session_op_idempotency in share row exclusive mode;
  if to_regclass('public.response_cache') is not null then
    execute 'lock table public.response_cache in share row exclusive mode';
  end if;
  if to_regclass('public.offline_agent_queue') is not null then
    execute 'lock table public.offline_agent_queue in share row exclusive mode';
  end if;
  if to_regclass('public.drive_file_index') is not null then
    execute 'lock table public.drive_file_index in share row exclusive mode';
  end if;
  lock table public.purge_tombstones in share row exclusive mode;
  perform pg_advisory_xact_lock(hashtextextended('celasay:purge:' || p_user_id::text, 0));

  v_before := public.preview_user_data(p_user_id);
  if coalesce(v_before->'coverage'->>'complete', 'false') <> 'true' then
    return jsonb_build_object(
      'status', 'coverage-incomplete', 'executed', false,
      'remaining', v_before->'counts', 'coverage', v_before->'coverage');
  end if;

  select coalesce(jsonb_agg(value order by value), '[]'::jsonb)
    into v_expected
    from jsonb_array_elements_text(p_expected_targets) as expected(value);
  select coalesce(jsonb_agg(value order by value), '[]'::jsonb)
    into v_current
    from jsonb_array_elements_text(v_before->'targets') as current(value);

  if v_expected <> v_current then
    return jsonb_build_object(
      'status', 'preview-changed', 'executed', false,
      'remaining', v_before->'counts', 'coverage', v_before->'coverage');
  end if;

  v_deleted := public.purge_user_data(p_user_id);
  v_after := public.preview_user_data(p_user_id);
  if coalesce(v_after->'coverage'->>'complete', 'false') <> 'true' then
    return jsonb_build_object(
      'status', 'coverage-incomplete', 'executed', true,
      'deleted', v_deleted, 'remaining', v_after->'counts', 'coverage', v_after->'coverage');
  end if;
  if coalesce((v_after->'counts'->>'totalTargets')::int, -1) <> 0 then
    return jsonb_build_object(
      'status', 'partial', 'executed', true,
      'deleted', v_deleted, 'remaining', v_after->'counts', 'coverage', v_after->'coverage');
  end if;

  return jsonb_build_object(
    'status', 'verified', 'executed', true,
    'deleted', v_deleted, 'remaining', v_after->'counts', 'coverage', v_after->'coverage');
end;
$$;

revoke all on function public.execute_previewed_purge(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.execute_previewed_purge(uuid, jsonb) to service_role;

-- Retention uses the same content scope as full purge.  Sessions retain the
-- existing 90-day default; idempotency retains its existing 24-hour default.
-- Other content tables use their own updated/created timestamp with the session
-- window.  Account entitlement/quota rows are deliberately not touched.
create or replace function public.purge_expired_data(
  p_session_days int default 90,
  p_idempotency_hours int default 24
) returns jsonb
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_sessions int := 0;
  v_messages int := 0;
  v_files int := 0;
  v_ops int := 0;
  v_connectors int := 0;
  v_cache int := 0;
  v_queue int := 0;
  v_drive int := 0;
  v_user_id uuid;
begin
  if p_session_days is null or p_session_days < 1 or p_session_days > 3650 then
    raise exception 'invalid-session-days: %', p_session_days using errcode = '22023';
  end if;
  if p_idempotency_hours is null or p_idempotency_hours < 1 or p_idempotency_hours > 8760 then
    raise exception 'invalid-idempotency-hours: %', p_idempotency_hours using errcode = '22023';
  end if;

  -- Fail before any write if a required table is absent.  Optional vector
  -- tables are allowed to be absent only when pgvector is unavailable.
  if to_regclass('public.agent_sessions') is null
     or to_regclass('public.agent_messages') is null
     or to_regclass('public.workspace_files') is null
     or to_regclass('public.user_connectors') is null
     or to_regclass('public.session_op_idempotency') is null
     or to_regclass('public.offline_agent_queue') is null
     or to_regclass('public.account_entitlements') is null
     or to_regclass('public.workspace_quotas') is null
     or to_regclass('public.workspace_quota_reservations') is null
     or to_regclass('public.purge_tombstones') is null then
    raise exception 'purge-coverage-incomplete' using errcode = 'P0001';
  end if;
  if exists (select 1 from pg_type where typname = 'vector')
     and (to_regclass('public.response_cache') is null
          or to_regclass('public.drive_file_index') is null) then
    raise exception 'purge-coverage-incomplete' using errcode = 'P0001';
  end if;

  perform set_config('lock_timeout', '2000ms', true);
  lock table public.agent_sessions in share row exclusive mode;
  lock table public.agent_messages in share row exclusive mode;
  lock table public.workspace_files in share row exclusive mode;
  lock table public.user_connectors in share row exclusive mode;
  lock table public.session_op_idempotency in share row exclusive mode;
  if to_regclass('public.response_cache') is not null then
    execute 'lock table public.response_cache in share row exclusive mode';
  end if;
  if to_regclass('public.offline_agent_queue') is not null then
    execute 'lock table public.offline_agent_queue in share row exclusive mode';
  end if;
  if to_regclass('public.drive_file_index') is not null then
    execute 'lock table public.drive_file_index in share row exclusive mode';
  end if;
  lock table public.purge_tombstones in share row exclusive mode;

  -- Table locks exclude sync writers; these per-user locks provide the same
  -- advisory serialization as user-initiated purge for every expired session.
  for v_user_id in
    select distinct user_id from public.agent_sessions
     where user_id is not null
       and updated_at < now() - make_interval(days => p_session_days)
     order by user_id
  loop
    perform pg_advisory_xact_lock(hashtextextended('celasay:purge:' || v_user_id::text, 0));
  end loop;

  insert into public.purge_tombstones (user_id, session_id, reason)
  select s.user_id, s.id, 'retention-expired'
    from public.agent_sessions s
   where s.user_id is not null
     and s.updated_at < now() - make_interval(days => p_session_days)
  on conflict (user_id, session_id) do nothing;

  with expired as (
    select id from public.agent_sessions
    where updated_at < now() - make_interval(days => p_session_days)
  ), doomed_messages as (
    select id from public.agent_messages where session_id in (select id from expired)
  ), doomed_files as (
    select id from public.workspace_files where session_id in (select id from expired)
  ), deleted as (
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

  with gone as (
    delete from public.user_connectors
    where updated_at < now() - make_interval(days => p_session_days)
    returning 1
  )
  select count(*) into v_connectors from gone;

  if to_regclass('public.response_cache') is not null then
    execute $sql$
      with gone as (
        delete from public.response_cache
        where created_at < now() - make_interval(days => $1)
        returning 1
      ) select count(*) from gone
    $sql$ using p_session_days into v_cache;
  end if;

  execute $sql$
    with gone as (
      delete from public.offline_agent_queue
      where updated_at < now() - make_interval(days => $1)
      returning 1
    ) select count(*) from gone
  $sql$ using p_session_days into v_queue;

  if to_regclass('public.drive_file_index') is not null then
    execute $sql$
      with gone as (
        delete from public.drive_file_index
        where updated_at < now() - make_interval(days => $1)
        returning 1
      ) select count(*) from gone
    $sql$ using p_session_days into v_drive;
  end if;

  return jsonb_build_object(
    'deletedSessions', v_sessions,
    'deletedMessages', v_messages,
    'deletedFiles', v_files,
    'deletedIdempotencyRows', v_ops,
    'deletedConnectors', v_connectors,
    'deletedResponseCacheRows', v_cache,
    'deletedOfflineQueueRows', v_queue,
    'deletedDriveFileRows', v_drive,
    'sessionCutoffDays', p_session_days,
    'idempotencyCutoffHours', p_idempotency_hours);
end;
$$;

revoke all on function public.purge_expired_data(int, int) from public, anon, authenticated;
grant execute on function public.purge_expired_data(int, int) to service_role;

-- Preserve the existing eight-argument RPC (the last argument remains
-- optional), but serialize authenticated sync with purge and reject a session
-- whose ID is tombstoned.  Table locks precede the advisory lock in every
-- path, preventing lock-order inversion.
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

  lock table public.agent_sessions in row exclusive mode;
  lock table public.agent_messages in row exclusive mode;
  lock table public.workspace_files in row exclusive mode;
  lock table public.user_connectors in row exclusive mode;
  lock table public.session_op_idempotency in row exclusive mode;
  lock table public.purge_tombstones in row exclusive mode;
  if p_user_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('celasay:purge:' || p_user_id::text, 0));
  end if;

  -- Authenticated sync is scoped to its account.  The legacy owner-token sync
  -- has no user_id, so a tombstone for the globally unique session ID is the
  -- only safe way to prevent an old browser from recreating purged content.
  if exists (
    select 1 from public.purge_tombstones t
     where t.session_id = coalesce(p_session->>'id', '')
       and (p_user_id is null or t.user_id = p_user_id)
  ) then
    return jsonb_build_object('ok', false, 'error', 'purged');
  end if;

  if p_action = 'claim' then
    if p_user_id is null then return jsonb_build_object('error', 'forbidden'); end if;

    v_fingerprint := coalesce(p_session->>'id', '');

    if v_key is not null then
      insert into public.session_op_idempotency as k
        (user_id, idempotency_key, action, payload_fingerprint, result)
      values (p_user_id, v_key, 'claim', v_fingerprint, '{}'::jsonb)
      on conflict (user_id, idempotency_key) do nothing;

      select * into v_stored from public.session_op_idempotency
        where user_id = p_user_id and idempotency_key = v_key
        for update;

      if v_stored.payload_fingerprint <> v_fingerprint then
        raise exception 'idempotency key reused with a different payload';
      end if;

      if v_stored.result <> '{}'::jsonb then
        return v_stored.result;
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
revoke all on function public.sync_owned_session(text, uuid, text, jsonb, jsonb, jsonb, boolean, text) from public, anon, authenticated;
grant execute on function public.sync_owned_session(text, uuid, text, jsonb, jsonb, jsonb, boolean, text) to service_role;
