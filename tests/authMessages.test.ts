import { describe, expect, it } from 'vitest';
import {
  authErrorMessage,
  classifyAuthError,
  truncateAuthMessage,
} from '@/lib/authMessages';

describe('classifyAuthError', () => {
  it('recognises the failure causes the sign-in gate can actually hit', () => {
    expect(classifyAuthError('auth-unavailable')).toBe('unavailable');
    expect(classifyAuthError('Email logins are disabled')).toBe('unknown');
    expect(classifyAuthError('Signups not allowed for this instance')).toBe('signup-disabled');
    expect(classifyAuthError('Invalid login credentials')).toBe('invalid-credentials');
    expect(classifyAuthError('Email not confirmed')).toBe('email-not-confirmed');
    expect(classifyAuthError('Unsupported provider: provider is not enabled')).toBe(
      'provider-disabled'
    );
    expect(classifyAuthError('Too many requests')).toBe('rate-limited');
    expect(classifyAuthError('Failed to fetch')).toBe('network');
  });

  it('is case-insensitive and tolerates null/empty input', () => {
    expect(classifyAuthError('INVALID LOGIN CREDENTIALS')).toBe('invalid-credentials');
    expect(classifyAuthError(null)).toBe('unknown');
    expect(classifyAuthError('')).toBe('unknown');
    expect(classifyAuthError(undefined)).toBe('unknown');
  });
});

describe('authErrorMessage', () => {
  it('never returns empty text in either interface language', () => {
    for (const lang of ['ar', 'en'] as const) {
      for (const key of [
        'unavailable',
        'invalid-credentials',
        'email-not-confirmed',
        'signup-disabled',
        'provider-disabled',
        'rate-limited',
        'network',
        'unknown',
      ] as const) {
        expect(authErrorMessage(key, lang).length).toBeGreaterThan(3);
      }
    }
  });

  it('does not leak a raw English provider string into the Arabic interface', () => {
    const raw = 'Signups not allowed for this instance';
    const shown = authErrorMessage(classifyAuthError(raw), 'ar', raw);
    expect(shown).not.toContain(raw);
    expect(shown).toContain('إنشاء الحسابات مغلق');
  });

  it('keeps the unknown cause visible instead of replacing it with a shrug', () => {
    const raw = 'SomethingSupabaseSaidOnce';
    const shown = authErrorMessage(classifyAuthError(raw), 'ar', raw);
    expect(shown).toContain('SomethingSupabaseSaidOnce');
  });

  it('truncates unbounded provider text', () => {
    const long = 'x'.repeat(500);
    expect(truncateAuthMessage(long, 300)).toHaveLength(301);
    expect(truncateAuthMessage('short', 300)).toBe('short');
  });
});
