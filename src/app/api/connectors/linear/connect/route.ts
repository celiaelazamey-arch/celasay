import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import {
  buildLinearAuthUrl,
  createLinearPkce,
  getLinearConfig,
} from '@/lib/connectors/linear';
import { sealOAuthState } from '@/lib/connectorAuth';
import { operationalAudit } from '@/lib/operationalAudit';
import { isHttpsRequest } from '@/lib/supabaseServerAuth';

export const LINEAR_OAUTH_COOKIE = 'celasay_linear_oauth';

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const limit = await enforceRateLimit(`linear-oauth-connect:${auth.user.id}`, 15, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const cfg = getLinearConfig();
  if (!cfg.configured) {
    return NextResponse.redirect(new URL('/?connector_error=linear_not_configured', req.url));
  }

  const pkce = createLinearPkce();
  const redirectUri = `${req.nextUrl.origin}/api/connectors/linear/callback`;
  const authUrl = buildLinearAuthUrl({
    clientId: cfg.clientId,
    redirectUri,
    state: pkce.state,
    codeChallenge: pkce.codeChallenge,
  });

  // The verifier never leaves the sealed cookie (PKCE, unlike Notion/GitHub).
  const sealedState = sealOAuthState({
    state: pkce.state,
    userId: auth.user.id,
    exp: Date.now() + 10 * 60_000,
    codeVerifier: pkce.codeVerifier,
  });

  const res = NextResponse.redirect(authUrl);
  res.cookies.set(LINEAR_OAUTH_COOKIE, sealedState, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttpsRequest(req),
    path: '/api/connectors/linear',
    maxAge: 600,
  });
  res.headers.set('Cache-Control', 'private, no-store');
  operationalAudit({
    component: 'linear',
    action: 'connect-started',
    outcome: 'succeeded',
  });
  return auth.applyCookies ? auth.applyCookies(res) : res;
}
