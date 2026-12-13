import { expect, it } from 'vitest';
import { DEFAULT_SUPABASE_URL } from '../src/lib/supabaseConfig';
import { inspectIdentity } from '../tools/productionIdentity.mjs';

const query = new URLSearchParams({
  provider: 'google', redirect_to: 'https://celasay.vercel.app/api/auth/callback',
  code_challenge_method: 's256', code_challenge: 'x'.repeat(43),
});
const baseline = {
  guest: true, status: 307, settingsUrl: `${DEFAULT_SUPABASE_URL}/auth/v1/settings`,
  settings: { external: { google: true }, disable_signup: true },
  redirect: `${DEFAULT_SUPABASE_URL}/auth/v1/authorize?${query}`,
};

it('distinguishes closed signups from a mismatched auth project', () => {
  expect(inspectIdentity(baseline)).toEqual({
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
  const redirect = baseline.redirect.replace(DEFAULT_SUPABASE_URL, 'https://other.invalid')
    .replace('s256', 'plain') + '&redirect_to=other';
  expect(inspectIdentity({ ...baseline, redirect })).toMatchObject({
    serverProject: false, callback: false, googlePkce: false,
  });
});
