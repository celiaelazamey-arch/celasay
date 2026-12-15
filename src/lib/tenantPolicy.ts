import { safeProjectRef } from '@/lib/supabaseConfig';

/**
 * Trust decision on project identity — compares project REFS extracted from
 * the environment and never builds hostnames. A missing or malformed
 * NEXT_PUBLIC_SUPABASE_URL yields `mismatch` (fail closed): there is no
 * built-in default project to fall back to (docs/ENV-MATRIX.md §12-ب).
 */
export function projectStatus(): 'unapproved' | 'mismatch' | 'approved' {
  const pin = process.env.CELASAY_APPROVED_PROJECT_REF?.trim();
  if (!pin) return 'unapproved';
  const authRef = safeProjectRef(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const serviceRef = safeProjectRef(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL);
  return /^[a-z0-9]{20}$/.test(pin) && authRef === pin && serviceRef === pin ? 'approved' : 'mismatch';
}

const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;

// No implicit global rollout: a missing, truncated or malformed list enables nobody.
function provisioningCohort(): string[] {
  const ids = (process.env.CELASAY_PROVISIONING_USER_IDS ?? '').split(',')
    .map(id => id.trim().toLowerCase());
  return ids.length <= 100 && ids.every(id => UUID.test(id)) ? ids : [];
}

export function provisioningState() {
  if (process.env.CELASAY_PROVISIONING !== 'true') return 'off';
  if (projectStatus() !== 'approved') return 'blocked';
  return provisioningCohort().length ? 'pilot' : 'invalid-list';
}

export function canProvision(verifiedUserId: string) {
  return provisioningState() === 'pilot' && provisioningCohort().includes(verifiedUserId.toLowerCase());
}

export function blockProjectTraffic() {
  const status = projectStatus();
  return status === 'mismatch' || (status !== 'approved' && process.env.CELASAY_PROVISIONING === 'true');
}
