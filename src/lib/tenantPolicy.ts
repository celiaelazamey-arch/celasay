import { DEFAULT_SUPABASE_URL } from '@/lib/supabaseConfig';

/** The fallback in getSupabaseProjectRef is for labels, NOT a trust decision. */
export function projectStatus(): 'unapproved' | 'mismatch' | 'approved' {
  const pin = process.env.CELASAY_APPROVED_PROJECT_REF?.trim();
  if (!pin) return 'unapproved';
  const expected = `https://${pin}.supabase.co`;
  const auth = (process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const service = (process.env.SUPABASE_URL || auth).replace(/\/+$/, '');
  return /^[a-z0-9]{20}$/.test(pin) && auth === expected && service === expected ? 'approved' : 'mismatch';
}

const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;

// No implicit global rollout: a missing, truncated or malformed list enables nobody.
function provisioningCohort(): string[] {
  const ids = (process.env.CELASAY_PROVISIONING_USER_IDS ?? '').split(',')
    .map(id => id.trim().toLowerCase());
  return ids.length <= 100 && ids.every(id => UUID.test(id)) ? ids : [];
}

/**
 * Which provisioning rollout was requested, if any.
 *
 * `true` is the tested pilot (an explicit UUID list). `open` grants the
 * personal workspace to every verified account — the owner's decision of
 * 2026-12-20, which replaced the 100-UUID cohort. `open` is deliberately NOT
 * `true`: `agentAllowance.configured()` treats `CELASAY_PROVISIONING === 'true'`
 * as "cost limits are active", so reusing `true` without `AGENT_*_UNITS` would
 * turn every agent call into `503 agent-allowance-unavailable`. With no caps
 * set, `open` leaves the allowance check off and only `AGENT_EXECUTION_PAUSED`
 * remains as the emergency stop.
 */
function provisioningMode(): 'true' | 'open' | null {
  const raw = (process.env.CELASAY_PROVISIONING ?? '').trim().toLowerCase();
  if (raw === 'true') return 'true';
  if (raw === 'open') return 'open';
  return null;
}

export function provisioningState(): 'off' | 'blocked' | 'pilot' | 'invalid-list' | 'open' {
  const mode = provisioningMode();
  if (!mode) return 'off';
  if (projectStatus() !== 'approved') return 'blocked';
  if (mode === 'open') return 'open';
  return provisioningCohort().length ? 'pilot' : 'invalid-list';
}

export function canProvision(verifiedUserId: string) {
  const state = provisioningState();
  if (state === 'open') return typeof verifiedUserId === 'string' && verifiedUserId.trim().length > 0;
  return state === 'pilot' && provisioningCohort().includes(verifiedUserId.toLowerCase());
}

/** True when the workspace is granted automatically for some verified accounts. */
export function provisioningEnabled() {
  const state = provisioningState();
  return state === 'pilot' || state === 'open';
}

function isProductionEnvironment() {
  return process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
}

function isLocalDevelopmentEnvironment() {
  return process.env.NODE_ENV === 'development' && process.env.VERCEL_ENV !== 'production';
}

export function blockProjectTraffic() {
  const status = projectStatus();
  if (status === 'approved') return false;
  // An explicit URL/project mismatch is never a local-development exception.
  if (status === 'mismatch') return true;

  // Production must not silently run against an unpinned project, even when
  // provisioning is disabled. Local development is the deliberate exception;
  // other non-production environments retain the existing rollout behavior.
  if (isProductionEnvironment() && !isLocalDevelopmentEnvironment()) return true;
  return provisioningMode() !== null;
}
