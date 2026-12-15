import { expect, it } from 'vitest';
import { inspectIdentity, originDigest, expectedProject } from '../tools/productionIdentity.mjs';

// Test double: the suite must not depend on the production project ref.
const TEST_URL = `https://${'z'.repeat(20)}.supabase.co`;

const query = new URLSearchParams({
  provider: 'google', redirect_to: 'https://celasay.vercel.app/api/auth/callback',
  code_challenge_method: 's256', code_challenge: 'x'.repeat(43),
});
const baseline = {
  guest: true, status: 307, settingsUrl: `${TEST_URL}/auth/v1/settings`,
  settings: { external: { google: true }, disable_signup: true },
  redirect: `${TEST_URL}/auth/v1/authorize?${query}`,
};

it('distinguishes closed signups from a mismatched auth project', () => {
  expect(inspectIdentity(baseline, TEST_URL)).toEqual({
    guestSession: true, browserProject: true, serverProject: true, callback: true,
    googlePkce: true, settingsKnown: true, googleEnabled: true, signupOpen: false,
  });
});

it('fails closed for missing provider settings and invalid redirect responses', () => {
  expect(inspectIdentity({ ...baseline, settings: null, settingsUrl: '', status: 503 })).toMatchObject({
    settingsKnown: false, googleEnabled: null, signupOpen: null, browserProject: false, serverProject: false, callback: false,
  });
});

it('checks exact hosts, unambiguous callbacks and a PKCE challenge', () => {
  const redirect = baseline.redirect.replace(TEST_URL, 'https://other.invalid')
    .replace('s256', 'plain') + '&redirect_to=other';
  expect(inspectIdentity({ ...baseline, redirect })).toMatchObject({
    serverProject: false, callback: false, googlePkce: false,
  });
});

it('compares origins without retaining paths, query strings or credentials', () => {
  expect(originDigest(baseline.redirect)).toMatch(/^[a-f0-9]{16}$/);
  expect(originDigest(baseline.redirect)).toBe(originDigest(baseline.settingsUrl));
  expect(originDigest('https://other.invalid')).not.toBe(originDigest(baseline.redirect));
  expect(originDigest('https://name@example.invalid')).toBeNull();
  expect(originDigest(undefined)).toBeNull();
});

it('only compares against a reviewed project, not one discovered through a redirect', () => {
  expect(expectedProject('')).toBe('');
  expect(() => expectedProject('bad/url')).toThrow();
  const other = expectedProject('a'.repeat(20));
  expect(inspectIdentity(baseline, other)).toMatchObject({ browserProject: false, serverProject: false });
});
