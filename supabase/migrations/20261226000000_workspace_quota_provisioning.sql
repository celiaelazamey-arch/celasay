-- G5: quota provisioning — a single owner-set default ceiling, provisioned on first use.
--
-- Why this migration exists:
--   * `20261222000000_workspace_quotas.sql` (2A) and `20261224000000_workspace_quota_reservations.sql`
--     (G4) shipped counters and a reserve/release contract, but NOTHING creates a
--     `public.workspace_quotas` row for a new account. `reserve_workspace_quota` therefore answers
--     `P0011` (`quota-not-configured`) for every account without a hand-seeded row, which the agent
--     route maps to a fail-closed 503. Enabling `AGENT_QUOTA_ENFORCEMENT=1` before this migration
--     would not protect the provider keys — it would take the agent down for everyone.
--   * This migration makes provisioning automatic WITHOUT touching `auth.users`: no trigger, no
--     change to signup, no dependency on auth-schema ownership at deploy time. A trigger on
--     `auth.users` was considered and rejected: it must be created by the migration runner as a
--     role that may not own that table, and a failed CREATE TRIGGER fails the whole deploy.
--
-- Ownership & scope:
--   * Owns ONLY `public.quota_policy` and `public.ensure_workspace_quota(uuid)`.
--   * Redefines no shared function and touches no pre-existing table, policy, or row. It writes to
--     `public.workspace_quotas` (owned by 2A) exclusively through a plain INSERT ... ON CONFLICT DO
--     NOTHING, so an existing row — and its `consumed_units` — is never modified.
--   * Inert on arrival: with no `quota_policy` row the function raises `P0011` exactly as before.
--     The owner turns provisioning on by inserting ONE row (see the footer), no redeploy needed.
--
-- The ceiling is data, not code:
--   * `quota_policy` is a single-row table (`id` is a boolean PK pinned to true). The owner's chosen
--     default lives there, so changing it needs no migration and no deployment.
--   * No default ceiling is baked into this file on purpose: the number is a product decision, and
--     a silent default would either take the agent down (0) or pretend to protect keys (huge).
--
-- RLS & privilege model (identical to 2A/G4: deny by default):
--   * RLS enabled on `quota_policy` with ZERO policies.
--   * Explicit REVOKEs from public, anon, authenticated, service_role first, because Supabase and the
--     test harness grant hostile default privileges to browser roles automatically.
--   * service_role: SELECT, INSERT, UPDATE on `quota_policy` (never DELETE — the single row is
--     configuration, not data to be dropped) and EXECUTE on `ensure_workspace_quota(uuid)`.
--   * `security invoker` with pinned search_path: the function never elevates. It is callable only by
--     service_role, so a browser JWT can never mint quota rows for itself.
--
-- Concurrency & failure honesty:
--   * Two concurrent first calls for the same account both INSERT; the PK + ON CONFLICT DO NOTHING
--     makes exactly one row and neither call fails.
--   * Returns the effective `quota_limit` actually stored (not the policy value) so the caller can
--     report the ceiling it will be held to.
--   * Missing policy row -> `P0011`; invalid/absent user id -> `22023`; foreign key violation for an
--     id that is not an auth user -> `23503`. No partial write on any of them.

create table public.quota_policy (
  id boolean primary key default true,
  default_limit bigint not null check (default_limit >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint quota_policy_single_row check (id)
);

alter table public.quota_policy enable row level security;

revoke all on table public.quota_policy from public, anon, authenticated, service_role;
grant select, insert, update on table public.quota_policy to service_role;

create or replace function public.ensure_workspace_quota(p_user_id uuid)
returns bigint
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_limit bigint;
  v_stored bigint;
begin
  if p_user_id is null then
    raise exception 'invalid-quota-user' using errcode = '22023';
  end if;

  select default_limit into v_limit from public.quota_policy where id;
  if v_limit is null then
    -- No owner-set ceiling yet: behave exactly like 2A/G4 (fail closed, never invent a number).
    raise exception 'quota-not-configured' using errcode = 'P0011';
  end if;

  insert into public.workspace_quotas (user_id, quota_limit, consumed_units)
  values (p_user_id, v_limit, 0)
  on conflict (user_id) do nothing;

  select quota_limit into v_stored from public.workspace_quotas where user_id = p_user_id;
  return v_stored;
end;
$$;

revoke all on function public.ensure_workspace_quota(uuid) from public, anon, authenticated;
grant execute on function public.ensure_workspace_quota(uuid) to service_role;

-- Turn provisioning on (owner, once, chosen number — NOT run by this migration):
--
--   insert into public.quota_policy (id, default_limit) values (true, 50)
--   on conflict (id) do update set default_limit = excluded.default_limit, updated_at = now();
--
-- Turn it off again (new accounts go back to fail-closed P0011):
--
--   delete from public.quota_policy;
--
-- Existing accounts created before provisioning are NOT retrofitted by this migration. Backfill
-- (owner-run, optional, after choosing the number) is:
--
--   select public.ensure_workspace_quota(id) from auth.users;
