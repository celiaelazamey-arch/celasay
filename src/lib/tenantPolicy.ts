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

export function canProvision() {
  return process.env.CELASAY_PROVISIONING === 'true' && projectStatus() === 'approved';
}

export function blockProjectTraffic() {
  const status = projectStatus();
  return status === 'mismatch' || (status !== 'approved' && process.env.CELASAY_PROVISIONING === 'true');
}
