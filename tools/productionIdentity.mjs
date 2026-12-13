// Read-only launch check. Never log redirect URLs, request headers, PKCE
// verifier cookies, provider responses or identifiers taken from the network.
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { DEFAULT_SUPABASE_URL } from '../src/lib/supabaseConfig.ts';

const site = 'https://celasay.vercel.app';

// Compare only HTTPS origins. A digest excludes paths, cookies and query parameters.
export function originDigest(value) {
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  return createHash('sha256').update(url.origin).digest('hex').slice(0, 16);
}

export function expectedProject(ref) {
  if (!ref) return DEFAULT_SUPABASE_URL;
  if (!/^[a-z0-9]{20}$/.test(ref)) throw new Error('Invalid approved project');
  return `https://${ref}.supabase.co`;
}

export function inspectIdentity({ settingsUrl, settings, redirect, status, guest }, expected = DEFAULT_SUPABASE_URL) {
  const result = {
    guestSession: guest === true,
    browserProject: settingsUrl === `${expected}/auth/v1/settings`,
    serverProject: false,
    callback: false,
    googlePkce: false,
    settingsKnown: typeof settings?.external?.google === 'boolean' && typeof settings?.disable_signup === 'boolean',
    googleEnabled: typeof settings?.external?.google === 'boolean' ? settings.external.google : null,
    signupOpen: typeof settings?.disable_signup === 'boolean' ? !settings.disable_signup : null,
  };
  if (![302, 303, 307].includes(status) || !URL.canParse(redirect)) return result;
  const url = new URL(redirect);
  const one = key => url.searchParams.getAll(key).length === 1 ? url.searchParams.get(key) : null;
  result.serverProject = url.origin === expected && !url.username && !url.password &&
    url.pathname === '/auth/v1/authorize';
  result.callback = one('redirect_to') === `${site}/api/auth/callback`;
  result.googlePkce = one('provider') === 'google' && one('code_challenge_method')?.toLowerCase() === 's256' &&
    /^[\w-]{43}$/.test(one('code_challenge') ?? '');
  return result;
}

async function measure() {
  const expected = expectedProject(process.env.CELASAY_APPROVED_PROJECT_REF);
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    const [settingsResponse, sessionResponse] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === '/auth/v1/settings' && r.request().method() === 'GET', { timeout: 20000 }).catch(() => null),
      page.waitForResponse(r => r.url() === `${site}/api/auth/session`, { timeout: 20000 }).catch(() => null),
      page.goto(site, { waitUntil: 'domcontentloaded' }),
    ]);
    const session = sessionResponse?.ok() ? await sessionResponse.json().catch(() => null) : null;
    const settings = settingsResponse?.ok() ? await settingsResponse.json().catch(() => null) : null;
    // Stop at the first hop. No provider login, signup, persistent cookies or consent.
    const oauth = await page.request.get(`${site}/api/auth/oauth?provider=google`, { maxRedirects: 0 });
    const origins = {
      expected: originDigest(expected),
      browser: originDigest(settingsResponse?.url()),
      server: originDigest(oauth.headers().location),
    };
    console.log(`::notice title=Auth origin digests::${JSON.stringify(origins)}`);
    return inspectIdentity({
      settingsUrl: settingsResponse?.url(), settings,
      guest: session?.ok === true && session.user === null,
      status: oauth.status(), redirect: oauth.headers().location,
    }, expected);
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const checks = await measure();
    const { googleEnabled, signupOpen, ...identity } = checks;
    const ok = Object.values(identity).every(Boolean);
    console.log(`::${ok ? 'notice' : 'error'} title=Production identity::${JSON.stringify(identity)}`);
    console.log(`::${googleEnabled && signupOpen ? 'notice' : 'warning'} title=Registration status::googleEnabled=${googleEnabled} signupOpen=${signupOpen}`);
    // Closed registration is intentional before launch, not an identity mismatch.
    if (!ok) process.exitCode = 1;
  } catch {
    console.error('::error::Production identity could not be measured');
    process.exitCode = 2;
  }
}
