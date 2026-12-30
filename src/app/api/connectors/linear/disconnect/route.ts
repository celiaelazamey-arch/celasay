import { NextRequest, NextResponse } from 'next/server';
import { withApiGuard } from '@/lib/apiGuard';
import { operationalAudit } from '@/lib/operationalAudit';
import {
  deleteLinearConnectorRecord,
  getLinearConfig,
} from '@/lib/connectors/linear';

/**
 * Revokes the current token pair at Linear (best-effort, documented
 * /oauth/revoke) and clears the stored row with a true outcome.
 *
 * Front guard (auth → same-origin → per-user rate limit → x-request-id) is
 * the shared `withApiGuard` — see `src/lib/apiGuard.ts`.
 */
export async function POST(req: NextRequest) {
  return withApiGuard(
    req,
    { rateLimitKey: (userId) => `linear-oauth-disconnect:${userId}`, limit: 15, windowMs: 60_000 },
    async ({ user, applyCookies }) => {
      const cfg = getLinearConfig();
      if (!cfg.configured) {
        return NextResponse.json({ ok: true, configured: false, connected: false });
      }

      const cleared = await deleteLinearConnectorRecord(user.id);
      if (!cleared) {
        operationalAudit({ component: 'linear', action: 'disconnected', outcome: 'failed' });
        return NextResponse.json(
          { ok: false, error: 'disconnect-failed', connected: true },
          { status: 502, headers: { 'Cache-Control': 'private, no-store' } }
        );
      }
      operationalAudit({ component: 'linear', action: 'disconnected', outcome: 'succeeded' });
      const res = NextResponse.json(
        { ok: true, configured: true, connected: false },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
      return applyCookies ? applyCookies(res) : res;
    }
  );
}
