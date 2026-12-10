import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import {
  GOOGLE_WORKSPACE_OAUTH_SCOPES,
  buildGoogleDriveAuthUrl,
  createPkceAndState,
  getGoogleDriveConfig,
} from '@/lib/googleDriveConnector';
import { sealOAuthState } from '@/lib/connectorAuth';
import { operationalAudit } from '@/lib/operationalAudit';
import { isHttpsRequest } from '@/lib/supabaseServerAuth';

export const GDRIVE_OAUTH_COOKIE = 'celasay_gdrive_oauth';

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const limit = await enforceRateLimit(`gdrive-connect:${auth.user.id}`, 15, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const cfg = getGoogleDriveConfig();
  if (!cfg.configured) {
    return NextResponse.redirect(
      new URL('/?connector_error=google_drive_not_configured', req.url)
    );
  }

  const { state, codeVerifier, codeChallenge } = createPkceAndState();
  const redirectUri = `${req.nextUrl.origin}/api/connectors/google-drive/callback`;
  const workspaceUpgrade = req.nextUrl.searchParams.get('workspace') === '1';
  const authUrl = buildGoogleDriveAuthUrl({
    clientId: cfg.clientId,
    redirectUri,
    state,
    codeChallenge,
    loginHint: auth.user.email,
    ...(workspaceUpgrade ? { scopes: GOOGLE_WORKSPACE_OAUTH_SCOPES } : {}),
  });

  const sealedState = sealOAuthState({
    state,
    codeVerifier,
    userId: auth.user.id,
    exp: Date.now() + 10 * 60_000,
  });

  const res = NextResponse.redirect(authUrl);
  res.cookies.set(GDRIVE_OAUTH_COOKIE, sealedState, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttpsRequest(req),
    path: '/api/connectors/google-drive',
    maxAge: 600,
  });
  res.headers.set('Cache-Control', 'private, no-store');
  operationalAudit({
    component: workspaceUpgrade ? 'google-workspace' : 'google-drive',
    action: 'connect-started',
    outcome: 'succeeded',
  });
  return auth.applyCookies ? auth.applyCookies(res) : res;
}
