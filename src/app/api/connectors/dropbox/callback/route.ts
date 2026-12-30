import { NextRequest, NextResponse } from 'next/server';
import { classifyConnectorProviderError, safeProviderErrorToken } from '@/lib/connectorMessages';
import { logStructuredEvent } from '@/lib/structuredLog';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import {
  DROPBOX_CONNECTOR_SCOPE,
  exchangeDropboxCode,
  fetchDropboxAccount,
  getDropboxConfig,
  upsertDropboxConnectorRecord,
} from '@/lib/connectors/dropbox';
import { openSealedOAuthState } from '@/lib/connectorAuth';
import { operationalAudit } from '@/lib/operationalAudit';
import { isHttpsRequest } from '@/lib/supabaseServerAuth';
import { DROPBOX_OAUTH_COOKIE } from '@/app/api/connectors/dropbox/connect/route';

function redirectWithClearedCookie(req: NextRequest, target: string): NextResponse {
  const res = NextResponse.redirect(new URL(target, req.url));
  res.cookies.set(DROPBOX_OAUTH_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttpsRequest(req),
    path: '/api/connectors/dropbox',
    maxAge: 0,
  });
  res.headers.set('Cache-Control', 'private, no-store');
  return res;
}

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const limit = await enforceRateLimit(`dropbox-oauth-callback:${auth.user.id}`, 15, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const cfg = getDropboxConfig();
  if (!cfg.configured) {
    return redirectWithClearedCookie(req, '/?connector_error=dropbox_not_configured');
  }

  const oauthErr = req.nextUrl.searchParams.get('error');
  if (oauthErr) {
    // Closed code only: the provider's raw error text never enters the
    // redirect URL (see connectorMessages.classifyConnectorProviderError).
    const code = classifyConnectorProviderError(
      'dropbox',
      oauthErr,
      req.nextUrl.searchParams.get('error_description')
    );
    logStructuredEvent('connector-oauth', 'provider-error', {
      provider: 'dropbox',
      code,
      providerError: safeProviderErrorToken(oauthErr),
    });
    return redirectWithClearedCookie(req, `/?connector_error=${code}`);
  }

  const code = req.nextUrl.searchParams.get('code') || '';
  const state = req.nextUrl.searchParams.get('state') || '';
  const sealed = req.cookies.get(DROPBOX_OAUTH_COOKIE)?.value || '';
  if (!code || !state || !sealed) {
    return redirectWithClearedCookie(req, '/?connector_error=invalid_oauth_state');
  }

  const cookiePayload = openSealedOAuthState(sealed, {
    state,
    userId: auth.user.id,
    requireCodeVerifier: true,
  });
  if (!cookiePayload?.codeVerifier) {
    return redirectWithClearedCookie(req, '/?connector_error=invalid_oauth_state');
  }

  try {
    const redirectUri = `${req.nextUrl.origin}/api/connectors/dropbox/callback`;
    const tokens = await exchangeDropboxCode({
      code,
      redirectUri,
      codeVerifier: cookiePayload.codeVerifier,
    });
    const account = await fetchDropboxAccount(tokens.accessToken);
    await upsertDropboxConnectorRecord({
      userId: auth.user.id,
      accountIdentity: account.email || account.login,
      scope: tokens.scope || DROPBOX_CONNECTOR_SCOPE,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresIn: tokens.expiresIn,
    });

    const res = redirectWithClearedCookie(req, '/?connector_connected=dropbox');
    operationalAudit({
      component: 'dropbox',
      action: 'connect-completed',
      outcome: 'succeeded',
    });
    return auth.applyCookies ? auth.applyCookies(res) : res;
  } catch {
    operationalAudit({
      component: 'dropbox',
      action: 'connect-completed',
      outcome: 'failed',
    });
    return redirectWithClearedCookie(req, '/?connector_error=dropbox_connect_failed');
  }
}
