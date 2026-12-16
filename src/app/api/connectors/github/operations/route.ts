import { NextRequest, NextResponse } from 'next/server';
import { checkRequestBodySize } from '@/lib/bodyGuard';
import { recordConnectorRateLimit } from '@/lib/connectorMetrics';
import {
  GITHUB_SERVICE_SCOPES,
  type GitHubSuiteService,
  getGitHubConfig,
  missingGitHubScopes,
  resolveGitHubAccessToken,
} from '@/lib/connectors/github';
import {
  GitHubApiError,
  cancelGitHubWorkflowRun,
  commentGitHubIssue,
  createGitHubBranch,
  createGitHubIssue,
  createGitHubPullRequest,
  createGitHubRepository,
  dispatchGitHubWorkflow,
  getGitHubIssue,
  getGitHubPullRequest,
  getGitHubRepository,
  getGitHubWorkflowRun,
  listGitHubBranches,
  listGitHubCommits,
  listGitHubIssues,
  listGitHubPullRequests,
  listGitHubRepositories,
  listGitHubWorkflowRuns,
  listGitHubWorkflows,
  mergeGitHubPullRequest,
  rerunGitHubWorkflow,
  updateGitHubIssue,
  updateGitHubPullRequest,
  updateGitHubRepository,
} from '@/lib/connectors/githubOperations';
import { checkCookieSameOrigin } from '@/lib/csrfGuard';
import { operationalAudit } from '@/lib/operationalAudit';
import { enforceRateLimit } from '@/lib/rateLimit';
import { requireUser } from '@/lib/requireAuth';

const SUITE_RECONNECT_URL = '/api/connectors/github/connect?suite=1';

const READ_SERVICE_MAP = {
  list_repositories: 'repositories',
  get_repository: 'repositories',
  list_branches: 'repositories',
  list_commits: 'repositories',
  list_pull_requests: 'pull_requests',
  get_pull_request: 'pull_requests',
  list_issues: 'issues',
  get_issue: 'issues',
  list_workflows: 'actions',
  list_workflow_runs: 'actions',
  get_workflow_run: 'actions',
} as const satisfies Record<string, GitHubSuiteService>;

type ReadOperation = keyof typeof READ_SERVICE_MAP;

const WRITE_SERVICE_MAP = {
  create_repository: 'repositories',
  update_repository: 'repositories',
  create_branch: 'repositories',
  create_pull_request: 'pull_requests',
  update_pull_request: 'pull_requests',
  merge_pull_request: 'pull_requests',
  create_issue: 'issues',
  update_issue: 'issues',
  comment_issue: 'issues',
  dispatch_workflow: 'actions',
  rerun_workflow: 'actions',
  cancel_workflow_run: 'actions',
} as const satisfies Record<string, GitHubSuiteService>;

type WriteAction = keyof typeof WRITE_SERVICE_MAP;

function privateJson(body: unknown, status = 200, extraHeaders?: HeadersInit): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      ...(extraHeaders ?? {}),
    },
  });
}

function parseOptionalInt(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const n = Number.parseInt(raw, 10);
  return Number.isSafeInteger(n) ? n : undefined;
}

function parsePositiveIntField(value: unknown): number {
  const n = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
  return Number.isSafeInteger(n) ? n : 0;
}

function handleGitHubError(error: unknown): NextResponse {
  if (error instanceof GitHubApiError) {
    return privateJson({ ok: false, error: error.code }, error.httpStatus);
  }
  if (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
    return privateJson({ ok: false, error: 'github-api-timeout' }, 504);
  }
  return privateJson({ ok: false, error: 'github-api-unavailable' }, 502);
}

async function authorizeSuiteService(
  userId: string,
  service: GitHubSuiteService
): Promise<
  | { ok: true; accessToken: string }
  | { ok: false; response: NextResponse }
> {
  const cfg = getGitHubConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      response: privateJson({ ok: false, error: 'github-not-configured' }, 503),
    };
  }

  const resolved = await resolveGitHubAccessToken(userId).catch(() => null);
  if (!resolved) {
    return {
      ok: false,
      response: privateJson(
        {
          ok: false,
          error: 'github-not-connected',
          reconnectUrl: SUITE_RECONNECT_URL,
        },
        409
      ),
    };
  }

  const requiredScopes = GITHUB_SERVICE_SCOPES[service];
  const missingScopes = missingGitHubScopes(resolved.record.scope, requiredScopes);
  if (missingScopes.length > 0) {
    return {
      ok: false,
      response: privateJson(
        {
          ok: false,
          error: 'insufficient-github-scope',
          service,
          requiredScopes,
          missingScopes,
          reconnectUrl: SUITE_RECONNECT_URL,
        },
        409
      ),
    };
  }

  return { ok: true, accessToken: resolved.accessToken };
}

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const finish = <T extends Response>(res: T): T =>
    auth.applyCookies ? auth.applyCookies(res) : res;

  const limit = await enforceRateLimit(`github-ops-read:${auth.user.id}`, 60, 60_000);
  if (!limit.ok) {
    recordConnectorRateLimit('github');
    return finish(
      privateJson(
        { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
        429,
        { 'Retry-After': String(limit.retryAfterSec) }
      )
    );
  }

  const opParam = (req.nextUrl.searchParams.get('operation') || '').trim();
  if (!(opParam in READ_SERVICE_MAP)) {
    return finish(privateJson({ ok: false, error: 'invalid-operation' }, 400));
  }
  const operation = opParam as ReadOperation;
  const service = READ_SERVICE_MAP[operation];

  const access = await authorizeSuiteService(auth.user.id, service);
  if (!access.ok) return finish(access.response);

  const sp = req.nextUrl.searchParams;
  const repo = (sp.get('repo') || '').trim();
  const perPage = parseOptionalInt(sp.get('perPage'));

  try {
    let payload: Record<string, unknown>;
    switch (operation) {
      case 'list_repositories': {
        const sort = sp.get('sort') as 'updated' | 'created' | 'pushed' | 'full_name' | null;
        const visibility = sp.get('visibility') as 'all' | 'public' | 'private' | null;
        payload = {
          repositories: await listGitHubRepositories(access.accessToken, {
            perPage,
            ...(sort ? { sort } : {}),
            ...(visibility ? { visibility } : {}),
          }),
        };
        break;
      }
      case 'get_repository':
        payload = { repository: await getGitHubRepository(access.accessToken, repo) };
        break;
      case 'list_branches':
        payload = { branches: await listGitHubBranches(access.accessToken, repo, perPage) };
        break;
      case 'list_commits':
        payload = {
          commits: await listGitHubCommits(access.accessToken, repo, {
            branch: sp.get('branch')?.trim() || undefined,
            perPage,
          }),
        };
        break;
      case 'list_pull_requests': {
        const state = sp.get('state') as 'open' | 'closed' | 'all' | null;
        payload = {
          pullRequests: await listGitHubPullRequests(access.accessToken, repo, {
            ...(state ? { state } : {}),
            perPage,
          }),
        };
        break;
      }
      case 'get_pull_request':
        payload = {
          pullRequest: await getGitHubPullRequest(
            access.accessToken,
            repo,
            parsePositiveIntField(sp.get('pullNumber'))
          ),
        };
        break;
      case 'list_issues': {
        const state = sp.get('state') as 'open' | 'closed' | 'all' | null;
        const labelsRaw = sp.get('labels')?.trim();
        const labels = labelsRaw ? labelsRaw.split(',').map((l) => l.trim()).filter(Boolean) : undefined;
        payload = {
          issues: await listGitHubIssues(access.accessToken, repo, {
            ...(state ? { state } : {}),
            ...(labels ? { labels } : {}),
            perPage,
          }),
        };
        break;
      }
      case 'get_issue':
        payload = {
          issue: await getGitHubIssue(
            access.accessToken,
            repo,
            parsePositiveIntField(sp.get('issueNumber'))
          ),
        };
        break;
      case 'list_workflows':
        payload = { workflows: await listGitHubWorkflows(access.accessToken, repo, perPage) };
        break;
      case 'list_workflow_runs':
        payload = {
          runs: await listGitHubWorkflowRuns(access.accessToken, repo, {
            workflowId: sp.get('workflowId')?.trim() || undefined,
            branch: sp.get('branch')?.trim() || undefined,
            status: sp.get('status')?.trim() || undefined,
            perPage,
          }),
        };
        break;
      case 'get_workflow_run':
        payload = {
          run: await getGitHubWorkflowRun(
            access.accessToken,
            repo,
            parsePositiveIntField(sp.get('runId'))
          ),
        };
        break;
    }

    operationalAudit({ component: 'github', action: 'operation-read', outcome: 'succeeded' });
    return finish(privateJson({ ok: true, operation, service, ...payload }));
  } catch (error) {
    operationalAudit({ component: 'github', action: 'operation-read', outcome: 'failed' });
    return finish(handleGitHubError(error));
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const finish = <T extends Response>(res: T): T =>
    auth.applyCookies ? auth.applyCookies(res) : res;

  const csrf = checkCookieSameOrigin(req);
  if (!csrf.ok) {
    return finish(privateJson({ ok: false, error: `csrf-${csrf.reason}` }, 403));
  }

  const sizeCheck = checkRequestBodySize(req);
  if (!sizeCheck.ok && sizeCheck.response) return finish(sizeCheck.response);

  const limit = await enforceRateLimit(`github-ops-write:${auth.user.id}`, 20, 60_000);
  if (!limit.ok) {
    recordConnectorRateLimit('github');
    return finish(
      privateJson(
        { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
        429,
        { 'Retry-After': String(limit.retryAfterSec) }
      )
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return finish(privateJson({ ok: false, error: 'invalid-json' }, 400));
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return finish(privateJson({ ok: false, error: 'invalid-json' }, 400));
  }

  const actionParam = typeof body.action === 'string' ? body.action.trim() : '';
  if (!(actionParam in WRITE_SERVICE_MAP)) {
    return finish(privateJson({ ok: false, error: 'unsupported-action' }, 400));
  }
  const action = actionParam as WriteAction;
  const service = WRITE_SERVICE_MAP[action];

  const access = await authorizeSuiteService(auth.user.id, service);
  if (!access.ok) return finish(access.response);

  const repo = typeof body.repo === 'string' ? body.repo.trim() : '';

  try {
    let payload: Record<string, unknown>;
    switch (action) {
      case 'create_repository':
        payload = {
          repository: await createGitHubRepository(access.accessToken, {
            name: typeof body.name === 'string' ? body.name : '',
            description: typeof body.description === 'string' ? body.description : undefined,
            isPrivate: typeof body.private === 'boolean' ? body.private : true,
            autoInit: typeof body.autoInit === 'boolean' ? body.autoInit : false,
          }),
        };
        break;
      case 'update_repository':
        payload = {
          repository: await updateGitHubRepository(access.accessToken, repo, {
            description: typeof body.description === 'string' ? body.description : undefined,
            isPrivate: typeof body.private === 'boolean' ? body.private : undefined,
            defaultBranch: typeof body.defaultBranch === 'string' ? body.defaultBranch : undefined,
            hasIssues: typeof body.hasIssues === 'boolean' ? body.hasIssues : undefined,
            archived: typeof body.archived === 'boolean' ? body.archived : undefined,
          }),
        };
        break;
      case 'create_branch':
        payload = {
          branch: await createGitHubBranch(access.accessToken, repo, {
            branch: typeof body.branch === 'string' ? body.branch : '',
            fromBranch: typeof body.fromBranch === 'string' ? body.fromBranch : 'main',
          }),
        };
        break;
      case 'create_pull_request':
        payload = {
          pullRequest: await createGitHubPullRequest(access.accessToken, repo, {
            title: typeof body.title === 'string' ? body.title : '',
            head: typeof body.head === 'string' ? body.head : '',
            base: typeof body.base === 'string' ? body.base : '',
            body: typeof body.body === 'string' ? body.body : undefined,
            draft: typeof body.draft === 'boolean' ? body.draft : false,
          }),
        };
        break;
      case 'update_pull_request':
        payload = {
          pullRequest: await updateGitHubPullRequest(
            access.accessToken,
            repo,
            parsePositiveIntField(body.pullNumber),
            {
              title: typeof body.title === 'string' ? body.title : undefined,
              body: typeof body.body === 'string' ? body.body : undefined,
              state: body.state === 'open' || body.state === 'closed' ? body.state : undefined,
              base: typeof body.base === 'string' ? body.base : undefined,
            }
          ),
        };
        break;
      case 'merge_pull_request':
        if (body.confirm !== true) {
          return finish(privateJson({ ok: false, error: 'confirmation-required' }, 400));
        }
        payload = {
          merge: await mergeGitHubPullRequest(
            access.accessToken,
            repo,
            parsePositiveIntField(body.pullNumber),
            {
              commitTitle: typeof body.commitTitle === 'string' ? body.commitTitle : undefined,
              commitMessage: typeof body.commitMessage === 'string' ? body.commitMessage : undefined,
              mergeMethod:
                body.mergeMethod === 'merge' ||
                body.mergeMethod === 'squash' ||
                body.mergeMethod === 'rebase'
                  ? body.mergeMethod
                  : 'squash',
            }
          ),
        };
        break;
      case 'create_issue':
        payload = {
          issue: await createGitHubIssue(access.accessToken, repo, {
            title: typeof body.title === 'string' ? body.title : '',
            body: typeof body.body === 'string' ? body.body : undefined,
            labels: Array.isArray(body.labels) ? body.labels.map(String) : undefined,
            assignees: Array.isArray(body.assignees) ? body.assignees.map(String) : undefined,
          }),
        };
        break;
      case 'update_issue':
        payload = {
          issue: await updateGitHubIssue(
            access.accessToken,
            repo,
            parsePositiveIntField(body.issueNumber),
            {
              title: typeof body.title === 'string' ? body.title : undefined,
              body: typeof body.body === 'string' ? body.body : undefined,
              state: body.state === 'open' || body.state === 'closed' ? body.state : undefined,
              stateReason:
                body.stateReason === 'completed' ||
                body.stateReason === 'not_planned' ||
                body.stateReason === 'reopened'
                  ? body.stateReason
                  : undefined,
              labels: Array.isArray(body.labels) ? body.labels.map(String) : undefined,
            }
          ),
        };
        break;
      case 'comment_issue':
        payload = {
          comment: await commentGitHubIssue(
            access.accessToken,
            repo,
            parsePositiveIntField(body.issueNumber),
            typeof body.body === 'string' ? body.body : ''
          ),
        };
        break;
      case 'dispatch_workflow':
        payload = {
          workflow: await dispatchGitHubWorkflow(
            access.accessToken,
            repo,
            typeof body.workflowId === 'number' || typeof body.workflowId === 'string'
              ? body.workflowId
              : '',
            {
              ref: typeof body.ref === 'string' ? body.ref : 'main',
              inputs:
                body.inputs && typeof body.inputs === 'object' && !Array.isArray(body.inputs)
                  ? (body.inputs as Record<string, string>)
                  : undefined,
            }
          ),
        };
        break;
      case 'rerun_workflow':
        payload = {
          rerun: await rerunGitHubWorkflow(
            access.accessToken,
            repo,
            parsePositiveIntField(body.runId),
            Boolean(body.failedOnly)
          ),
        };
        break;
      case 'cancel_workflow_run':
        payload = {
          cancel: await cancelGitHubWorkflowRun(
            access.accessToken,
            repo,
            parsePositiveIntField(body.runId)
          ),
        };
        break;
    }

    operationalAudit({ component: 'github', action: 'operation-write', outcome: 'succeeded' });
    return finish(privateJson({ ok: true, action, service, ...payload }));
  } catch (error) {
    operationalAudit({ component: 'github', action: 'operation-write', outcome: 'failed' });
    return finish(handleGitHubError(error));
  }
}
