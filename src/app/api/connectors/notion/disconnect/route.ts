import { NextRequest, NextResponse } from 'next/server';
import { withApiGuard } from '@/lib/apiGuard';
import { operationalAudit } from '@/lib/operationalAudit';
import { deleteNotionConnectorRecord, getNotionConfig } from '@/lib/notionConnector';

/**
 * Clears the stored Notion connection for the current user. Notion exposes no
 * public token-revoke endpoint, so revocation stops at our storage — honest
 * behavior, reflected by the status endpoint afterwards.
 *
 * Front guard (auth → same-origin → per-user rate limit → x-request-id) is
 * the shared `withApiGuard` — see `src/lib/apiGuard.ts`.
 */
export async function POST(req: NextRequest) {
  return withApiGuard(
    req,
    { rateLimitKey: (userId) => `notion-disconnect:${userId}`, limit: 15, windowMs: 60_000 },
    async ({ user, applyCookies }) => {
      const cfg = getNotionConfig();
      if (!cfg.configured) {
        return NextResponse.json({ ok: true, configured: false, connected: false });
      }

      const cleared = await deleteNotionConnectorRecord(user.id);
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
      return applyCookies ? applyCookies(res) : res;
    }
  );
}
