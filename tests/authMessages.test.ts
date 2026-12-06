import { describe, expect, it } from 'vitest';
import {
  authErrorMessage,
  classifyAuthError,
  isTrustedAuthErrorCode,
  parseUrlAuthError,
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

describe('parseUrlAuthError (security boundary)', () => {
  it('collapses a forged sentence from ?auth_error= to a fixed code', () => {
    const forged = 'اتصل بالدعم على 01000000000 لتأكيد حسابك';
    expect(parseUrlAuthError(forged)).toBe('unknown');
    // ...and the rendered copy must not contain any of it.
    const shown = authErrorMessage(parseUrlAuthError(forged), 'ar');
    expect(shown).not.toContain('اتصل بالدعم');
    expect(shown).not.toContain('01000000000');
  });

  it('passes through codes this app generates', () => {
    expect(parseUrlAuthError('access-denied')).toBe('access-denied');
    expect(parseUrlAuthError('signup-disabled')).toBe('signup-disabled');
    expect(parseUrlAuthError('  UNAVAILABLE  ')).toBe('unavailable');
  });

  it('maps provider-style aliases that a redirect may carry', () => {
    expect(parseUrlAuthError('access_denied')).toBe('access-denied');
    expect(parseUrlAuthError('Invalid login credentials')).toBe('invalid-credentials');
  });

  it('treats empty or missing input as unknown, never as trusted', () => {
    expect(parseUrlAuthError(null)).toBe('unknown');
    expect(parseUrlAuthError('')).toBe('unknown');
    expect(isTrustedAuthErrorCode(null)).toBe(false);
    expect(isTrustedAuthErrorCode('anything else')).toBe(false);
    expect(isTrustedAuthErrorCode('network')).toBe(true);
  });

  it('never returns a code outside the allowlist', () => {
    const allowed = new Set([
      'unavailable',
      'access-denied',
      'invalid-credentials',
      'email-not-confirmed',
      'signup-disabled',
      'provider-disabled',
      'rate-limited',
      'network',
      'unknown',
    ]);
    for (const raw of ['<script>', '../../etc', '%00', 'a'.repeat(500), 'x y z']) {
      expect(allowed.has(parseUrlAuthError(raw))).toBe(true);
    }
  });
});

describe('connectorMessages (same URL boundary)', () => {
  it('renders a known callback code in the interface language', async () => {
    const { connectorErrorMessage } = await import('@/lib/connectorMessages');
    expect(connectorErrorMessage('invalid_oauth_state', 'ar')).toContain('انتهت صلاحية');
    expect(connectorErrorMessage('notion_connect_failed', 'en')).toContain('Notion');
  });

  it('collapses a forged ?connector_error= to fixed copy', async () => {
    const { connectorErrorMessage, parseConnectorError } = await import('@/lib/connectorMessages');
    const forged = 'اتصل بالدعم على 01000000000 لتأكيد ربط حسابك';
    expect(parseConnectorError(forged)).toBe('unknown');
    const shown = connectorErrorMessage(forged, 'ar');
    expect(shown).not.toContain('اتصل بالدعم');
    expect(shown).not.toContain('01000000000');
  });

  it('never returns a value outside the known set', async () => {
    const { parseConnectorError } = await import('@/lib/connectorMessages');
    for (const raw of ['<b>x</b>', 'dropbox_not_configured_EXTRA', '', 'a'.repeat(300)]) {
      expect(['unknown']).toContain(parseConnectorError(raw));
    }
  });
});
