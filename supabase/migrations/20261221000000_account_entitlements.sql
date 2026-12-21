-- Phase 1: account-level entitlements (plan/status lifecycle) — local repo migration only.
--
-- Ownership & scope:
--   * Owns ONLY public.account_entitlements and public.admin_set_account_entitlement.
--   * Redefines no shared function and touches no pre-existing table.
--   * Does not create or alter any quota/usage-counter table (Phase 1 scope is entitlements only).
--   * Presence in supabase/migrations does NOT prove application to any live project;
--     applying migrations to a live database is an owner-only decision.
--
-- RLS and privilege reconciliation (deny-by-default, matching repo convention):
--   * RLS is enabled on public.account_entitlements with ZERO permissive policies.
--     Browser roles (anon / authenticated / PUBLIC) therefore fail on two independent layers:
--       (1) every table privilege is revoked from public, anon, authenticated (and service_role is re-granted minimally);
--       (2) RLS is enabled and no permissive policy exists, so direct PostgREST access from user JWTs is denied.
--   * Only service_role receives minimal table privileges (SELECT, INSERT, UPDATE — never DELETE:
--     lifecycle removal is expressed via status = 'revoked', not destructive row deletion).
--     In Supabase and in postgres-isolation.mjs, service_role carries BYPASSRLS and calls the invoker RPC.
--   * Why explicit REVOKEs are mandatory: Supabase and postgres-isolation.mjs configure default privileges in
--     schema public that grant table privileges and function EXECUTE to anon and authenticated on creation.
--     Revoking from PUBLIC alone is not enough — all three (public, anon, authenticated) are revoked explicitly.
--
-- Locking & concurrency contract:
--   * Every mutation runs inside public.admin_set_account_entitlement in ONE database transaction:
--       1. Validate arguments before touching shared state (SQLSTATE 22023 on invalid input).
--       2. Acquire pg_advisory_xact_lock(hashtextextended('account-entitlement:' || p_user_id::text, 0))
--          — a deterministic per-account 64-bit advisory lock scoped to the current transaction.
--          Postgres releases it automatically on COMMIT or ROLLBACK (including when raise exception aborts).
--       3. Read the target row with SELECT ... FOR UPDATE *after* acquiring the advisory lock.
--       4. Enforce optimistic version precondition:
--          - an absent row has effective version 0; an existing row has version >= 1;
--          - any mismatch between p_expected_version and current version raises
--            errcode = 'P0001' ('entitlement-version-conflict') AFTER the lock is held and BEFORE any write,
--            so concurrent writers serialize on the lock and stale writers never overwrite newer state.
--       5. Insert (version = 1) or update (version = v_row.version + 1, updated_by = p_actor_id, updated_at = clock_timestamp()).
--   * security invoker with fixed search_path = pg_catalog, public: the function never elevates privileges.
--     EXECUTE is granted only to service_role, and table access is checked against the calling service_role role.

create table public.account_entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'pro', 'team')),
  status text not null default 'active' check (status in ('active', 'suspended', 'revoked')),
  version bigint not null default 1 check (version >= 1),
  updated_by uuid,
  reason text check (reason is null or char_length(reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.account_entitlements enable row level security;

revoke all on table public.account_entitlements from public, anon, authenticated, service_role;
grant select, insert, update on table public.account_entitlements to service_role;

create or replace function public.admin_set_account_entitlement(
  p_user_id uuid,
  p_plan text,
  p_status text,
  p_expected_version bigint,
  p_actor_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_row public.account_entitlements%rowtype;
begin
  if p_user_id is null then
    raise exception 'invalid-user-id' using errcode = '22023';
  end if;
  if p_plan is null or p_plan not in ('free', 'pro', 'team') then
    raise exception 'invalid-plan' using errcode = '22023';
  end if;
  if p_status is null or p_status not in ('active', 'suspended', 'revoked') then
    raise exception 'invalid-status' using errcode = '22023';
  end if;
  if p_expected_version is null or p_expected_version < 0 then
    raise exception 'invalid-expected-version' using errcode = '22023';
  end if;
  if p_actor_id is null then
    raise exception 'missing-actor-id' using errcode = '22023';
  end if;
  if p_reason is not null and char_length(p_reason) > 500 then
    raise exception 'reason-too-long' using errcode = '22023';
  end if;

  -- Serialize concurrent writers for this account for the lifetime of the transaction.
  perform pg_advisory_xact_lock(hashtextextended('account-entitlement:' || p_user_id::text, 0));

  select * into v_row
    from public.account_entitlements
   where user_id = p_user_id
   for update;

  if not found then
    -- Non-existent row has effective version 0; any positive expectation is stale.
    if p_expected_version <> 0 then
      raise exception 'entitlement-version-conflict' using errcode = 'P0001';
    end if;
    insert into public.account_entitlements
      (user_id, plan, status, version, updated_by, reason)
    values
      (p_user_id, p_plan, p_status, 1, p_actor_id, p_reason)
    returning * into v_row;
  else
    if v_row.version <> p_expected_version then
      raise exception 'entitlement-version-conflict' using errcode = 'P0001';
    end if;
    update public.account_entitlements
       set plan = p_plan,
           status = p_status,
           version = v_row.version + 1,
           updated_by = p_actor_id,
           reason = p_reason,
           updated_at = clock_timestamp()
     where user_id = p_user_id
     returning * into v_row;
  end if;

  return to_jsonb(v_row);
end;
$$;

revoke all on function public.admin_set_account_entitlement(uuid, text, text, bigint, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_set_account_entitlement(uuid, text, text, bigint, uuid, text) to service_role;
