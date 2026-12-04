import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireAuth';
import {
  GOOGLE_DRIVE_SCOPE,
  exchangeGoogleDriveCode,
  fetchGoogleUserEmail,
  getDriveConnectorRecord,
  getGoogleDriveConfig,
  upsertDriveConnectorRecord,
} from '@/lib/googleDriveConnector';
import { decryptSecret } from '@/lib/tokenEncryption';
import { isHttpsRequest } from '@/lib/supabaseServerAuth';
import { GDRIVE_OAUTH_COOKIE } from '@/app/api/connectors/google-drive/connect/route';

function safeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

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

  const cfg = getGoogleDriveConfig();
  if (!cfg.configured) {
    return redirectWithClearedCookie(req, '/?connector_error=google_drive_not_configured');
  }

  const oauthErr = req.nextUrl.searchParams.get('error');
  if (oauthErr) {
    return redirectWithClearedCookie(
      req,
      `/?connector_error=${encodeURIComponent(oauthErr.slice(0, 120))}`
    );
  }

  const code = req.nextUrl.searchParams.get('code') || '';
  const state = req.nextUrl.searchParams.get('state') || '';
  const sealed = req.cookies.get(GDRIVE_OAUTH_COOKIE)?.value || '';
  if (!code || !state || !sealed) {
    return redirectWithClearedCookie(req, '/?connector_error=invalid_oauth_state');
  }

  let cookiePayload: { state?: string; codeVerifier?: string; userId?: string; exp?: number };
  try {
    cookiePayload = JSON.parse(decryptSecret(sealed)) as typeof cookiePayload;
  } catch {
    return redirectWithClearedCookie(req, '/?connector_error=invalid_oauth_state');
  }

  if (
    !cookiePayload.state ||
    !cookiePayload.codeVerifier ||
    !cookiePayload.userId ||
    typeof cookiePayload.exp !== 'number' ||
    cookiePayload.exp < Date.now() ||
    cookiePayload.userId !== auth.user.id ||
    !safeEquals(cookiePayload.state, state)
  ) {
    return redirectWithClearedCookie(req, '/?connector_error=invalid_oauth_state');
  }

  try {
    const redirectUri = `${req.nextUrl.origin}/api/connectors/google-drive/callback`;
    const tokens = await exchangeGoogleDriveCode({
      code,
      codeVerifier: cookiePayload.codeVerifier,
      redirectUri,
    });

    let refreshToken = tokens.refresh_token || '';
    if (!refreshToken) {
      const existing = await getDriveConnectorRecord(auth.user.id);
      if (existing?.encrypted_refresh_token) {
        refreshToken = decryptSecret(existing.encrypted_refresh_token);
      }
    }
    if (!refreshToken) {
      return redirectWithClearedCookie(req, '/?connector_error=missing_refresh_token');
    }

    const accountEmail = await fetchGoogleUserEmail(tokens.access_token);
    await upsertDriveConnectorRecord({
      userId: auth.user.id,
      accountEmail,
      scope: tokens.scope || GOOGLE_DRIVE_SCOPE,
      refreshToken,
      accessToken: tokens.access_token,
      expiresInSec: tokens.expires_in,
    });

    const res = redirectWithClearedCookie(req, '/?connector_connected=google_drive');
    return auth.applyCookies ? auth.applyCookies(res) : res;
  } catch {
    return redirectWithClearedCookie(req, '/?connector_error=google_drive_connect_failed');
  }
}
