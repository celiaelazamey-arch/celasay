import { NextRequest, NextResponse } from 'next/server';
import { recordConnectorRateLimit } from '@/lib/connectorMetrics';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import {
  getDropboxConfig,
  resolveDropboxAccessToken,
  fetchDropboxAccount,
} from '@/lib/connectors/dropbox';

/**
 * Renewal-aware identity read for the Dropbox pair — the consumer that wires
 * the P1 pattern through a second connector. `account_info.read` is the ONLY
 * scope held, so account identity is the only legal read: identity metadata
 * (login, email) — never tokens. Honest states throughout.
 */
export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const limit = await enforceRateLimit(`dropbox-account-read:${auth.user.id}`, 30, 60_000);
  if (!limit.ok) {
    recordConnectorRateLimit('dropbox');
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const finish = <T extends Response>(res: T): T =>
    auth.applyCookies ? auth.applyCookies(res) : res;

  const cfg = getDropboxConfig();
  if (!cfg.configured) {
    return finish(
      NextResponse.json(
        { ok: true, configured: false, connected: false, account: null },
        { headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  }

  const resolved = await resolveDropboxAccessToken(auth.user.id).catch(() => null);
  if (!resolved) {
    return finish(
      NextResponse.json(
        { ok: true, configured: true, connected: false, account: null },
        { headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  }

  try {
    const account = await fetchDropboxAccount(resolved.accessToken);
    return finish(
      NextResponse.json(
        { ok: true, configured: true, connected: true, account },
        { headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  } catch {
    return finish(
      NextResponse.json(
        { ok: false, error: 'dropbox-api-unavailable', connected: true, account: null },
        { status: 502, headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  }
}
