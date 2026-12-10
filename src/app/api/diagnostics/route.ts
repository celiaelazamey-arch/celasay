import { NextRequest, NextResponse } from 'next/server';
import { DEFAULT_REPO } from '@/data/arenaData';
import { readResponseTextWithLimit } from '@/lib/boundedResponse';
import { operationalAudit } from '@/lib/operationalAudit';
import { enforceRateLimit } from '@/lib/rateLimit';
import { requireUser } from '@/lib/requireAuth';

const REPO_RE = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;
const BRANCH_RE = /^(?!\/)(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9._/-]{1,200}$/;
const GITHUB_TIMEOUT_MS = 7000;
const MAX_GITHUB_RESPONSE_BYTES = 2_000_000;

function validRepo(value: string): boolean {
  if (!REPO_RE.test(value)) return false;
  return value.split('/').every((part) => part !== '.' && part !== '..');
}

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const finish = <T extends Response>(response: T): T =>
    auth.applyCookies ? auth.applyCookies(response) : response;

  const limit = await enforceRateLimit(`diagnostics:${auth.user.id}`, 30, 60_000);
  if (!limit.ok) {
    return finish(
      NextResponse.json(
        { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
      )
    );
  }

  const repo = (req.nextUrl.searchParams.get('repo') || DEFAULT_REPO).trim();
  const branch = (req.nextUrl.searchParams.get('branch') || 'main').trim();
  if (!validRepo(repo) || !BRANCH_RE.test(branch)) {
    return finish(
      NextResponse.json(
        { ok: false, error: 'invalid-repository-target' },
        { status: 400, headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  }

  const headers: Record<string, string> = { Accept: 'application/vnd.github+json' };
  const serverToken = (process.env.GITHUB_TOKEN || '').trim();
  // Never lend the repository-scoped server token to an arbitrary target chosen
  // by a user. Other valid repositories use GitHub's public read-only API.
  if (serverToken && repo === DEFAULT_REPO) headers.Authorization = `Bearer ${serverToken}`;

  try {
    const encodedBranch = encodeURIComponent(branch);
    const [statusRes, runsRes] = await Promise.all([
      fetch(`https://api.github.com/repos/${repo}/commits/${encodedBranch}/status`, {
        headers,
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
      }),
      fetch(
        `https://api.github.com/repos/${repo}/actions/runs?branch=${encodedBranch}&per_page=5`,
        {
          headers,
          cache: 'no-store',
          redirect: 'error',
          signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
        }
      ),
    ]);
    if (!statusRes.ok && !runsRes.ok) {
      return finish(
        NextResponse.json(
          { ok: false, error: 'github-diagnostics-unavailable' },
          { status: 502, headers: { 'Cache-Control': 'private, no-store' } }
        )
      );
    }

    const status = statusRes.ok
      ? (JSON.parse(
          await readResponseTextWithLimit(statusRes, MAX_GITHUB_RESPONSE_BYTES)
        ) as {
          sha?: string;
          state?: string;
          statuses?: { context?: string; state?: string; description?: string }[];
        })
      : null;
    const runs = runsRes.ok
      ? (JSON.parse(
          await readResponseTextWithLimit(runsRes, MAX_GITHUB_RESPONSE_BYTES)
        ) as {
          workflow_runs?: {
            id?: number;
            name?: string;
            status?: string;
            conclusion?: string | null;
            head_sha?: string;
            html_url?: string;
          }[];
        })
      : null;

    operationalAudit({
      component: 'diagnostics',
      action: 'checks-read',
      outcome: 'succeeded',
      count:
        (Array.isArray(status?.statuses) ? status.statuses.length : 0) +
        (Array.isArray(runs?.workflow_runs) ? runs.workflow_runs.length : 0),
    });
    return finish(
      NextResponse.json(
        {
          ok: true,
          source: 'github-live-read-only',
          repo,
          branch,
          commitSha: String(status?.sha || runs?.workflow_runs?.[0]?.head_sha || '').slice(0, 40),
          combinedStatus: status?.state || 'unknown',
          statuses: (Array.isArray(status?.statuses) ? status.statuses : []).slice(0, 20).map((item) => ({
            context: String(item.context || 'status').slice(0, 200),
            state: String(item.state || 'unknown').slice(0, 30),
            description: String(item.description || '').slice(0, 500),
          })),
          workflows: (Array.isArray(runs?.workflow_runs) ? runs.workflow_runs : [])
            .slice(0, 5)
            .map((run) => ({
              id: typeof run.id === 'number' ? run.id : null,
              name: String(run.name || 'Workflow').slice(0, 200),
              status: String(run.status || 'unknown').slice(0, 30),
              conclusion: run.conclusion ? String(run.conclusion).slice(0, 30) : null,
              sha: String(run.head_sha || '').slice(0, 40),
              url: typeof run.html_url === 'string' && run.html_url.startsWith('https://github.com/')
                ? run.html_url
                : null,
            })),
        },
        { headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  } catch {
    return finish(
      NextResponse.json(
        { ok: false, error: 'github-diagnostics-unavailable' },
        { status: 502, headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  }
}
