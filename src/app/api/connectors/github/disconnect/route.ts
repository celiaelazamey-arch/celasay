import { NextRequest, NextResponse } from 'next/server';
import { withApiGuard } from '@/lib/apiGuard';
import { operationalAudit } from '@/lib/operationalAudit';
import {
  deleteGitHubConnectorRecord,
  getGitHubConfig,
} from '@/lib/connectors/github';

/**
 * Revokes the GitHub token (best-effort) and clears the stored connection,
 * reporting the true outcome. GitHub OAuth tokens have no expiry, so the
 * revocation attempt matters; the local row is authoritative for the UI.
 *
 * Front guard (auth → same-origin → per-user rate limit → x-request-id) is
 * the shared `withApiGuard` pilot — see `src/lib/apiGuard.ts`.
 */
export async function POST(req: NextRequest) {
  return withApiGuard(
    req,
    { rateLimitKey: (userId) => `gh-oauth-disconnect:${userId}`, limit: 15, windowMs: 60_000 },
    async ({ user, applyCookies }) => {
      const cfg = getGitHubConfig();
      if (!cfg.configured) {
        return NextResponse.json({ ok: true, configured: false, connected: false });
      }

      const cleared = await deleteGitHubConnectorRecord(user.id);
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
      return applyCookies ? applyCookies(res) : res;
    }
  );
}
