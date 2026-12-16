import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import {
  GITHUB_CONNECTOR_SCOPE,
  GITHUB_SUITE_SCOPE,
  buildGitHubAuthUrl,
  createGitHubState,
  getGitHubConfig,
} from '@/lib/connectors/github';
import { sealOAuthState } from '@/lib/connectorAuth';
import { operationalAudit } from '@/lib/operationalAudit';
import { isHttpsRequest } from '@/lib/supabaseServerAuth';

export const GITHUB_OAUTH_COOKIE = 'celasay_github_oauth';

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const limit = await enforceRateLimit(`gh-oauth-connect:${auth.user.id}`, 15, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const cfg = getGitHubConfig();
  if (!cfg.configured) {
    return NextResponse.redirect(new URL('/?connector_error=github_not_configured', req.url));
  }

  const state = createGitHubState();
  const redirectUri = `${req.nextUrl.origin}/api/connectors/github/callback`;
  const suiteUpgrade = req.nextUrl.searchParams.get('suite') === '1';
  const authUrl = buildGitHubAuthUrl({
    clientId: cfg.clientId,
    redirectUri,
    state,
    scope: suiteUpgrade ? GITHUB_SUITE_SCOPE : GITHUB_CONNECTOR_SCOPE,
  });

  const sealedState = sealOAuthState({
    state,
    userId: auth.user.id,
    exp: Date.now() + 10 * 60_000,
  });

  const res = NextResponse.redirect(authUrl);
  res.cookies.set(GITHUB_OAUTH_COOKIE, sealedState, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttpsRequest(req),
    path: '/api/connectors/github',
    maxAge: 600,
  });
  res.headers.set('Cache-Control', 'private, no-store');
  operationalAudit({
    component: 'github',
    action: 'connect-started',
    outcome: 'succeeded',
  });
  return auth.applyCookies ? auth.applyCookies(res) : res;
}
