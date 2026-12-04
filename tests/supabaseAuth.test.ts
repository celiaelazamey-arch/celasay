import { describe, it, expect } from 'vitest';
import {
  canAccessSession,
  canClaimAnonymousSession,
  verifySupabaseAccessToken,
} from '../src/lib/supabaseAuth';

describe('supabaseAuth ownership & token verification', () => {
  it('rejects missing or malformed Bearer tokens without calling network', async () => {
    expect(await verifySupabaseAccessToken(null, 'https://example.supabase.co', 'key')).toBeNull();
    expect(await verifySupabaseAccessToken('Basic abc', 'https://example.supabase.co', 'key')).toBeNull();
    expect(await verifySupabaseAccessToken('Bearer short', 'https://example.supabase.co', 'key')).toBeNull();
  });

  it('enforces strict user_id ownership for authenticated users', () => {
    const userA = { id: 'user-a' };
    const userB = { id: 'user-b' };
    const sessionOwnedByA = { id: 's1', user_id: 'user-a', owner_token: 'tok-12345678' };

    expect(canAccessSession(sessionOwnedByA, userA, null)).toBe(true);
    expect(canAccessSession(sessionOwnedByA, userB, 'tok-12345678')).toBe(false);
  });

  it('prevents anonymous ownerToken from accessing a session that has user_id', () => {
    const sessionOwnedByA = { id: 's1', user_id: 'user-a', owner_token: 'tok-12345678' };
    expect(canAccessSession(sessionOwnedByA, null, 'tok-12345678')).toBe(false);
  });

  it('allows anonymous ownerToken to access only its own unowned session', () => {
    const anonSession = { id: 's2', user_id: null, owner_token: 'tok-12345678' };
    expect(canAccessSession(anonSession, null, 'tok-12345678')).toBe(true);
    expect(canAccessSession(anonSession, null, 'tok-wrong999')).toBe(false);
  });

  it('requires matching ownerToken and null user_id to claim an anonymous session', () => {
    const userA = { id: 'user-a' };
    const anonSession = { id: 's2', user_id: null, owner_token: 'tok-12345678' };
    const claimedSession = { id: 's3', user_id: 'user-b', owner_token: 'tok-12345678' };

    expect(canClaimAnonymousSession(anonSession, userA, 'tok-12345678')).toBe(true);
    expect(canClaimAnonymousSession(anonSession, userA, 'tok-wrong999')).toBe(false);
    expect(canClaimAnonymousSession(claimedSession, userA, 'tok-12345678')).toBe(false);
    expect(canClaimAnonymousSession(anonSession, null, 'tok-12345678')).toBe(false);
  });
});
