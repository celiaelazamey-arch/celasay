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
