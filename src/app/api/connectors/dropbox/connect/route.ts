import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import {
  buildDropboxAuthUrl,
  createDropboxPkce,
  getDropboxConfig,
} from '@/lib/connectors/dropbox';
import { sealOAuthState } from '@/lib/connectorAuth';
import { operationalAudit } from '@/lib/operationalAudit';
import { isHttpsRequest } from '@/lib/supabaseServerAuth';

export const DROPBOX_OAUTH_COOKIE = 'celasay_dropbox_oauth';

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const limit = await enforceRateLimit(`dropbox-oauth-connect:${auth.user.id}`, 15, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const cfg = getDropboxConfig();
  if (!cfg.configured) {
    return NextResponse.redirect(new URL('/?connector_error=dropbox_not_configured', req.url));
  }

  const pkce = createDropboxPkce();
  const redirectUri = `${req.nextUrl.origin}/api/connectors/dropbox/callback`;
  const authUrl = buildDropboxAuthUrl({
    clientId: cfg.clientId,
    redirectUri,
    state: pkce.state,
    codeChallenge: pkce.codeChallenge,
  });

  // The verifier never leaves the sealed cookie (PKCE).
  const sealedState = sealOAuthState({
    state: pkce.state,
    userId: auth.user.id,
    exp: Date.now() + 10 * 60_000,
    codeVerifier: pkce.codeVerifier,
  });

  const res = NextResponse.redirect(authUrl);
  res.cookies.set(DROPBOX_OAUTH_COOKIE, sealedState, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttpsRequest(req),
    path: '/api/connectors/dropbox',
    maxAge: 600,
  });
  res.headers.set('Cache-Control', 'private, no-store');
  operationalAudit({
    component: 'dropbox',
    action: 'connect-started',
    outcome: 'succeeded',
  });
  return auth.applyCookies ? auth.applyCookies(res) : res;
}
