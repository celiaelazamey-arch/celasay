import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import {
  GITHUB_CONNECTOR_SCOPE,
  getGitHubConfig,
  getGitHubConnectorRecord,
  githubServiceGrants,
  missingGitHubScopes,
} from '@/lib/connectors/github';

/**
 * Normalized connector state for the current user (single source of truth for
 * UI badges). Identity + capability booleans ONLY — never tokens.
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
          suiteGranted: false,
          services: githubServiceGrants(''),
          missingScopes: missingGitHubScopes(''),
          accountEmail: null,
          updatedAt: null,
        },
        { headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  }

  try {
    const record = await getGitHubConnectorRecord(auth.user.id);
    const scope = record?.scope || GITHUB_CONNECTOR_SCOPE;
    const missingScopes = record ? missingGitHubScopes(scope) : missingGitHubScopes('');
    return finish(
      NextResponse.json(
        {
          ok: true,
          configured: true,
          connected: Boolean(record),
          scope,
          suiteGranted: Boolean(record) && missingScopes.length === 0,
          services: githubServiceGrants(record ? scope : ''),
          missingScopes,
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
