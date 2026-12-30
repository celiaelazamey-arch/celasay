import { NextRequest, NextResponse } from 'next/server';
import { classifyConnectorProviderError, safeProviderErrorToken } from '@/lib/connectorMessages';
import { logStructuredEvent } from '@/lib/structuredLog';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import {
  NOTION_CONNECTOR_SCOPE,
  exchangeNotionCode,
  fetchNotionAccountEmail,
  getNotionConfig,
  getNotionConnectorRecord,
  upsertNotionConnectorRecord,
} from '@/lib/notionConnector';
import { openSealedOAuthState } from '@/lib/connectorAuth';
import { operationalAudit } from '@/lib/operationalAudit';
import { decryptSecret } from '@/lib/tokenEncryption';
import { isHttpsRequest } from '@/lib/supabaseServerAuth';
import { NOTION_OAUTH_COOKIE } from '@/app/api/connectors/notion/connect/route';

function redirectWithClearedCookie(req: NextRequest, target: string): NextResponse {
  const res = NextResponse.redirect(new URL(target, req.url));
  res.cookies.set(NOTION_OAUTH_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttpsRequest(req),
    path: '/api/connectors/notion',
    maxAge: 0,
  });
  res.headers.set('Cache-Control', 'private, no-store');
  return res;
}

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const limit = await enforceRateLimit(`notion-oauth-callback:${auth.user.id}`, 15, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const cfg = getNotionConfig();
  if (!cfg.configured) {
    return redirectWithClearedCookie(req, '/?connector_error=notion_not_configured');
  }

  const oauthErr = req.nextUrl.searchParams.get('error');
  if (oauthErr) {
    // Closed code only: the provider's raw error text never enters the
    // redirect URL (see connectorMessages.classifyConnectorProviderError).
    const code = classifyConnectorProviderError(
      'notion',
      oauthErr,
      req.nextUrl.searchParams.get('error_description')
    );
    logStructuredEvent('connector-oauth', 'provider-error', {
      provider: 'notion',
      code,
      providerError: safeProviderErrorToken(oauthErr),
    });
    return redirectWithClearedCookie(req, `/?connector_error=${code}`);
  }

  const code = req.nextUrl.searchParams.get('code') || '';
  const state = req.nextUrl.searchParams.get('state') || '';
  const sealed = req.cookies.get(NOTION_OAUTH_COOKIE)?.value || '';
  if (!code || !state || !sealed) {
    return redirectWithClearedCookie(req, '/?connector_error=invalid_oauth_state');
  }

  const cookiePayload = openSealedOAuthState(sealed, { state, userId: auth.user.id });
  if (!cookiePayload) {
    return redirectWithClearedCookie(req, '/?connector_error=invalid_oauth_state');
  }

  try {
    const redirectUri = `${req.nextUrl.origin}/api/connectors/notion/callback`;
    const tokens = await exchangeNotionCode({ code, redirectUri });

    let refreshToken = tokens.refresh_token || '';
    if (!refreshToken) {
      const existing = await getNotionConnectorRecord(auth.user.id);
      if (existing?.encrypted_refresh_token) {
        try {
          refreshToken = decryptSecret(existing.encrypted_refresh_token);
        } catch {
          refreshToken = '';
        }
      }
    }
    if (!refreshToken) {
      return redirectWithClearedCookie(req, '/?connector_error=missing_refresh_token');
    }

    const accountEmail = await fetchNotionAccountEmail(tokens.access_token);
    await upsertNotionConnectorRecord({
      userId: auth.user.id,
      accountEmail,
      scope: tokens.scope || NOTION_CONNECTOR_SCOPE,
      refreshToken,
      accessToken: tokens.access_token,
      expiresInSec: tokens.expires_in,
    });

    const res = redirectWithClearedCookie(req, '/?connector_connected=notion');
    operationalAudit({
      component: 'notion',
      action: 'connect-completed',
      outcome: 'succeeded',
    });
    return auth.applyCookies ? auth.applyCookies(res) : res;
  } catch {
    operationalAudit({
      component: 'notion',
      action: 'connect-completed',
      outcome: 'failed',
    });
    return redirectWithClearedCookie(req, '/?connector_error=notion_connect_failed');
  }
}
