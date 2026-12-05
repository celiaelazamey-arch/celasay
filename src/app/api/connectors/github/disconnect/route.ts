import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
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
    return NextResponse.json(
      { ok: false, error: 'disconnect-failed', connected: true },
      { status: 502, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
  const res = NextResponse.json(
    { ok: true, configured: true, connected: false },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
  return auth.applyCookies ? auth.applyCookies(res) : res;
}
