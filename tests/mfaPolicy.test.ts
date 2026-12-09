import { describe, expect, it } from 'vitest';
import { isRecoveryCode, isTotpCode, requiresAal2, shouldEnforceAal2 } from '@/lib/mfaPolicy';

describe('optional per-user Supabase MFA policy', () => {
  it('requires step-up only when a verified factor makes AAL2 available', () => {
    expect(requiresAal2('aal1', true)).toBe(true);
    expect(requiresAal2('aal2', true)).toBe(false);
    expect(requiresAal2('aal1', false)).toBe(false);
    expect(requiresAal2(null, false)).toBe(false);
  });

  it('does not extend the policy to configured admins or admin management routes', () => {
    process.env.ADMIN_USER_IDS = 'admin-1, admin-2';
    expect(shouldEnforceAal2('admin-1', '/api/agent')).toBe(false);
    expect(shouldEnforceAal2('user-1', '/api/vercel')).toBe(false);
    expect(shouldEnforceAal2('user-1', '/api/health')).toBe(false);
    expect(shouldEnforceAal2('user-1', '/api/agent')).toBe(true);
    delete process.env.ADMIN_USER_IDS;
  });

  it('accepts only six-digit TOTP codes', () => {
    expect(isTotpCode('042781')).toBe(true);
    expect(isTotpCode('42781')).toBe(false);
    expect(isTotpCode('42 7811')).toBe(false);
    expect(isTotpCode(427811)).toBe(false);
  });

  it('bounds recovery-code input without interpreting its value', () => {
    expect(isRecoveryCode('abcd efgh ijkl')).toBe(true);
    expect(isRecoveryCode('short')).toBe(false);
    expect(isRecoveryCode('x'.repeat(65))).toBe(false);
    expect(isRecoveryCode(null)).toBe(false);
  });
});
