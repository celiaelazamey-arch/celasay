import { NextRequest, NextResponse } from 'next/server';
import { withApiGuard } from '@/lib/apiGuard';
import { operationalAudit } from '@/lib/operationalAudit';
import { deleteDriveConnectorRecord, getGoogleDriveConfig } from '@/lib/googleDriveConnector';

export async function POST(req: NextRequest) {
  return withApiGuard(
    req,
    { rateLimitKey: (userId) => `gdrive-oauth-disconnect:${userId}`, limit: 15, windowMs: 60_000 },
    async ({ user, applyCookies }) => {
      const cfg = getGoogleDriveConfig();
      if (!cfg.configured) {
        return NextResponse.json({ ok: true, configured: false, connected: false });
      }

      try {
        await deleteDriveConnectorRecord(user.id);
        operationalAudit({ component: 'google-drive', action: 'disconnected', outcome: 'succeeded' });
        const res = NextResponse.json(
          { ok: true, configured: true, connected: false },
          { headers: { 'Cache-Control': 'private, no-store' } }
        );
        return applyCookies ? applyCookies(res) : res;
      } catch {
        operationalAudit({ component: 'google-drive', action: 'disconnected', outcome: 'failed' });
        return NextResponse.json(
          { ok: false, error: 'disconnect-failed', connected: true },
          { status: 502, headers: { 'Cache-Control': 'private, no-store' } }
        );
      }
    }
  );
}
