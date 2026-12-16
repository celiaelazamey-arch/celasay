import { NextRequest, NextResponse } from 'next/server';
import { checkCookieSameOrigin } from '@/lib/csrfGuard';
import { checkRequestBodySize } from '@/lib/bodyGuard';
import { readResponseTextWithLimit } from '@/lib/boundedResponse';
import { decryptSecret } from '@/lib/tokenEncryption';
import { getGitHubConnectorRecord } from '@/lib/connectors/github';
import { enforceRateLimit } from '@/lib/rateLimit';
import { requireUser } from '@/lib/requireAuth';
import { operationalAudit } from '@/lib/operationalAudit';

const API = 'https://api.github.com';
const API_VERSION = '2022-11-28';
const TIMEOUT_MS = 9000;
const MAX_RESPONSE_BYTES = 1_000_000;
const MAX_REQUEST_BYTES = 32_768;
const REPO_RE = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const NAME_RE = /^[A-Za-z0-9_.-]{1,100}$/;
const BRANCH_RE = /^(?!\/)(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9._/-]{1,200}$/;

function hasScope(scope: string, wanted: string): boolean {
  return new Set(scope.split(/[\s,]+/).filter(Boolean)).has(wanted);
}

function validRepo(value: unknown): value is string {
  if (typeof value !== 'string' || !REPO_RE.test(value)) return false;
  return value.split('/').every((part) => part !== '.' && part !== '..');
}

function jsonError(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

async function githubRequest(token: string, path: string, method = 'GET', body?: unknown) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': API_VERSION,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = response.status === 204 ? '' : await readResponseTextWithLimit(response, MAX_RESPONSE_BYTES);
  let data: unknown = null;
  if (text) {
    try { data = JSON.parse(text); } catch { throw new Error('github-invalid-response'); }
  }
  return { response, data };
}

async function readJson(req: NextRequest): Promise<Record<string, unknown> | null> {
  const size = checkRequestBodySize(req, MAX_REQUEST_BYTES);
  if (!size.ok) return null;
  try {
    const value: unknown = await req.json();
    return value && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function textField(body: Record<string, unknown>, key: string, max: number, required = false): string | null {
  const value = body[key];
  if (typeof value !== 'string') return required ? null : '';
  const trimmed = value.trim();
  if (trimmed.length > max || (required && !trimmed)) return null;
  return trimmed;
}

/**
 * Authenticated GitHub REST façade. Only fixed, allow-listed resources/actions
 * are addressable; caller input can never become an arbitrary GitHub URL/path.
 * GET lists resources; POST performs the named non-destructive mutation.
 */
export async function GET(req: NextRequest) {
  return handle(req, 'GET');
}

export async function POST(req: NextRequest) {
  return handle(req, 'POST');
}

async function handle(req: NextRequest, method: 'GET' | 'POST') {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const finish = <T extends Response>(res: T): T => auth.applyCookies ? auth.applyCookies(res) : res;
  if (method === 'POST') {
    const csrf = checkCookieSameOrigin(req);
    if (!csrf.ok) return finish(jsonError(`csrf-${csrf.reason}`, 403));
    const size = checkRequestBodySize(req, MAX_REQUEST_BYTES);
    if (!size.ok) return finish(size.response!);
  }
  const limit = await enforceRateLimit(`gh-operations:${auth.user.id}`, method === 'GET' ? 60 : 20, 60_000);
  if (!limit.ok) return finish(NextResponse.json({ ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec }, {
    status: 429,
    headers: { 'Retry-After': String(limit.retryAfterSec), 'Cache-Control': 'private, no-store' },
  }));

  let record;
  try { record = await getGitHubConnectorRecord(auth.user.id); }
  catch { return finish(jsonError('github-connection-unavailable', 503)); }
  if (!record?.encrypted_access_token) return finish(jsonError('github-not-connected', 409));
  const scope = record.scope || '';
  if (!hasScope(scope, 'repo')) return finish(NextResponse.json({
    ok: false,
    error: 'github-repository-access-required',
    requiredScopes: ['repo'],
    connectUrl: '/api/connectors/github/connect?access=repository',
  }, { status: 403, headers: { 'Cache-Control': 'private, no-store' } }));

  let token: string;
  try { token = decryptSecret(record.encrypted_access_token); }
  catch { return finish(jsonError('github-token-unavailable', 503)); }

  try {
    const url = req.nextUrl;
    const payload = method === 'POST' ? await readJson(req) : null;
    if (method === 'POST' && !payload) return finish(jsonError('invalid-json-body', 400));
    const data = payload || {};
    let path = '';
    let upstreamMethod: string = method;
    let upstreamBody: unknown;
    const resource = url.searchParams.get('resource');

    if (method === 'GET') {
      const perPage = Math.min(100, Math.max(1, Number(url.searchParams.get('per_page') || 30) || 30));
      if (resource === 'repositories') {
        const visibility = url.searchParams.get('visibility') === 'public' ? 'public' : 'all';
        path = `/user/repos?sort=updated&per_page=${perPage}&visibility=${visibility}&affiliation=owner,collaborator,organization_member`;
      } else {
        const repo = url.searchParams.get('repo') || '';
        if (!validRepo(repo)) return finish(jsonError('invalid-repository', 400));
        if (resource === 'repository') path = `/repos/${repo}`;
        else if (resource === 'issues') {
          const state = ['open', 'closed', 'all'].includes(url.searchParams.get('state') || '')
            ? url.searchParams.get('state') : 'open';
          path = `/repos/${repo}/issues?state=${state}&per_page=${perPage}`;
        } else if (resource === 'pulls') {
          const state = ['open', 'closed', 'all'].includes(url.searchParams.get('state') || '')
            ? url.searchParams.get('state') : 'open';
          path = `/repos/${repo}/pulls?state=${state}&per_page=${perPage}`;
        } else if (resource === 'runs') {
          path = `/repos/${repo}/actions/runs?per_page=${perPage}`;
        } else return finish(jsonError('unsupported-resource', 400));
      }
    } else {
      const action = data.action;
      if (action === 'create-repository') {
        const name = textField(data, 'name', 100, true);
        const description = textField(data, 'description', 350);
        if (!name || !NAME_RE.test(name)) return finish(jsonError('invalid-repository-name', 400));
        upstreamMethod = 'POST';
        path = '/user/repos';
        upstreamBody = { name, description, private: data.private === true, auto_init: data.autoInit === true };
      } else if (action === 'create-issue' || action === 'create-pull-request') {
        const repo = data.repo;
        const title = textField(data, 'title', 256, true);
        const bodyText = textField(data, 'body', 65_000);
        if (!validRepo(repo) || !title || bodyText === null) return finish(jsonError('invalid-request-fields', 400));
        upstreamMethod = 'POST';
        if (action === 'create-issue') {
          path = `/repos/${repo}/issues`;
          upstreamBody = { title, body: bodyText || undefined, ...(Array.isArray(data.labels) ? { labels: data.labels.filter((x): x is string => typeof x === 'string').slice(0, 10) } : {}) };
        } else {
          const head = textField(data, 'head', 200, true);
          const base = textField(data, 'base', 200, true);
          if (!head || !base || !BRANCH_RE.test(head) || !BRANCH_RE.test(base)) return finish(jsonError('invalid-branch', 400));
          path = `/repos/${repo}/pulls`;
          upstreamBody = { title, body: bodyText || undefined, head, base, draft: data.draft === true };
        }
      } else if (action === 'update-issue') {
        const repo = data.repo;
        const issueNumber = Number(data.issueNumber);
        const title = data.title === undefined ? undefined : textField(data, 'title', 256, true);
        const bodyText = data.body === undefined ? undefined : textField(data, 'body', 65_000);
        const state = data.state === undefined ? undefined : data.state;
        if (!validRepo(repo) || !Number.isSafeInteger(issueNumber) || issueNumber < 1 || title === null || bodyText === null || (state !== undefined && !['open', 'closed'].includes(String(state)))) return finish(jsonError('invalid-request-fields', 400));
        upstreamMethod = 'PATCH'; path = `/repos/${repo}/issues/${issueNumber}`;
        upstreamBody = { ...(title !== undefined ? { title } : {}), ...(bodyText !== undefined ? { body: bodyText } : {}), ...(state !== undefined ? { state } : {}) };
      } else if (action === 'comment-issue') {
        const repo = data.repo; const issueNumber = Number(data.issueNumber);
        const comment = textField(data, 'body', 65_000, true);
        if (!validRepo(repo) || !Number.isSafeInteger(issueNumber) || issueNumber < 1 || !comment) return finish(jsonError('invalid-request-fields', 400));
        upstreamMethod = 'POST'; path = `/repos/${repo}/issues/${issueNumber}/comments`; upstreamBody = { body: comment };
      } else if (action === 'dispatch-workflow') {
        if (!hasScope(scope, 'workflow')) return finish(NextResponse.json({ ok: false, error: 'github-workflow-scope-required', requiredScopes: ['repo', 'workflow'], connectUrl: '/api/connectors/github/connect?access=repository' }, { status: 403, headers: { 'Cache-Control': 'private, no-store' } }));
        const repo = data.repo; const workflowId = data.workflowId;
        const ref = textField(data, 'ref', 200, true);
        if (!validRepo(repo) || !(typeof workflowId === 'number' && Number.isSafeInteger(workflowId) && workflowId > 0) && !(typeof workflowId === 'string' && /^[A-Za-z0-9_.-]{1,100}\.ya?ml$/.test(workflowId)) || !ref || !BRANCH_RE.test(ref)) return finish(jsonError('invalid-workflow-dispatch', 400));
        path = `/repos/${repo}/actions/workflows/${encodeURIComponent(String(workflowId))}/dispatches`;
        upstreamMethod = 'POST'; upstreamBody = { ref, inputs: data.inputs && typeof data.inputs === 'object' && !Array.isArray(data.inputs) ? data.inputs : {} };
      } else if (action === 'rerun-workflow' || action === 'cancel-workflow') {
        if (!hasScope(scope, 'workflow')) return finish(jsonError('github-workflow-scope-required', 403));
        const repo = data.repo; const runId = Number(data.runId);
        if (!validRepo(repo) || !Number.isSafeInteger(runId) || runId < 1) return finish(jsonError('invalid-workflow-run', 400));
        path = `/repos/${repo}/actions/runs/${runId}/${action === 'rerun-workflow' ? 'rerun' : 'cancel'}`;
        upstreamMethod = 'POST';
      } else return finish(jsonError('unsupported-action', 400));
    }

    const result = await githubRequest(token, path, upstreamMethod, upstreamBody);
    if (!result.response.ok) {
      const status = result.response.status === 404 ? 404 : result.response.status === 401 ? 401 : result.response.status === 403 ? 403 : result.response.status === 422 ? 422 : 502;
      return finish(jsonError(result.response.status === 404 ? 'github-resource-not-found' : result.response.status === 401 ? 'github-authorization-expired' : result.response.status === 403 ? 'github-permission-denied' : result.response.status === 422 ? 'github-validation-failed' : `github-upstream-${result.response.status}`, status));
    }
    operationalAudit({ component: 'github', action: method === 'GET' ? 'aggregate-read' : 'resource-write', outcome: 'succeeded' });
    return finish(NextResponse.json({ ok: true, data: result.data }, { status: result.response.status === 204 ? 200 : result.response.status, headers: { 'Cache-Control': 'private, no-store' } }));
  } catch {
    operationalAudit({ component: 'github', action: method === 'GET' ? 'aggregate-read' : 'resource-write', outcome: 'failed' });
    return finish(jsonError('github-upstream-unavailable', 502));
  }
}
