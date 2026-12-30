import { NextRequest, NextResponse } from 'next/server';
import { classifyConnectorProviderError, safeProviderErrorToken } from '@/lib/connectorMessages';
import { logStructuredEvent } from '@/lib/structuredLog';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import {
  GITHUB_CONNECTOR_SCOPE,
  exchangeGitHubCode,
  fetchGitHubAccount,
  getGitHubConfig,
  upsertGitHubConnectorRecord,
} from '@/lib/connectors/github';
import { openSealedOAuthState } from '@/lib/connectorAuth';
import { operationalAudit } from '@/lib/operationalAudit';
import { isHttpsRequest } from '@/lib/supabaseServerAuth';
import { GITHUB_OAUTH_COOKIE } from '@/app/api/connectors/github/connect/route';

function redirectWithClearedCookie(req: NextRequest, target: string): NextResponse {
  const res = NextResponse.redirect(new URL(target, req.url));
  res.cookies.set(GITHUB_OAUTH_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttpsRequest(req),
    path: '/api/connectors/github',
    maxAge: 0,
  });
  res.headers.set('Cache-Control', 'private, no-store');
  return res;
}

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const limit = await enforceRateLimit(`gh-oauth-callback:${auth.user.id}`, 15, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const cfg = getGitHubConfig();
  if (!cfg.configured) {
    return redirectWithClearedCookie(req, '/?connector_error=github_not_configured');
  }

  const oauthErr = req.nextUrl.searchParams.get('error');
  if (oauthErr) {
    // Closed code only: the provider's raw error text never enters the
    // redirect URL (see connectorMessages.classifyConnectorProviderError).
    const code = classifyConnectorProviderError(
      'github',
      oauthErr,
      req.nextUrl.searchParams.get('error_description')
    );
    logStructuredEvent('connector-oauth', 'provider-error', {
      provider: 'github',
      code,
      providerError: safeProviderErrorToken(oauthErr),
    });
    return redirectWithClearedCookie(req, `/?connector_error=${code}`);
  }

  const code = req.nextUrl.searchParams.get('code') || '';
  const state = req.nextUrl.searchParams.get('state') || '';
  const sealed = req.cookies.get(GITHUB_OAUTH_COOKIE)?.value || '';
  if (!code || !state || !sealed) {
    return redirectWithClearedCookie(req, '/?connector_error=invalid_oauth_state');
  }

  const cookiePayload = openSealedOAuthState(sealed, { state, userId: auth.user.id });
  if (!cookiePayload) {
    return redirectWithClearedCookie(req, '/?connector_error=invalid_oauth_state');
  }

  try {
    const redirectUri = `${req.nextUrl.origin}/api/connectors/github/callback`;
    const tokens = await exchangeGitHubCode({ code, redirectUri });
    const account = await fetchGitHubAccount(tokens.access_token);
    await upsertGitHubConnectorRecord({
      userId: auth.user.id,
      // Verified email when visible; the login otherwise (identity binding).
      accountIdentity: account.email || account.login,
      scope: tokens.scope || GITHUB_CONNECTOR_SCOPE,
      accessToken: tokens.access_token,
    });

    const res = redirectWithClearedCookie(req, '/?connector_connected=github');
    operationalAudit({
      component: 'github',
      action: 'connect-completed',
      outcome: 'succeeded',
    });
    return auth.applyCookies ? auth.applyCookies(res) : res;
  } catch {
    operationalAudit({
      component: 'github',
      action: 'connect-completed',
      outcome: 'failed',
    });
    return redirectWithClearedCookie(req, '/?connector_error=github_connect_failed');
  }
}
