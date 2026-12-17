import { NextRequest, NextResponse } from 'next/server';
import { recordConnectorRateLimit } from '@/lib/connectorMetrics';
import {
  fetchGitHubAccount,
  getGitHubConfig,
  resolveGitHubAccessToken,
} from '@/lib/connectors/github';
import { enforceRateLimit } from '@/lib/rateLimit';
import { requireUser } from '@/lib/requireAuth';

const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' };

/**
 * Authenticated, read-only identity probe for the signed-in user's GitHub
 * OAuth connection. Mirrors `GET /api/connectors/dropbox/account`: loads the
 * caller-owned encrypted row from `public.user_connectors`, decrypts the
 * token strictly on the server (with opportunistic CAS re-encryption during
 * key rotation), and performs a live read-only GitHub API lookup (`GET /user`
 * plus `/user/emails` when the primary inbox is private).
 *
 * Returns non-sensitive identity metadata only — never tokens. Honest states
 * throughout, including `github-unauthorized` when GitHub rejects a revoked
 * token while the local row still exists.
 */
export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const finish = <T extends Response>(res: T): T =>
    auth.applyCookies ? auth.applyCookies(res) : res;

  const limit = await enforceRateLimit(`gh-account-read:${auth.user.id}`, 30, 60_000);
  if (!limit.ok) {
    recordConnectorRateLimit('github');
    return finish(
      NextResponse.json(
        { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
        { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(limit.retryAfterSec) } }
      )
    );
  }

  const cfg = getGitHubConfig();
  if (!cfg.configured) {
    return finish(
      NextResponse.json(
        { ok: true, configured: false, connected: false, account: null },
        { headers: NO_STORE_HEADERS }
      )
    );
  }

  let resolved: Awaited<ReturnType<typeof resolveGitHubAccessToken>>;
  try {
    resolved = await resolveGitHubAccessToken(auth.user.id);
  } catch {
    return finish(
      NextResponse.json(
        { ok: false, error: 'status-unavailable', account: null },
        { status: 503, headers: NO_STORE_HEADERS }
      )
    );
  }

  if (!resolved || resolved.record.user_id !== auth.user.id) {
    return finish(
      NextResponse.json(
        { ok: true, configured: true, connected: false, account: null },
        { headers: NO_STORE_HEADERS }
      )
    );
  }

  try {
    const account = await fetchGitHubAccount(resolved.accessToken);
    return finish(
      NextResponse.json(
        {
          ok: true,
          configured: true,
          connected: true,
          scope: resolved.record.scope,
          account: {
            login: account.login,
            email: account.email,
          },
          verifiedAt: new Date().toISOString(),
        },
        { headers: NO_STORE_HEADERS }
      )
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    const code = message === 'github-user-401' ? 'github-unauthorized' : 'github-api-unavailable';
    return finish(
      NextResponse.json(
        { ok: false, error: code, connected: true, account: null },
        { status: 502, headers: NO_STORE_HEADERS }
      )
    );
  }
}
