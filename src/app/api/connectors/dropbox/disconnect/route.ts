import { NextRequest, NextResponse } from 'next/server';
import { withApiGuard } from '@/lib/apiGuard';
import { operationalAudit } from '@/lib/operationalAudit';
import {
  deleteDropboxConnectorRecord,
  getDropboxConfig,
} from '@/lib/connectors/dropbox';

/**
 * Revokes the token pair at Dropbox (documented /2/auth/token/revoke also
 * kills the refresh token) and clears the stored row with a true outcome.
 *
 * Front guard (auth → same-origin → per-user rate limit → x-request-id) is
 * the shared `withApiGuard` pilot — see `src/lib/apiGuard.ts`.
 */
export async function POST(req: NextRequest) {
  return withApiGuard(
    req,
    { rateLimitKey: (userId) => `dropbox-oauth-disconnect:${userId}`, limit: 15, windowMs: 60_000 },
    async ({ user, applyCookies }) => {
      const cfg = getDropboxConfig();
      if (!cfg.configured) {
        return NextResponse.json({ ok: true, configured: false, connected: false });
      }

      const cleared = await deleteDropboxConnectorRecord(user.id);
      if (!cleared) {
        operationalAudit({ component: 'dropbox', action: 'disconnected', outcome: 'failed' });
        return NextResponse.json(
          { ok: false, error: 'disconnect-failed', connected: true },
          { status: 502, headers: { 'Cache-Control': 'private, no-store' } }
        );
      }
      operationalAudit({ component: 'dropbox', action: 'disconnected', outcome: 'succeeded' });
      const res = NextResponse.json(
        { ok: true, configured: true, connected: false },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
      return applyCookies ? applyCookies(res) : res;
    }
  );
}
