import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import {
  GITHUB_CONNECTOR_SCOPE,
  getGitHubConfig,
  getGitHubConnectorRecord,
} from '@/lib/connectors/github';

/**
 * Normalized connector state for the current user (single source of truth for
 * UI badges). Identity + booleans ONLY — never tokens.
 */
export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const limit = await enforceRateLimit(`gh-oauth-read:${auth.user.id}`, 60, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const finish = <T extends Response>(res: T): T =>
    auth.applyCookies ? auth.applyCookies(res) : res;

  const cfg = getGitHubConfig();
  if (!cfg.configured) {
    return finish(
      NextResponse.json(
        {
          ok: true,
          configured: false,
          connected: false,
          scope: GITHUB_CONNECTOR_SCOPE,
          accountEmail: null,
          updatedAt: null,
        },
        { headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  }

  try {
    const record = await getGitHubConnectorRecord(auth.user.id);
    return finish(
      NextResponse.json(
        {
          ok: true,
          configured: true,
          connected: Boolean(record),
          scope: record?.scope || GITHUB_CONNECTOR_SCOPE,
          capabilities: {
            repositories: Boolean(record?.scope && /(^|[\\s,])repo([\\s,]|$)/.test(record.scope)),
            workflows: Boolean(record?.scope && /(^|[\\s,])workflow([\\s,]|$)/.test(record.scope)),
          },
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
