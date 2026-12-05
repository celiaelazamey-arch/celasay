import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  openSealedOAuthState,
  safeEquals,
  sealOAuthState,
  type SealedOAuthState,
} from '../src/lib/connectorAuth';

const KEY = 'c'.repeat(64);

describe('connectorAuth — unified OAuth state (shared layer)', () => {
  beforeEach(() => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', KEY);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const base = (): SealedOAuthState => ({
    state: 'st-1',
    userId: 'u-1',
    exp: Date.now() + 60_000,
    codeVerifier: 'cv-1',
  });

  it('round-trips a sealed state (v1:iv:tag:ct) without leaking it', () => {
    const sealed = sealOAuthState(base());
    expect(sealed.startsWith('v1:')).toBe(true);
    expect(sealed).not.toContain('st-1');
    expect(sealed).not.toContain('cv-1');
    const opened = openSealedOAuthState(sealed, {
      state: 'st-1',
      userId: 'u-1',
      requireCodeVerifier: true,
    });
    expect(opened?.codeVerifier).toBe('cv-1');
    expect(opened?.userId).toBe('u-1');
  });

  it('rejects an expired state (injectable clock)', () => {
    const sealed = sealOAuthState({ ...base(), exp: 1000 });
    expect(openSealedOAuthState(sealed, { state: 'st-1', userId: 'u-1' }, 2000)).toBeNull();
  });

  it('rejects a mismatched state or userId', () => {
    const sealed = sealOAuthState(base());
    expect(openSealedOAuthState(sealed, { state: 'WRONG', userId: 'u-1' })).toBeNull();
    expect(openSealedOAuthState(sealed, { state: 'st-1', userId: 'u-2' })).toBeNull();
  });

  it('rejects tampered or garbage ciphertext', () => {
    expect(openSealedOAuthState('v1:AAAA:BBBB:CCCC', { state: 'st-1', userId: 'u-1' })).toBeNull();
    expect(openSealedOAuthState('not-encrypted', { state: 'st-1', userId: 'u-1' })).toBeNull();
  });

  it('enforces the codeVerifier requirement when the provider uses PKCE', () => {
    const sealed = sealOAuthState({ state: 'st-1', userId: 'u-1', exp: Date.now() + 60_000 });
    expect(
      openSealedOAuthState(sealed, { state: 'st-1', userId: 'u-1', requireCodeVerifier: true })
    ).toBeNull();
    expect(openSealedOAuthState(sealed, { state: 'st-1', userId: 'u-1' })).not.toBeNull();
  });

  it('safeEquals is length-safe and exact', () => {
    expect(safeEquals('abc', 'abc')).toBe(true);
    expect(safeEquals('abc', 'abd')).toBe(false);
    expect(safeEquals('abc', 'abcd')).toBe(false);
    expect(safeEquals('', '')).toBe(true);
  });
});
