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

  it('maps every allowlisted ?connector_connected= callback code in both languages', async () => {
    const { connectorConnectedMessage, parseConnectorConnected } = await import(
      '@/lib/connectorMessages'
    );
    const expected: Array<[string, string]> = [
      ['dropbox', 'Dropbox'],
      ['github', 'GitHub'],
      ['google_drive', 'Google'],
      ['linear', 'Linear'],
      ['notion', 'Notion'],
    ];
    for (const [code, label] of expected) {
      expect(parseConnectorConnected(`  ${code}  `)).toBe(code);
      const ar = connectorConnectedMessage(code, 'ar');
      const en = connectorConnectedMessage(code, 'en');
      expect(ar).toContain(label);
      expect(ar).toContain('الحالة الحية');
      expect(en).toContain(label);
      expect(en?.toLowerCase()).toContain('live status');
    }
  });

  it('rejects unknown or forged ?connector_connected= values without echoing them', async () => {
    const { connectorConnectedMessage, parseConnectorConnected } = await import(
      '@/lib/connectorMessages'
    );
    for (const raw of [
      null,
      undefined,
      '',
      '   ',
      'github_EXTRA',
      '<script>alert(1)</script>',
      'اتصل بالدعم على 01000000000',
    ]) {
      expect(parseConnectorConnected(raw)).toBeNull();
      expect(connectorConnectedMessage(raw, 'ar')).toBeNull();
      expect(connectorConnectedMessage(raw, 'en')).toBeNull();
    }
  });
});

describe('resolveVisibleError (dialog precedence, testable without a DOM)', () => {
  const base = { notConfigured: false, error: null, externalError: null, lang: 'ar' as const };

  it('a 503 outranks a form error from an earlier attempt', async () => {
    const { resolveVisibleError } = await import('@/lib/authMessages');
    const shown = resolveVisibleError({
      ...base,
      unavailable: true,
      error: 'Invalid login credentials',
    });
    expect(shown).toContain('غير متاح مؤقتًا');
    expect(shown).not.toContain('Invalid login');
  });

  it('distinguishes a permanent setup gap from a temporary outage', async () => {
    const { resolveVisibleError } = await import('@/lib/authMessages');
    const configured = resolveVisibleError({ ...base, unavailable: true, notConfigured: true });
    expect(configured).toContain('غير مهيّأ');
    expect(configured).not.toContain('مؤقتًا');
  });

  it('echoes a local provider error, but never a URL one', async () => {
    const { resolveVisibleError } = await import('@/lib/authMessages');
    const local = resolveVisibleError({ ...base, unavailable: false, error: 'SomeNewProviderText' });
    expect(local).toContain('SomeNewProviderText');

    const fromUrl = resolveVisibleError({
      ...base,
      unavailable: false,
      externalError: 'نص من مهاجم',
    });
    expect(fromUrl).not.toContain('نص من مهاجم');
  });

  it('returns null when nothing is wrong', async () => {
    const { resolveVisibleError } = await import('@/lib/authMessages');
    expect(resolveVisibleError({ ...base, unavailable: false })).toBeNull();
  });
});

describe('shouldShowSignupTab', () => {
  it('replaces the tab with a notice when signups are closed', async () => {
    const { shouldShowSignupTab } = await import('@/lib/authMessages');
    expect(shouldShowSignupTab({ signupDisabled: true, mode: 'signin' })).toBe(false);
  });

  it('keeps the tab when the state is open or unknown', async () => {
    const { shouldShowSignupTab } = await import('@/lib/authMessages');
    expect(shouldShowSignupTab({ signupDisabled: false, mode: 'signin' })).toBe(true);
  });

  it('never traps a user already inside the sign-up form', async () => {
    const { shouldShowSignupTab } = await import('@/lib/authMessages');
    expect(shouldShowSignupTab({ signupDisabled: true, mode: 'signup' })).toBe(true);
  });
});
