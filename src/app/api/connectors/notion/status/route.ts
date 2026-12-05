import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import {
  NOTION_CONNECTOR_SCOPE,
  getNotionConfig,
  getNotionConnectorRecord,
} from '@/lib/notionConnector';

/**
 * Normalized connector state for the current user (single source of truth for
 * UI badges). Booleans + account identity ONLY — never tokens or raw scopes.
 */
export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const limit = await enforceRateLimit(`notion-read:${auth.user.id}`, 60, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const finish = <T extends Response>(res: T): T =>
    auth.applyCookies ? auth.applyCookies(res) : res;

  const cfg = getNotionConfig();
  if (!cfg.configured) {
    return finish(
      NextResponse.json(
        {
          ok: true,
          configured: false,
          connected: false,
          scope: NOTION_CONNECTOR_SCOPE,
          accountEmail: null,
          updatedAt: null,
        },
        { headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  }

  try {
    const record = await getNotionConnectorRecord(auth.user.id);
    return finish(
      NextResponse.json(
        {
          ok: true,
          configured: true,
          connected: Boolean(record),
          scope: record?.scope || NOTION_CONNECTOR_SCOPE,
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
