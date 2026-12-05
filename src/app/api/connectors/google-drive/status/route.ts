import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import {
  GOOGLE_DRIVE_SCOPE,
  getDriveConnectorRecord,
  getGoogleDriveConfig,
} from '@/lib/googleDriveConnector';

/**
 * F8 — unified connector contract: `GET /api/connectors/google-drive/status`.
 *
 * Mirrors the shape of every other connector status route (dropbox/notion/
 * github/linear) so `ConnectorsModal` can read one normalized source.
 * Identity + booleans ONLY — never a token, never a refresh slot.
 *
 * The older `GET /api/connectors/google-drive` (which also lists files) stays
 * as-is for backward compatibility; this route is purely additive.
 */
export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const limit = await enforceRateLimit(`gdrive-status:${auth.user.id}`, 60, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const finish = <T extends Response>(res: T): T =>
    auth.applyCookies ? auth.applyCookies(res) : res;

  const cfg = getGoogleDriveConfig();
  if (!cfg.configured) {
    return finish(
      NextResponse.json(
        {
          ok: true,
          configured: false,
          connected: false,
          scope: GOOGLE_DRIVE_SCOPE,
          accountEmail: null,
          updatedAt: null,
        },
        { headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  }

  try {
    const record = await getDriveConnectorRecord(auth.user.id);
    return finish(
      NextResponse.json(
        {
          ok: true,
          configured: true,
          connected: Boolean(record),
          scope: record?.scope || GOOGLE_DRIVE_SCOPE,
          accountEmail: record?.account_email ?? null,
          updatedAt: record?.updated_at ?? null,
        },
        { headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  } catch {
    return finish(
      NextResponse.json(
        { ok: false, error: 'status-unavailable' },
        { status: 503, headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  }
}
