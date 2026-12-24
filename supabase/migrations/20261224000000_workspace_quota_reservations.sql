-- G4: idempotent quota reservation / release (refund) contract for workspace quotas.
--
-- Why this migration exists:
--   * `20261222000000_workspace_quotas.sql` (slice 2A) shipped a cumulative-only counter and
--     deliberately deferred refund/release: "live callers must wait until an idempotent
--     refund / release contract exists so failed operations cannot permanently consume user
--     quota." This migration is that contract. It does NOT redefine or alter
--     `consume_workspace_quota(uuid, bigint)`; non-reservation deductions keep working.
--
-- Reservation ledger:
--   * `public.workspace_quota_reservations` records one row per reservation attempt, keyed by
--     the caller-supplied `request_id` (PRIMARY KEY). State machine is one-way:
--       consumed --release_workspace_quota--> released   (terminal)
--     A released request_id can never be reserved again (SQLSTATE P0014): reusing it would
--     let a second release refund the same units twice.
--
-- Idempotency contract (the point of G4):
--   * `reserve_workspace_quota(p_user_id, p_request_id, p_amount)` called twice with the SAME
--     request_id/user/amount deducts once and returns the current quota row with
--     `reservation_replayed = true`. Same request_id with a DIFFERENT user or amount raises
--     P0013 (key misuse) instead of silently returning somebody else's reservation.
--   * `release_workspace_quota(p_user_id, p_request_id)` refunds the recorded amount exactly
--     once. A second (or parallel) release for the same request_id is a safe no-op returning
--     the current quota row with `quota_released = false`. An unknown request_id raises
--     P0012 and NEVER credits units that were never reserved; a mismatched user raises P0013.
--   * Both functions take the SAME per-account advisory lock as consume
--     (`pg_advisory_xact_lock(hashtextextended('workspace-quota:' || user_id::text, 0))`)
--     and lock rows in the same order (quota row, then reservation row), so concurrent
--     reserve/release/consume for one account serialize and cannot deadlock or double-refund.
--
-- Error contract (matched by the TypeScript client on SQLSTATE, never on HTTP status):
--   * 22023 invalid arguments (null user/request id, null or non-positive amount)
--   * P0010 quota-exceeded (fresh reservation above remaining headroom; nothing is written)
--   * P0011 quota-not-configured (no workspace_quotas row for the account)
--   * P0012 reservation-not-found (release of a request_id that was never reserved)
--   * P0013 reservation-mismatch (request_id reused with a different user or amount)
--   * P0014 reservation-released (reserve attempted with an already-released request_id)
--
-- Privilege model (mirrors slice 2A):
--   * RLS enabled on the ledger with ZERO policies; explicit REVOKEs defeat hostile default
--     privileges; only service_role receives SELECT/INSERT/UPDATE on the table (never DELETE).
--   * Both RPCs are `security invoker` with pinned search_path and EXECUTE for service_role only.
--
-- Honesty boundary:
--   * Presence here is NOT proof of application to a live project; on merge to main the
--     GitHub↔Supabase integration applies new files to production (see tests/test_migrations_pin.py).
--   * This contract is intentionally NOT wired into any live route in this slice: wiring needs a
--     quota-provisioning policy (who gets a row, with what limit), which is an owner decision.

create table public.workspace_quota_reservations (
  request_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  amount bigint not null check (amount > 0),
  state text not null default 'consumed' check (state in ('consumed', 'released')),
  created_at timestamptz not null default now(),
  released_at timestamptz,
  constraint workspace_quota_reservations_release_consistency
    check ((state = 'released') = (released_at is not null))
);

alter table public.workspace_quota_reservations enable row level security;

revoke all on table public.workspace_quota_reservations from public, anon, authenticated, service_role;
grant select, insert, update on table public.workspace_quota_reservations to service_role;

create or replace function public.reserve_workspace_quota(
  p_user_id uuid,
  p_request_id uuid,
  p_amount bigint
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_row public.workspace_quotas%rowtype;
  v_res public.workspace_quota_reservations%rowtype;
begin
  if p_user_id is null or p_request_id is null then
    raise exception 'invalid-quota-reservation' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid-quota-amount' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('workspace-quota:' || p_user_id::text, 0));

  select * into v_row
    from public.workspace_quotas
   where user_id = p_user_id
   for update;

  if not found then
    raise exception 'quota-not-configured' using errcode = 'P0011';
  end if;

  insert into public.workspace_quota_reservations (request_id, user_id, amount, state)
  values (p_request_id, p_user_id, p_amount, 'consumed')
  on conflict (request_id) do nothing
  returning * into v_res;

  if not found then
    -- Replay of an already-recorded request_id: never deduct twice.
    select * into v_res
      from public.workspace_quota_reservations
     where request_id = p_request_id
     for update;

    if v_res.user_id <> p_user_id or v_res.amount <> p_amount then
      raise exception 'quota-reservation-mismatch' using errcode = 'P0013';
    end if;
    if v_res.state = 'released' then
      raise exception 'quota-reservation-released' using errcode = 'P0014';
    end if;

    return to_jsonb(v_row) || jsonb_build_object('reservation_replayed', true);
  end if;

  if p_amount > (v_row.quota_limit - v_row.consumed_units) then
    raise exception 'quota-exceeded' using errcode = 'P0010';
  end if;

  update public.workspace_quotas
     set consumed_units = v_row.consumed_units + p_amount,
         updated_at = clock_timestamp()
   where user_id = p_user_id
  returning * into v_row;

  return to_jsonb(v_row) || jsonb_build_object('reservation_replayed', false);
end;
$$;

revoke all on function public.reserve_workspace_quota(uuid, uuid, bigint) from public, anon, authenticated;
grant execute on function public.reserve_workspace_quota(uuid, uuid, bigint) to service_role;

create or replace function public.release_workspace_quota(
  p_user_id uuid,
  p_request_id uuid
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_row public.workspace_quotas%rowtype;
  v_res public.workspace_quota_reservations%rowtype;
begin
  if p_user_id is null or p_request_id is null then
    raise exception 'invalid-quota-reservation' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('workspace-quota:' || p_user_id::text, 0));

  select * into v_row
    from public.workspace_quotas
   where user_id = p_user_id
   for update;

  if not found then
    raise exception 'quota-not-configured' using errcode = 'P0011';
  end if;

  select * into v_res
    from public.workspace_quota_reservations
   where request_id = p_request_id
   for update;

  if not found then
    -- Never credit units that were never reserved under this request_id.
    raise exception 'quota-reservation-not-found' using errcode = 'P0012';
  end if;

  if v_res.user_id <> p_user_id then
    raise exception 'quota-reservation-mismatch' using errcode = 'P0013';
  end if;

  if v_res.state = 'released' then
    -- Safe no-op: this reservation was already refunded exactly once.
    return to_jsonb(v_row) || jsonb_build_object('quota_released', false);
  end if;

  update public.workspace_quotas
     set consumed_units = v_row.consumed_units - v_res.amount,
         updated_at = clock_timestamp()
   where user_id = p_user_id
  returning * into v_row;

  update public.workspace_quota_reservations
     set state = 'released',
         released_at = clock_timestamp()
   where request_id = p_request_id;

  return to_jsonb(v_row) || jsonb_build_object('quota_released', true);
end;
$$;

revoke all on function public.release_workspace_quota(uuid, uuid) from public, anon, authenticated;
grant execute on function public.release_workspace_quota(uuid, uuid) to service_role;
