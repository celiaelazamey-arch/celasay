import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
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
  isValidGitHubRef,
  isValidPositiveInt,
  isValidRepoFullName,
  isValidRepoName,
  isValidWorkflowId,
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
} from '../src/lib/connectors/githubOperations';
import {
  GET as operationsGet,
  POST as operationsPost,
} from '../src/app/api/connectors/github/operations/route';
import { encryptSecret } from '../src/lib/tokenEncryption';
import { resetRateLimits } from '../src/lib/rateLimit';
import { stubSupabaseAuth, TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

const TEST_KEY = 'f'.repeat(64);
const GH_CRED = 'gh-op';

function stubEnv() {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test-project.supabase.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', TEST_KEY);
  vi.stubEnv('GITHUB_CLIENT_ID', 'test-gh-client-id');
  vi.stubEnv('GITHUB_CLIENT_SECRET', 'test-gh-secret');
}

function connectorRow(scope = 'read:user,user:email,repo,workflow') {
  return {
    user_id: TEST_USER.id,
    provider: 'github',
    account_email: 'owner@example.com',
    scope,
    encrypted_refresh_token: encryptSecret(''),
    encrypted_access_token: encryptSecret(GH_CRED),
    access_token_expires_at: null,
    updated_at: '2026-12-05T00:00:00Z',
  };
}

interface CallLog {
  url: string;
  method: string;
  body?: string;
}

function installFetch(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
  rows: unknown[] = [connectorRow()]
) {
  const authFetch = stubSupabaseAuth('valid');
  const calls: CallLog[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({
        url,
        method: init?.method || 'GET',
        body: init?.body ? String(init.body) : undefined,
      });
      if (url.endsWith('/auth/v1/user')) return authFetch(input, init);
      if (url.includes('/rest/v1/user_connectors')) {
        return new Response(JSON.stringify(rows), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return handler(url, init);
    })
  );
  return calls;
}

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function getReq(query: string, ip = '10.8.0.1'): NextRequest {
  return new NextRequest(`http://localhost/api/connectors/github/operations?${query}`, {
    method: 'GET',
    headers: { 'x-forwarded-for': ip, Authorization: `Bearer ${TEST_ACCESS_TOKEN}` },
  });
}

function postReq(body: unknown, ip = '10.8.0.2', extraHeaders: Record<string, string> = {}): NextRequest {
  return new NextRequest('http://localhost/api/connectors/github/operations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-forwarded-for': ip,
      Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });
}

describe('GitHub operations — input validators', () => {
  it('validates repo slugs, names, refs, positive ints, and workflow IDs fail-closed', () => {
    expect(isValidRepoFullName('owner/repo')).toBe(true);
    expect(isValidRepoFullName('../repo')).toBe(false);
    expect(isValidRepoFullName('owner/..')).toBe(false);
    expect(isValidRepoFullName('owner/repo/extra')).toBe(false);

    expect(isValidRepoName('my-repo.1')).toBe(true);
    expect(isValidRepoName('bad.git')).toBe(false);
    expect(isValidRepoName('..')).toBe(false);

    expect(isValidGitHubRef('feature/oauth-suite')).toBe(true);
    expect(isValidGitHubRef('../main')).toBe(false);
    expect(isValidGitHubRef('refs/heads/a b')).toBe(false);
    expect(isValidGitHubRef('main.lock')).toBe(false);

    expect(isValidPositiveInt(42)).toBe(true);
    expect(isValidPositiveInt(0)).toBe(false);
    expect(isValidPositiveInt(-5)).toBe(false);

    expect(isValidWorkflowId('ci.yml')).toBe(true);
    expect(isValidWorkflowId('deploy.yaml')).toBe(true);
    expect(isValidWorkflowId(123456)).toBe(true);
    expect(isValidWorkflowId('123456')).toBe(true);
    expect(isValidWorkflowId('../ci.yml')).toBe(false);
    expect(isValidWorkflowId('script.sh')).toBe(false);
  });
});

describe('GitHub operations — library coverage', () => {
  beforeEach(() => {
    stubEnv();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('covers repository management operations', async () => {
    const sampleRepo = {
      full_name: 'octo/app',
      name: 'app',
      owner: { login: 'octo' },
      description: 'desc',
      private: true,
      default_branch: 'main',
      html_url: 'https://github.com/octo/app',
      language: 'TypeScript',
      open_issues_count: 2,
      stargazers_count: 5,
      archived: false,
      updated_at: '2026-12-16T00:00:00Z',
    };
    const sha = 'a'.repeat(40);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url.includes('/user/repos') && method === 'GET') return jsonRes([sampleRepo]);
        if (url.includes('/user/repos') && method === 'POST') return jsonRes(sampleRepo, 201);
        if (url.endsWith('/repos/octo/app') && method === 'GET') return jsonRes(sampleRepo);
        if (url.endsWith('/repos/octo/app') && method === 'PATCH') return jsonRes({ ...sampleRepo, description: 'updated' });
        if (url.includes('/branches')) return jsonRes([{ name: 'main', commit: { sha }, protected: true }]);
        if (url.includes('/git/ref/heads/main')) return jsonRes({ object: { sha } });
        if (url.endsWith('/git/refs') && method === 'POST') return jsonRes({ ref: 'refs/heads/feat/x', object: { sha } }, 201);
        if (url.includes('/commits')) return jsonRes([{ sha, html_url: 'https://github.com/octo/app/commit/a', commit: { message: 'init', author: { name: 'Dev', date: '2026-12-16T00:00:00Z' } } }]);
        throw new Error(`Unexpected: ${url}`);
      })
    );

    expect((await listGitHubRepositories(GH_CRED, { sort: 'updated', visibility: 'private', perPage: 10 }))[0].fullName).toBe('octo/app');
    expect((await getGitHubRepository(GH_CRED, 'octo/app')).defaultBranch).toBe('main');
    expect((await createGitHubRepository(GH_CRED, { name: 'app', description: 'desc', isPrivate: true, autoInit: true })).private).toBe(true);
    expect((await updateGitHubRepository(GH_CRED, 'octo/app', { description: 'updated', archived: false, hasIssues: true })).description).toBe('updated');
    expect((await listGitHubBranches(GH_CRED, 'octo/app'))[0].protected).toBe(true);
    expect(await createGitHubBranch(GH_CRED, 'octo/app', { branch: 'feat/x', fromBranch: 'main' })).toEqual({ ref: 'refs/heads/feat/x', sha });
    expect((await listGitHubCommits(GH_CRED, 'octo/app', { branch: 'main' }))[0].sha).toBe('aaaaaaa');
  });

  it('covers pull request operations', async () => {
    const pr = {
      number: 12,
      title: 'Add feature',
      body: 'details',
      state: 'open',
      draft: false,
      merged_at: null,
      mergeable: true,
      head: { ref: 'feat/x' },
      base: { ref: 'main' },
      user: { login: 'octo' },
      html_url: 'https://github.com/octo/app/pull/12',
      updated_at: '2026-12-16T00:00:00Z',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/merge') && init?.method === 'PUT') return jsonRes({ merged: true, sha: 'b'.repeat(40), message: 'Pull Request successfully merged' });
        if (url.includes('/pulls/12') && init?.method === 'PATCH') return jsonRes({ ...pr, state: 'closed' });
        if (url.includes('/pulls/12')) return jsonRes(pr);
        if (url.includes('/pulls') && init?.method === 'POST') return jsonRes(pr, 201);
        if (url.includes('/pulls')) return jsonRes([pr]);
        throw new Error(`Unexpected: ${url}`);
      })
    );

    expect((await listGitHubPullRequests(GH_CRED, 'octo/app', { state: 'open' }))[0].number).toBe(12);
    expect((await getGitHubPullRequest(GH_CRED, 'octo/app', 12)).head).toBe('feat/x');
    expect((await createGitHubPullRequest(GH_CRED, 'octo/app', { title: 'Add feature', head: 'feat/x', base: 'main', body: 'details' })).title).toBe('Add feature');
    expect((await updateGitHubPullRequest(GH_CRED, 'octo/app', 12, { state: 'closed' })).state).toBe('closed');
    expect((await mergeGitHubPullRequest(GH_CRED, 'octo/app', 12, { mergeMethod: 'squash', commitTitle: 'feat: x', commitMessage: 'msg' })).merged).toBe(true);
  });

  it('covers issue operations and filters pull requests out of listGitHubIssues', async () => {
    const issue = {
      number: 7,
      title: 'Bug report',
      body: 'steps',
      state: 'open',
      labels: [{ name: 'bug' }],
      assignees: [{ login: 'octo' }],
      user: { login: 'reporter' },
      comments: 1,
      html_url: 'https://github.com/octo/app/issues/7',
      updated_at: '2026-12-16T00:00:00Z',
    };
    const prAsIssue = { ...issue, number: 8, pull_request: { url: 'https://api.github.com/repos/octo/app/pulls/8' } };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/comments') && init?.method === 'POST') return jsonRes({ id: 99, body: 'On it', user: { login: 'octo' }, html_url: 'https://github.com/octo/app/issues/7#issuecomment-99', created_at: '2026-12-16T00:00:00Z' }, 201);
        if (url.includes('/issues/7') && init?.method === 'PATCH') return jsonRes({ ...issue, state: 'closed' });
        if (url.includes('/issues/7')) return jsonRes(issue);
        if (url.includes('/issues') && init?.method === 'POST') return jsonRes(issue, 201);
        if (url.includes('/issues')) return jsonRes([issue, prAsIssue]);
        throw new Error(`Unexpected: ${url}`);
      })
    );

    const listed = await listGitHubIssues(GH_CRED, 'octo/app', { labels: ['bug'] });
    expect(listed).toHaveLength(1);
    expect(listed[0].number).toBe(7);
    expect((await getGitHubIssue(GH_CRED, 'octo/app', 7)).labels).toEqual(['bug']);
    expect((await createGitHubIssue(GH_CRED, 'octo/app', { title: 'Bug report', labels: ['bug'], assignees: ['octo'] })).assignees).toEqual(['octo']);
    expect((await updateGitHubIssue(GH_CRED, 'octo/app', 7, { state: 'closed', stateReason: 'completed' })).state).toBe('closed');
    expect((await commentGitHubIssue(GH_CRED, 'octo/app', 7, 'On it')).id).toBe(99);
  });

  it('covers workflow and Actions operations including 204 dispatch responses', async () => {
    const run = {
      id: 500,
      name: 'CI',
      workflow_id: 10,
      head_branch: 'main',
      event: 'workflow_dispatch',
      status: 'completed',
      conclusion: 'success',
      head_sha: 'c'.repeat(40),
      run_number: 42,
      html_url: 'https://github.com/octo/app/actions/runs/500',
      updated_at: '2026-12-16T00:00:00Z',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/dispatches') && init?.method === 'POST') return new Response(null, { status: 204 });
        if (url.includes('/rerun-failed-jobs') && init?.method === 'POST') return new Response(null, { status: 201 });
        if (url.includes('/cancel') && init?.method === 'POST') return new Response(null, { status: 202 });
        if (url.endsWith('/actions/runs/500')) return jsonRes(run);
        if (url.includes('/actions/workflows/ci.yml/runs')) return jsonRes({ workflow_runs: [run] });
        if (url.includes('/actions/workflows')) return jsonRes({ workflows: [{ id: 10, name: 'CI', path: '.github/workflows/ci.yml', state: 'active', html_url: 'https://github.com/octo/app/actions/workflows/ci.yml' }] });
        throw new Error(`Unexpected: ${url}`);
      })
    );

    expect((await listGitHubWorkflows(GH_CRED, 'octo/app'))[0].name).toBe('CI');
    expect((await listGitHubWorkflowRuns(GH_CRED, 'octo/app', { workflowId: 'ci.yml', status: 'completed' }))[0].id).toBe(500);
    expect((await getGitHubWorkflowRun(GH_CRED, 'octo/app', 500)).conclusion).toBe('success');
    expect(await dispatchGitHubWorkflow(GH_CRED, 'octo/app', 'ci.yml', { ref: 'main', inputs: { mode: 'fast' } })).toEqual({ dispatched: true, workflowId: 'ci.yml', ref: 'main' });
    expect(await rerunGitHubWorkflow(GH_CRED, 'octo/app', 500, true)).toEqual({ requested: true, runId: 500, failedOnly: true });
    expect(await cancelGitHubWorkflowRun(GH_CRED, 'octo/app', 500)).toEqual({ cancelRequested: true, runId: 500 });
  });

  it('maps upstream errors to closed codes without leaking raw provider messages', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonRes({ message: 'SECRET_UPSTREAM_DETAIL' }, 422))
    );
    await expect(getGitHubRepository(GH_CRED, 'octo/app')).rejects.toMatchObject({
      code: 'github-api-422',
      httpStatus: 422,
    });

    vi.stubGlobal('fetch', vi.fn(async () => new Response('x'.repeat(2_100_000), { status: 200 })));
    await expect(getGitHubRepository(GH_CRED, 'octo/app')).rejects.toBeInstanceOf(GitHubApiError);
  });

  it('rejects empty update payloads and unsafe workflow inputs', async () => {
    await expect(updateGitHubRepository(GH_CRED, 'octo/app', {})).rejects.toMatchObject({ code: 'invalid-input' });
    await expect(updateGitHubPullRequest(GH_CRED, 'octo/app', 1, {})).rejects.toMatchObject({ code: 'invalid-input' });
    await expect(updateGitHubIssue(GH_CRED, 'octo/app', 1, {})).rejects.toMatchObject({ code: 'invalid-input' });
    await expect(dispatchGitHubWorkflow(GH_CRED, 'octo/app', 'ci.yml', { ref: 'main', inputs: { 'bad key!': 'v' } })).rejects.toMatchObject({ code: 'invalid-input' });
  });
});

describe('/api/connectors/github/operations route contract', () => {
  beforeEach(() => {
    resetRateLimits();
    stubEnv();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('enforces authentication (401), CSRF on POST (403), and body limit (413)', async () => {
    const unauth = await operationsGet(
      new NextRequest('http://localhost/api/connectors/github/operations?operation=list_repositories')
    );
    expect(unauth.status).toBe(401);

    installFetch(() => jsonRes([]));
    const csrf = await operationsPost(
      postReq(
        { action: 'create_issue', repo: 'octo/app', title: 'Hi' },
        '10.8.1.1',
        { Cookie: `sb-example-auth-token=${TEST_ACCESS_TOKEN}`, Origin: 'https://evil.example' }
      )
    );
    expect(csrf.status).toBe(403);
    expect((await csrf.json()).error).toBe('csrf-origin-mismatch');

    const tooLarge = await operationsPost(
      postReq({ action: 'create_issue' }, '10.8.1.2', { 'content-length': String(2 * 1024 * 1024) })
    );
    expect(tooLarge.status).toBe(413);
  });

  it('returns honest 503 unconfigured, 409 not-connected, and 409 insufficient-scope states', async () => {
    vi.stubEnv('GITHUB_CLIENT_SECRET', '');
    installFetch(() => jsonRes([]));
    const unconf = await operationsGet(getReq('operation=list_repositories', '10.8.2.1'));
    expect(unconf.status).toBe(503);

    vi.stubEnv('GITHUB_CLIENT_SECRET', 'test-gh-secret');
    installFetch(() => jsonRes([]), []);
    const disconnected = await operationsGet(getReq('operation=list_repositories', '10.8.2.2'));
    expect(disconnected.status).toBe(409);
    expect((await disconnected.json()).error).toBe('github-not-connected');

    installFetch(() => jsonRes([]), [connectorRow('read:user,user:email')]);
    const idOnly = await operationsGet(getReq('operation=list_repositories', '10.8.2.3'));
    expect(idOnly.status).toBe(409);
    const idOnlyBody = await idOnly.json();
    expect(idOnlyBody.error).toBe('insufficient-github-scope');
    expect(idOnlyBody.missingScopes).toEqual(['repo']);
    expect(idOnlyBody.reconnectUrl).toBe('/api/connectors/github/connect?suite=1');

    installFetch(() => jsonRes([]), [connectorRow('read:user,user:email,repo')]);
    const missingWorkflow = await operationsPost(
      postReq({ action: 'dispatch_workflow', repo: 'octo/app', workflowId: 'ci.yml', ref: 'main' }, '10.8.2.4')
    );
    expect(missingWorkflow.status).toBe(409);
    expect((await missingWorkflow.json()).missingScopes).toEqual(['workflow']);
  });

  it('rejects invalid operations/actions and requires confirm:true for PR merge', async () => {
    installFetch(() => jsonRes({}));
    const badOp = await operationsGet(getReq('operation=delete_repository', '10.8.3.1'));
    expect(badOp.status).toBe(400);

    const badAction = await operationsPost(postReq({ action: 'delete_repository' }, '10.8.3.2'));
    expect(badAction.status).toBe(400);

    const noConfirm = await operationsPost(
      postReq({ action: 'merge_pull_request', repo: 'octo/app', pullNumber: 3 }, '10.8.3.3')
    );
    expect(noConfirm.status).toBe(400);
    expect((await noConfirm.json()).error).toBe('confirmation-required');
  });

  it('executes authorized GET and POST operations without leaking credentials', async () => {
    const calls = installFetch((url, init) => {
      if (url.includes('/user/repos')) return jsonRes([{ full_name: 'octo/app', name: 'app', owner: { login: 'octo' }, html_url: 'https://github.com/octo/app' }]);
      if (url.includes('/pulls/4/merge') && init?.method === 'PUT') return jsonRes({ merged: true, sha: 'd'.repeat(40), message: 'Merged' });
      if (url.includes('/issues') && init?.method === 'POST') return jsonRes({ number: 5, title: 'Need docs', state: 'open', labels: [], assignees: [], comments: 0, html_url: 'https://github.com/octo/app/issues/5' }, 201);
      if (url.includes('/dispatches') && init?.method === 'POST') return new Response(null, { status: 204 });
      return jsonRes({});
    });

    const listRes = await operationsGet(getReq('operation=list_repositories&perPage=5', '10.8.4.1'));
    expect(listRes.status).toBe(200);
    expect(listRes.headers.get('cache-control')).toBe('private, no-store');
    const listText = await listRes.text();
    expect(listText).toContain('octo/app');
    expect(listText).not.toContain(GH_CRED);

    const issueRes = await operationsPost(
      postReq({ action: 'create_issue', repo: 'octo/app', title: 'Need docs' }, '10.8.4.2')
    );
    expect(issueRes.status).toBe(200);
    expect((await issueRes.json()).issue.number).toBe(5);

    const mergeRes = await operationsPost(
      postReq(
        { action: 'merge_pull_request', repo: 'octo/app', pullNumber: 4, mergeMethod: 'squash', confirm: true },
        '10.8.4.3'
      )
    );
    expect(mergeRes.status).toBe(200);
    expect((await mergeRes.json()).merge.merged).toBe(true);

    const dispatchRes = await operationsPost(
      postReq({ action: 'dispatch_workflow', repo: 'octo/app', workflowId: 'ci.yml', ref: 'main' }, '10.8.4.4')
    );
    expect(dispatchRes.status).toBe(200);
    expect((await dispatchRes.json()).workflow.dispatched).toBe(true);
    expect(calls.some((c) => c.url.includes('/dispatches'))).toBe(true);
  });
});
