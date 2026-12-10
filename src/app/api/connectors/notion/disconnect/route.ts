import { NextRequest, NextResponse } from 'next/server';
import { checkCookieSameOrigin } from '@/lib/csrfGuard';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import { operationalAudit } from '@/lib/operationalAudit';
import { deleteNotionConnectorRecord, getNotionConfig } from '@/lib/notionConnector';

/**
 * Clears the stored Notion connection for the current user. Notion exposes no
 * public token-revoke endpoint, so revocation stops at our storage — honest
 * behavior, reflected by the status endpoint afterwards.
 */
export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const csrf = checkCookieSameOrigin(req);
  if (!csrf.ok) {
    return NextResponse.json({ ok: false, error: `csrf-${csrf.reason}` }, { status: 403 });
  }

  const limit = await enforceRateLimit(`notion-disconnect:${auth.user.id}`, 15, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const cfg = getNotionConfig();
  if (!cfg.configured) {
    return NextResponse.json({ ok: true, configured: false, connected: false });
  }

  const cleared = await deleteNotionConnectorRecord(auth.user.id);
  if (!cleared) {
    operationalAudit({ component: 'notion', action: 'disconnected', outcome: 'failed' });
    return NextResponse.json(
      { ok: false, error: 'disconnect-failed', connected: true },
      { status: 502, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
  operationalAudit({ component: 'notion', action: 'disconnected', outcome: 'succeeded' });
  const res = NextResponse.json(
    { ok: true, configured: true, connected: false },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
  return auth.applyCookies ? auth.applyCookies(res) : res;
}
