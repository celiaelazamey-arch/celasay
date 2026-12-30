import { NextRequest, NextResponse } from 'next/server';
import { classifyConnectorProviderError, safeProviderErrorToken } from '@/lib/connectorMessages';
import { logStructuredEvent } from '@/lib/structuredLog';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import {
  LINEAR_CONNECTOR_SCOPE,
  exchangeLinearCode,
  fetchLinearAccount,
  getLinearConfig,
  upsertLinearConnectorRecord,
} from '@/lib/connectors/linear';
import { openSealedOAuthState } from '@/lib/connectorAuth';
import { operationalAudit } from '@/lib/operationalAudit';
import { isHttpsRequest } from '@/lib/supabaseServerAuth';
import { LINEAR_OAUTH_COOKIE } from '@/app/api/connectors/linear/connect/route';

function redirectWithClearedCookie(req: NextRequest, target: string): NextResponse {
  const res = NextResponse.redirect(new URL(target, req.url));
  res.cookies.set(LINEAR_OAUTH_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttpsRequest(req),
    path: '/api/connectors/linear',
    maxAge: 0,
  });
  res.headers.set('Cache-Control', 'private, no-store');
  return res;
}

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const limit = await enforceRateLimit(`linear-oauth-callback:${auth.user.id}`, 15, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const cfg = getLinearConfig();
  if (!cfg.configured) {
    return redirectWithClearedCookie(req, '/?connector_error=linear_not_configured');
  }

  const oauthErr = req.nextUrl.searchParams.get('error');
  if (oauthErr) {
    // Closed code only: the provider's raw error text never enters the
    // redirect URL (see connectorMessages.classifyConnectorProviderError).
    const code = classifyConnectorProviderError(
      'linear',
      oauthErr,
      req.nextUrl.searchParams.get('error_description')
    );
    logStructuredEvent('connector-oauth', 'provider-error', {
      provider: 'linear',
      code,
      providerError: safeProviderErrorToken(oauthErr),
    });
    return redirectWithClearedCookie(req, `/?connector_error=${code}`);
  }

  const code = req.nextUrl.searchParams.get('code') || '';
  const state = req.nextUrl.searchParams.get('state') || '';
  const sealed = req.cookies.get(LINEAR_OAUTH_COOKIE)?.value || '';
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
    const redirectUri = `${req.nextUrl.origin}/api/connectors/linear/callback`;
    const tokens = await exchangeLinearCode({
      code,
      redirectUri,
      codeVerifier: cookiePayload.codeVerifier,
    });
    const account = await fetchLinearAccount(tokens.accessToken);
    await upsertLinearConnectorRecord({
      userId: auth.user.id,
      accountIdentity: account.email || account.login,
      scope: tokens.scope || LINEAR_CONNECTOR_SCOPE,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresIn: tokens.expiresIn,
    });

    const res = redirectWithClearedCookie(req, '/?connector_connected=linear');
    operationalAudit({
      component: 'linear',
      action: 'connect-completed',
      outcome: 'succeeded',
    });
    return auth.applyCookies ? auth.applyCookies(res) : res;
  } catch {
    operationalAudit({
      component: 'linear',
      action: 'connect-completed',
      outcome: 'failed',
    });
    return redirectWithClearedCookie(req, '/?connector_error=linear_connect_failed');
  }
}
