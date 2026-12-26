import { describe, expect, it } from 'vitest';
import { isRecoveryCode, isTotpCode, requiresAal2, shouldEnforceAal2 } from '@/lib/mfaPolicy';

describe('optional per-user Supabase MFA policy', () => {
  it('requires step-up only when a verified factor makes AAL2 available', () => {
    expect(requiresAal2('aal1', true)).toBe(true);
    expect(requiresAal2('aal2', true)).toBe(false);
    expect(requiresAal2('aal1', false)).toBe(false);
    expect(requiresAal2(null, false)).toBe(false);
  });

  it('exempts only the two read-only health surfaces', () => {
    // أُزيل استثناء staging يوم 2026-12-25: لا يُعفى مسار كاتب ولا هوية مشرف.
    expect(shouldEnforceAal2('/api/health')).toBe(false);
    expect(shouldEnforceAal2('/api/health/subsystems')).toBe(false);
    expect(shouldEnforceAal2('/api/vercel')).toBe(true);
    expect(shouldEnforceAal2('/api/agent')).toBe(true);
  });

  it('cannot be disarmed by the ADMIN_USER_IDS environment variable', () => {
    // الدالة لم تعد تقرأ الهوية أصلًا؛ وهذا الاختبار يثبت الغياب لا النية:
    // ضبط المتغير لا يغيّر الحكم على أي مسار كاتب.
    process.env.ADMIN_USER_IDS = 'admin-1, admin-2';
    try {
      expect(shouldEnforceAal2('/api/vercel')).toBe(true);
      expect(shouldEnforceAal2('/api/admin/entitlements')).toBe(true);
      expect(shouldEnforceAal2('/api/agent')).toBe(true);
    } finally {
      delete process.env.ADMIN_USER_IDS;
    }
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
