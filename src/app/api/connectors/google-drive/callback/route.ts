import { NextRequest, NextResponse } from 'next/server';
import { classifyConnectorProviderError, safeProviderErrorToken } from '@/lib/connectorMessages';
import { logStructuredEvent } from '@/lib/structuredLog';
import { openSealedOAuthState } from '@/lib/connectorAuth';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import {
  GOOGLE_DRIVE_SCOPE,
  exchangeGoogleDriveCode,
  fetchGoogleUserEmail,
  getDriveConnectorRecord,
  getGoogleDriveConfig,
  upsertDriveConnectorRecord,
} from '@/lib/googleDriveConnector';
import { decryptSecret } from '@/lib/tokenEncryption';
import { operationalAudit } from '@/lib/operationalAudit';
import { isHttpsRequest } from '@/lib/supabaseServerAuth';
import { GDRIVE_OAUTH_COOKIE } from '@/app/api/connectors/google-drive/connect/route';

function redirectWithClearedCookie(req: NextRequest, target: string): NextResponse {
  const res = NextResponse.redirect(new URL(target, req.url));
  res.cookies.set(GDRIVE_OAUTH_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttpsRequest(req),
    path: '/api/connectors/google-drive',
    maxAge: 0,
  });
  res.headers.set('Cache-Control', 'private, no-store');
  return res;
}

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const limit = await enforceRateLimit(`gdrive-oauth-callback:${auth.user.id}`, 15, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const cfg = getGoogleDriveConfig();
  if (!cfg.configured) {
    return redirectWithClearedCookie(req, '/?connector_error=google_drive_not_configured');
  }

  const oauthErr = req.nextUrl.searchParams.get('error');
  if (oauthErr) {
    // Closed code only: the provider's raw error text never enters the
    // redirect URL (see connectorMessages.classifyConnectorProviderError).
    const code = classifyConnectorProviderError(
      'google_drive',
      oauthErr,
      req.nextUrl.searchParams.get('error_description')
    );
    logStructuredEvent('connector-oauth', 'provider-error', {
      provider: 'google_drive',
      code,
      providerError: safeProviderErrorToken(oauthErr),
    });
    return redirectWithClearedCookie(req, `/?connector_error=${code}`);
  }

  const code = req.nextUrl.searchParams.get('code') || '';
  const state = req.nextUrl.searchParams.get('state') || '';
  const sealed = req.cookies.get(GDRIVE_OAUTH_COOKIE)?.value || '';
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
    const redirectUri = `${req.nextUrl.origin}/api/connectors/google-drive/callback`;
    const tokens = await exchangeGoogleDriveCode({
      code,
      codeVerifier: cookiePayload.codeVerifier,
      redirectUri,
    });

    const existing = await getDriveConnectorRecord(auth.user.id);
    const accountEmail = await fetchGoogleUserEmail(tokens.access_token);
    // Never merge grants, folders or refresh tokens across different Google accounts.
    if (existing && (!accountEmail || !existing.account_email ||
        existing.account_email.toLowerCase() !== accountEmail.toLowerCase())) {
      return redirectWithClearedCookie(req, '/?connector_error=google_drive_account_changed');
    }
    let refreshToken = tokens.refresh_token || '';
    if (!refreshToken && existing?.encrypted_refresh_token) {
      refreshToken = decryptSecret(existing.encrypted_refresh_token);
    }
    if (!refreshToken) {
      return redirectWithClearedCookie(req, '/?connector_error=missing_refresh_token');
    }

    const mergedScope = Array.from(
      new Set(`${existing?.scope || ''} ${tokens.scope || ''}`.trim().split(/\s+/).filter(Boolean))
    ).join(' ');
    await upsertDriveConnectorRecord({
      userId: auth.user.id,
      accountEmail,
      scope: mergedScope || GOOGLE_DRIVE_SCOPE,
      refreshToken,
      accessToken: tokens.access_token,
      expiresInSec: tokens.expires_in,
      driveFolderId: existing?.drive_folder_id,
    });

    const res = redirectWithClearedCookie(req, '/?connector_connected=google_drive');
    operationalAudit({
      component: 'google-drive',
      action: 'connect-completed',
      outcome: 'succeeded',
    });
    return auth.applyCookies ? auth.applyCookies(res) : res;
  } catch {
    operationalAudit({
      component: 'google-drive',
      action: 'connect-completed',
      outcome: 'failed',
    });
    return redirectWithClearedCookie(req, '/?connector_error=google_drive_connect_failed');
  }
}
