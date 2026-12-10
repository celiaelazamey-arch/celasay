import { NextRequest, NextResponse } from 'next/server';
import { checkCookieSameOrigin } from '@/lib/csrfGuard';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import { operationalAudit } from '@/lib/operationalAudit';
import {
  deleteGitHubConnectorRecord,
  getGitHubConfig,
} from '@/lib/connectors/github';

/**
 * Revokes the GitHub token (best-effort) and clears the stored connection,
 * reporting the true outcome. GitHub OAuth tokens have no expiry, so the
 * revocation attempt matters; the local row is authoritative for the UI.
 */
export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const csrf = checkCookieSameOrigin(req);
  if (!csrf.ok) {
    return NextResponse.json({ ok: false, error: `csrf-${csrf.reason}` }, { status: 403 });
  }

  const limit = await enforceRateLimit(`gh-oauth-disconnect:${auth.user.id}`, 15, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const cfg = getGitHubConfig();
  if (!cfg.configured) {
    return NextResponse.json({ ok: true, configured: false, connected: false });
  }

  const cleared = await deleteGitHubConnectorRecord(auth.user.id);
  if (!cleared) {
    operationalAudit({ component: 'github', action: 'disconnected', outcome: 'failed' });
    return NextResponse.json(
      { ok: false, error: 'disconnect-failed', connected: true },
      { status: 502, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
  operationalAudit({ component: 'github', action: 'disconnected', outcome: 'succeeded' });
  const res = NextResponse.json(
    { ok: true, configured: true, connected: false },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
  return auth.applyCookies ? auth.applyCookies(res) : res;
}
