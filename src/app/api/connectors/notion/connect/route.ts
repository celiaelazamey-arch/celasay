import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import {
  buildNotionAuthUrl,
  createNotionState,
  getNotionConfig,
} from '@/lib/notionConnector';
import { sealOAuthState } from '@/lib/connectorAuth';
import { operationalAudit } from '@/lib/operationalAudit';
import { isHttpsRequest } from '@/lib/supabaseServerAuth';

export const NOTION_OAUTH_COOKIE = 'celasay_notion_oauth';

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const limit = await enforceRateLimit(`notion-connect:${auth.user.id}`, 15, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const cfg = getNotionConfig();
  if (!cfg.configured) {
    return NextResponse.redirect(new URL('/?connector_error=notion_not_configured', req.url));
  }

  // Notion OAuth has no PKCE: the anti-forgery guarantee is this random state
  // sealed (AES-256-GCM) into a short-lived, user-bound httpOnly cookie.
  const state = createNotionState();
  const redirectUri = `${req.nextUrl.origin}/api/connectors/notion/callback`;
  const authUrl = buildNotionAuthUrl({
    clientId: cfg.clientId,
    redirectUri,
    state,
  });

  const sealedState = sealOAuthState({
    state,
    userId: auth.user.id,
    exp: Date.now() + 10 * 60_000,
  });

  const res = NextResponse.redirect(authUrl);
  res.cookies.set(NOTION_OAUTH_COOKIE, sealedState, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttpsRequest(req),
    path: '/api/connectors/notion',
    maxAge: 600,
  });
  res.headers.set('Cache-Control', 'private, no-store');
  operationalAudit({
    component: 'notion',
    action: 'connect-started',
    outcome: 'succeeded',
  });
  return auth.applyCookies ? auth.applyCookies(res) : res;
}
