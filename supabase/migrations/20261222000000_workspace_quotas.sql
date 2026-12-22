-- Phase 2 slice 2A: cumulative workspace (account) quota counters — local repo migration until merged.
--
-- Ownership & scope:
--   * Owns ONLY public.workspace_quotas and public.consume_workspace_quota(uuid, bigint).
--   * Redefines no shared function and touches no pre-existing table or policy.
--   * Independent of public.account_entitlements: works for any auth.users row and does not require
--     an entitlement row or a plan lookup inside this slice.
--   * Cumulative ceiling only: no monthly window, no automatic reset, and no period column in 2A.
--   * Refund / release is intentionally deferred to slice 2B with an idempotency key. In 2A no live
--     application route or agent loop calls this RPC — it is callable only by service_role (never by
--     browser roles or end-user JWTs), so no user can lose quota before refund/release exists.
--   * Presence in supabase/migrations is NOT proof of application to a live project before merge.
--     On merging to main, the GitHub↔Supabase `Deploy to production` integration applies new files
--     here to production project fjvwinhmqrgpegcpkwwb (see tests/test_migrations_pin.py).
--
-- RLS & privilege model (deny-by-default, matching 20261221000000_account_entitlements.sql):
--   * RLS is enabled on public.workspace_quotas with ZERO policies.
--   * Explicit REVOKEs from public, anon, authenticated (and service_role reset first) are required
--     because Supabase and test harnesses configure hostile default privileges granting tables and
--     EXECUTE on functions to anon and authenticated automatically.
--   * Only service_role receives SELECT, INSERT, UPDATE on the table (never DELETE: rows disappear
--     automatically via ON DELETE CASCADE when the auth.users row is deleted).
--   * Only service_role receives EXECUTE on consume_workspace_quota(uuid, bigint).
--
-- Atomicity & locking contract:
--   * Validation runs BEFORE touching shared state (SQLSTATE 22023 on invalid arguments).
--   * Then a deterministic per-account 64-bit transaction advisory lock is acquired:
--       pg_advisory_xact_lock(hashtextextended('workspace-quota:' || p_user_id::text, 0))
--     followed by SELECT ... FOR UPDATE on the quota row, all inside one caller transaction.
--     Postgres releases both locks automatically on COMMIT or ROLLBACK (including raised errors).
--   * Checks run before the single UPDATE statement:
--       - missing workspace_quotas row for an existing auth user -> 'P0011' ('quota-not-configured')
--       - amount above remaining headroom (computed as quota_limit - consumed_units so large bigint
--         values cannot overflow into 22003) -> 'P0010' ('quota-exceeded')
--     Neither error performs any partial counter write.
--   * `security invoker` with fixed search_path = pg_catalog, public: the function never elevates
--     privileges. Table access inside the invoker RPC is checked for calling role service_role.

create table public.workspace_quotas (
  user_id uuid primary key references auth.users(id) on delete cascade,
  quota_limit bigint not null check (quota_limit >= 0),
  consumed_units bigint not null default 0 check (consumed_units >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workspace_quotas_within_limit check (consumed_units <= quota_limit)
);

alter table public.workspace_quotas enable row level security;

revoke all on table public.workspace_quotas from public, anon, authenticated, service_role;
grant select, insert, update on table public.workspace_quotas to service_role;

create or replace function public.consume_workspace_quota(
  p_user_id uuid,
  p_amount bigint
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_row public.workspace_quotas%rowtype;
begin
  if p_user_id is null then
    raise exception 'invalid-user-id' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid-quota-amount' using errcode = '22023';
  end if;

  -- Serialize writers/consumers of this account for the lifetime of the transaction.
  perform pg_advisory_xact_lock(hashtextextended('workspace-quota:' || p_user_id::text, 0));

  select * into v_row
    from public.workspace_quotas
   where user_id = p_user_id
   for update;

  if not found then
    raise exception 'quota-not-configured' using errcode = 'P0011';
  end if;

  if p_amount > (v_row.quota_limit - v_row.consumed_units) then
    raise exception 'quota-exceeded' using errcode = 'P0010';
  end if;

  update public.workspace_quotas
     set consumed_units = v_row.consumed_units + p_amount,
         updated_at = clock_timestamp()
   where user_id = p_user_id
  returning * into v_row;

  return to_jsonb(v_row);
end;
$$;

revoke all on function public.consume_workspace_quota(uuid, bigint) from public, anon, authenticated;
grant execute on function public.consume_workspace_quota(uuid, bigint) to service_role;
