import { NextRequest, NextResponse } from 'next/server';
import {
  classifyConnectorFailure,
  recordConnectorMetric,
  recordConnectorRateLimit,
} from '@/lib/connectorMetrics';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import {
  getLinearConfig,
  resolveLinearAccessToken,
} from '@/lib/connectors/linear';

/**
 * First data consumer for a stored connector pair (beyond Drive): the user's
 * recent assigned Linear issues. Uses the renewal-aware resolver (P1 wiring);
 * issues metadata only — never tokens. Honest states throughout.
 */
export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const limit = await enforceRateLimit(`linear-issues-read:${auth.user.id}`, 30, 60_000);
  if (!limit.ok) {
    recordConnectorRateLimit('linear');
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const finish = <T extends Response>(res: T): T =>
    auth.applyCookies ? auth.applyCookies(res) : res;

  const cfg = getLinearConfig();
  if (!cfg.configured) {
    return finish(
      NextResponse.json(
        { ok: true, configured: false, connected: false, issues: [] },
        { headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  }

  const resolved = await resolveLinearAccessToken(auth.user.id).catch(() => null);
  if (!resolved) {
    return finish(
      NextResponse.json(
        { ok: true, configured: true, connected: false, issues: [] },
        { headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  }

  const started = Date.now();
  try {
    const res = await fetch('https://api.linear.app/graphql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${resolved.accessToken}`,
      },
      body: JSON.stringify({
        query:
          'query { viewer { assignedIssues(first: 15) { nodes { identifier title url state { name } } } } }',
      }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      recordConnectorMetric(
        'linear',
        res.status === 429 ? 'rate-limited' : 'failure',
        Date.now() - started
      );
      return finish(
        NextResponse.json(
          { ok: false, error: `linear-api-${res.status}`, connected: true, issues: [] },
          { status: 502, headers: { 'Cache-Control': 'private, no-store' } }
        )
      );
    }
    const data = (await res.json()) as {
      data?: {
        viewer?: {
          assignedIssues?: {
            nodes?: { identifier?: string; title?: string; url?: string; state?: { name?: string } }[];
          };
        };
      };
      errors?: unknown[];
    };
    const nodes = data.data?.viewer?.assignedIssues?.nodes ?? [];
    const issues = nodes.map((n) => ({
      identifier: String(n.identifier || ''),
      title: String(n.title || ''),
      url: String(n.url || ''),
      state: n.state?.name ? String(n.state.name) : null,
    }));
    recordConnectorMetric('linear', 'success', Date.now() - started);
    return finish(
      NextResponse.json(
        { ok: true, configured: true, connected: true, issues },
        { headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  } catch (error) {
    recordConnectorMetric('linear', classifyConnectorFailure(error, 'read'), Date.now() - started);
    return finish(
      NextResponse.json(
        { ok: false, error: 'linear-api-unavailable', connected: true, issues: [] },
        { status: 502, headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  }
}
