import { readResponseTextWithLimit } from '@/lib/boundedResponse';
import { observeConnectorOperation } from '@/lib/connectorMetrics';

const GITHUB_API_BASE = 'https://api.github.com';
const GITHUB_API_VERSION = '2022-11-28';
const UPSTREAM_TIMEOUT_MS = 10_000;
const MAX_UPSTREAM_JSON_BYTES = 2_000_000;

const REPO_SLUG_RE = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;
const REPO_NAME_RE = /^[A-Za-z0-9._-]{1,100}$/;
const USERNAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const WORKFLOW_FILE_RE = /^[A-Za-z0-9._-]{1,120}\.ya?ml$/i;
const WORKFLOW_INPUT_KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;
const UNSAFE_REF_RE = /[\s~^:?*[\\]|\.\.|\/\/|@\{|\x00-\x1f\x7f/;

export type GitHubErrorCode =
  | 'invalid-repo-param'
  | 'invalid-repo-name'
  | 'invalid-ref'
  | 'invalid-number'
  | 'invalid-workflow-id'
  | 'invalid-input'
  | 'github-api-401'
  | 'github-api-403'
  | 'github-api-404'
  | 'github-api-409'
  | 'github-api-422'
  | 'github-api-429'
  | 'github-api-error'
  | 'github-api-unavailable'
  | 'upstream-response-too-large';

export class GitHubApiError extends Error {
  readonly code: GitHubErrorCode;
  readonly httpStatus: number;

  constructor(code: GitHubErrorCode, httpStatus: number) {
    super(code);
    this.name = 'GitHubApiError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export interface GitHubRepoSummary {
  fullName: string;
  name: string;
  owner: string;
  description: string;
  private: boolean;
  defaultBranch: string;
  url: string | null;
  language: string | null;
  openIssuesCount: number;
  stargazersCount: number;
  archived: boolean;
  updatedAt: string | null;
}

export interface GitHubBranchSummary {
  name: string;
  sha: string;
  protected: boolean;
}

export interface GitHubCommitSummary {
  sha: string;
  message: string;
  author: string;
  date: string | null;
  url: string | null;
}

export interface GitHubPullRequestSummary {
  number: number;
  title: string;
  body: string;
  state: string;
  draft: boolean;
  merged: boolean;
  mergeable: boolean | null;
  head: string;
  base: string;
  author: string | null;
  url: string | null;
  updatedAt: string | null;
}

export interface GitHubMergeResult {
  merged: boolean;
  sha: string | null;
  message: string;
}

export interface GitHubIssueSummary {
  number: number;
  title: string;
  body: string;
  state: string;
  labels: string[];
  assignees: string[];
  author: string | null;
  comments: number;
  url: string | null;
  updatedAt: string | null;
}

export interface GitHubCommentSummary {
  id: number | null;
  body: string;
  author: string | null;
  url: string | null;
  createdAt: string | null;
}

export interface GitHubWorkflowSummary {
  id: number;
  name: string;
  path: string;
  state: string;
  url: string | null;
}

export interface GitHubWorkflowRunSummary {
  id: number;
  name: string;
  workflowId: number | null;
  branch: string | null;
  event: string | null;
  status: string;
  conclusion: string | null;
  sha: string;
  runNumber: number | null;
  url: string | null;
  updatedAt: string | null;
}

export function isValidRepoFullName(repo: string): boolean {
  if (!REPO_SLUG_RE.test(repo)) return false;
  const [owner, name] = repo.split('/');
  return (
    Boolean(owner) &&
    Boolean(name) &&
    owner !== '.' &&
    owner !== '..' &&
    name !== '.' &&
    name !== '..'
  );
}

export function isValidRepoName(name: string): boolean {
  return REPO_NAME_RE.test(name) && name !== '.' && name !== '..' && !name.endsWith('.git');
}

export function isValidGitHubRef(ref: string): boolean {
  if (!ref || ref.length > 200) return false;
  if (ref.startsWith('/') || ref.endsWith('/') || ref.endsWith('.') || ref.endsWith('.lock')) {
    return false;
  }
  return !UNSAFE_REF_RE.test(ref);
}

export function isValidPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function isValidWorkflowId(workflowId: string | number): boolean {
  if (typeof workflowId === 'number') return isValidPositiveInt(workflowId);
  const trimmed = workflowId.trim();
  if (/^\d{1,20}$/.test(trimmed)) return Number(trimmed) > 0;
  return WORKFLOW_FILE_RE.test(trimmed);
}

function safeGitHubUrl(value: unknown): string | null {
  return typeof value === 'string' && value.startsWith('https://github.com/') ? value : null;
}

function boundPerPage(value: unknown, fallback = 20): number {
  const n = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(Math.floor(n), 50));
}

const SAFE_PATH_SEGMENT_RE = /^[A-Za-z0-9._-]+$/;

function parseRepoParts(repo: string): { owner: string; name: string } {
  if (!isValidRepoFullName(repo)) {
    throw new GitHubApiError('invalid-repo-param', 400);
  }
  const [owner, name] = repo.split('/');
  if (!SAFE_PATH_SEGMENT_RE.test(owner) || !SAFE_PATH_SEGMENT_RE.test(name)) {
    throw new GitHubApiError('invalid-repo-param', 400);
  }
  return { owner, name };
}

function encodeSafeRefSegments(ref: string): string {
  const segments = ref.split('/');
  if (segments.length === 0) throw new GitHubApiError('invalid-ref', 400);
  return segments
    .map((segment) => {
      if (!segment || segment === '.' || segment === '..') {
        throw new GitHubApiError('invalid-ref', 400);
      }
      return encodeURIComponent(segment);
    })
    .join('/');
}

type GitHubEndpoint =
  | { kind: 'user_repos' }
  | { kind: 'repo'; owner: string; name: string }
  | { kind: 'branches'; owner: string; name: string }
  | { kind: 'git_ref_head'; owner: string; name: string; ref: string }
  | { kind: 'git_refs'; owner: string; name: string }
  | { kind: 'commits'; owner: string; name: string }
  | { kind: 'pulls'; owner: string; name: string }
  | { kind: 'pull'; owner: string; name: string; number: number }
  | { kind: 'pull_merge'; owner: string; name: string; number: number }
  | { kind: 'issues'; owner: string; name: string }
  | { kind: 'issue'; owner: string; name: string; number: number }
  | { kind: 'issue_comments'; owner: string; name: string; number: number }
  | { kind: 'workflows'; owner: string; name: string }
  | { kind: 'workflow_runs'; owner: string; name: string; workflowId?: string }
  | { kind: 'workflow_run'; owner: string; name: string; runId: number }
  | { kind: 'workflow_dispatch'; owner: string; name: string; workflowId: string }
  | { kind: 'workflow_rerun'; owner: string; name: string; runId: number; failedOnly: boolean }
  | { kind: 'workflow_cancel'; owner: string; name: string; runId: number };

const SAFE_GITHUB_PATH_RE =
  /^\/(?:user\/repos|repos\/[A-Za-z0-9._-]{1,100}\/[A-Za-z0-9._-]{1,100}(?:\/(?:branches|commits|pulls(?:\/\d+(?:\/merge)?)?|issues(?:\/\d+(?:\/comments)?)?|git\/refs|git\/ref\/heads\/[A-Za-z0-9._%/-]{1,400}|actions\/(?:workflows(?:\/(?:\d+|[A-Za-z0-9._-]{1,120}\.ya?ml)(?:\/(?:runs|dispatches))?)?|runs(?:\/\d+(?:\/(?:rerun|rerun-failed-jobs|cancel))?)?)))?)$/;

function buildGitHubApiUrl(
  endpoint: GitHubEndpoint,
  query?: Record<string, string | number | undefined>
): URL {
  const url = new URL(GITHUB_API_BASE);
  if (endpoint.kind === 'user_repos') {
    url.pathname = '/user/repos';
  } else {
    const owner = encodeURIComponent(endpoint.owner);
    const name = encodeURIComponent(endpoint.name);
    switch (endpoint.kind) {
      case 'repo':
        url.pathname = `/repos/${owner}/${name}`;
        break;
      case 'branches':
        url.pathname = `/repos/${owner}/${name}/branches`;
        break;
      case 'git_ref_head':
        url.pathname = `/repos/${owner}/${name}/git/ref/heads/${encodeSafeRefSegments(endpoint.ref)}`;
        break;
      case 'git_refs':
        url.pathname = `/repos/${owner}/${name}/git/refs`;
        break;
      case 'commits':
        url.pathname = `/repos/${owner}/${name}/commits`;
        break;
      case 'pulls':
        url.pathname = `/repos/${owner}/${name}/pulls`;
        break;
      case 'pull':
        url.pathname = `/repos/${owner}/${name}/pulls/${Math.trunc(endpoint.number)}`;
        break;
      case 'pull_merge':
        url.pathname = `/repos/${owner}/${name}/pulls/${Math.trunc(endpoint.number)}/merge`;
        break;
      case 'issues':
        url.pathname = `/repos/${owner}/${name}/issues`;
        break;
      case 'issue':
        url.pathname = `/repos/${owner}/${name}/issues/${Math.trunc(endpoint.number)}`;
        break;
      case 'issue_comments':
        url.pathname = `/repos/${owner}/${name}/issues/${Math.trunc(endpoint.number)}/comments`;
        break;
      case 'workflows':
        url.pathname = `/repos/${owner}/${name}/actions/workflows`;
        break;
      case 'workflow_runs':
        url.pathname = endpoint.workflowId
          ? `/repos/${owner}/${name}/actions/workflows/${encodeURIComponent(endpoint.workflowId)}/runs`
          : `/repos/${owner}/${name}/actions/runs`;
        break;
      case 'workflow_run':
        url.pathname = `/repos/${owner}/${name}/actions/runs/${Math.trunc(endpoint.runId)}`;
        break;
      case 'workflow_dispatch':
        url.pathname = `/repos/${owner}/${name}/actions/workflows/${encodeURIComponent(endpoint.workflowId)}/dispatches`;
        break;
      case 'workflow_rerun':
        url.pathname = endpoint.failedOnly
          ? `/repos/${owner}/${name}/actions/runs/${Math.trunc(endpoint.runId)}/rerun-failed-jobs`
          : `/repos/${owner}/${name}/actions/runs/${Math.trunc(endpoint.runId)}/rerun`;
        break;
      case 'workflow_cancel':
        url.pathname = `/repos/${owner}/${name}/actions/runs/${Math.trunc(endpoint.runId)}/cancel`;
        break;
    }
  }

  if (
    url.origin !== GITHUB_API_BASE ||
    url.protocol !== 'https:' ||
    url.hostname !== 'api.github.com' ||
    url.username ||
    url.password ||
    url.hash ||
    url.pathname.includes('..') ||
    url.pathname.includes('//') ||
    /%(?:2e|2f|5c)/i.test(url.pathname) ||
    !SAFE_GITHUB_PATH_RE.test(url.pathname)
  ) {
    throw new GitHubApiError('invalid-input', 400);
  }

  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) {
        url.searchParams.set(key, String(value));
      }
    }
  }

  return url;
}

function requireValidRef(ref: string): string {
  const trimmed = ref.trim();
  if (!isValidGitHubRef(trimmed)) {
    throw new GitHubApiError('invalid-ref', 400);
  }
  return trimmed;
}

function requirePositiveInt(value: number): number {
  if (!isValidPositiveInt(value)) {
    throw new GitHubApiError('invalid-number', 400);
  }
  return value;
}

function requireWorkflowId(workflowId: string | number): string {
  if (!isValidWorkflowId(workflowId)) {
    throw new GitHubApiError('invalid-workflow-id', 400);
  }
  return String(workflowId).trim();
}

function requireBoundedString(value: string, maxLen: number, allowEmpty = false): string {
  if (typeof value !== 'string') throw new GitHubApiError('invalid-input', 400);
  const trimmed = value.trim();
  if (!allowEmpty && trimmed.length === 0) throw new GitHubApiError('invalid-input', 400);
  if (trimmed.length > maxLen) throw new GitHubApiError('invalid-input', 400);
  return trimmed;
}

function sanitizeLabels(labels?: string[]): string[] | undefined {
  if (labels === undefined) return undefined;
  if (!Array.isArray(labels) || labels.length > 20) {
    throw new GitHubApiError('invalid-input', 400);
  }
  return labels.map((label) => requireBoundedString(String(label), 50));
}

function sanitizeAssignees(assignees?: string[]): string[] | undefined {
  if (assignees === undefined) return undefined;
  if (!Array.isArray(assignees) || assignees.length > 10) {
    throw new GitHubApiError('invalid-input', 400);
  }
  return assignees.map((assignee) => {
    const trimmed = String(assignee).trim();
    if (!USERNAME_RE.test(trimmed)) throw new GitHubApiError('invalid-input', 400);
    return trimmed;
  });
}

function sanitizeWorkflowInputs(inputs?: Record<string, string>): Record<string, string> | undefined {
  if (inputs === undefined) return undefined;
  if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) {
    throw new GitHubApiError('invalid-input', 400);
  }
  const entries = Object.entries(inputs);
  if (entries.length > 10) throw new GitHubApiError('invalid-input', 400);
  const result: Record<string, string> = {};
  for (const [key, val] of entries) {
    if (!WORKFLOW_INPUT_KEY_RE.test(key) || typeof val !== 'string' || val.length > 1000) {
      throw new GitHubApiError('invalid-input', 400);
    }
    result[key] = val;
  }
  return result;
}

function mapUpstreamStatus(status: number): GitHubApiError {
  if (status === 401) return new GitHubApiError('github-api-401', 401);
  if (status === 403) return new GitHubApiError('github-api-403', 403);
  if (status === 404) return new GitHubApiError('github-api-404', 404);
  if (status === 409) return new GitHubApiError('github-api-409', 409);
  if (status === 422) return new GitHubApiError('github-api-422', 422);
  if (status === 429) return new GitHubApiError('github-api-429', 429);
  return new GitHubApiError('github-api-error', 502);
}

async function githubRequest<T>(params: {
  endpoint: GitHubEndpoint;
  query?: Record<string, string | number | undefined>;
  accessToken: string;
  operation: 'read' | 'write';
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT';
  body?: unknown;
  allowNoContent?: boolean;
}): Promise<T> {
  const url = buildGitHubApiUrl(params.endpoint, params.query);
  return observeConnectorOperation('github', params.operation, async () => {
    let res: Response;
    try {
      res = await fetch(url.toString(), {
        method: params.method || 'GET',
        headers: {
          Authorization: `Bearer ${params.accessToken}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': GITHUB_API_VERSION,
          'User-Agent': 'celasay-workspace',
          ...(params.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(params.body !== undefined ? { body: JSON.stringify(params.body) } : {}),
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
    } catch (error) {
      if (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw error;
      }
      throw new GitHubApiError('github-api-unavailable', 502);
    }

    if (!res.ok) {
      throw mapUpstreamStatus(res.status);
    }

    if (params.allowNoContent && (res.status === 204 || res.status === 202)) {
      return undefined as T;
    }

    let raw: string;
    try {
      raw = await readResponseTextWithLimit(res, MAX_UPSTREAM_JSON_BYTES);
    } catch (error) {
      if (error instanceof Error && error.message === 'upstream-response-too-large') {
        throw new GitHubApiError('upstream-response-too-large', 502);
      }
      throw new GitHubApiError('github-api-unavailable', 502);
    }

    if (!raw.trim()) return undefined as T;
    try {
      return JSON.parse(raw) as T;
    } catch {
      throw new GitHubApiError('github-api-unavailable', 502);
    }
  });
}

function mapRepo(raw: Record<string, unknown>): GitHubRepoSummary {
  const owner = (raw.owner || {}) as Record<string, unknown>;
  return {
    fullName: String(raw.full_name || ''),
    name: String(raw.name || ''),
    owner: String(owner.login || ''),
    description: String(raw.description || '').slice(0, 350),
    private: Boolean(raw.private),
    defaultBranch: String(raw.default_branch || 'main'),
    url: safeGitHubUrl(raw.html_url),
    language: typeof raw.language === 'string' ? raw.language : null,
    openIssuesCount: typeof raw.open_issues_count === 'number' ? raw.open_issues_count : 0,
    stargazersCount: typeof raw.stargazers_count === 'number' ? raw.stargazers_count : 0,
    archived: Boolean(raw.archived),
    updatedAt: typeof raw.updated_at === 'string' ? raw.updated_at : null,
  };
}

function mapPullRequest(raw: Record<string, unknown>): GitHubPullRequestSummary {
  const head = (raw.head || {}) as Record<string, unknown>;
  const base = (raw.base || {}) as Record<string, unknown>;
  const user = (raw.user || {}) as Record<string, unknown>;
  return {
    number: typeof raw.number === 'number' ? raw.number : 0,
    title: String(raw.title || '').slice(0, 256),
    body: String(raw.body || '').slice(0, 4000),
    state: String(raw.state || 'open'),
    draft: Boolean(raw.draft),
    merged: Boolean(raw.merged || raw.merged_at),
    mergeable: typeof raw.mergeable === 'boolean' ? raw.mergeable : null,
    head: String(head.ref || ''),
    base: String(base.ref || ''),
    author: typeof user.login === 'string' ? user.login : null,
    url: safeGitHubUrl(raw.html_url),
    updatedAt: typeof raw.updated_at === 'string' ? raw.updated_at : null,
  };
}

function mapIssue(raw: Record<string, unknown>): GitHubIssueSummary {
  const user = (raw.user || {}) as Record<string, unknown>;
  const labels = Array.isArray(raw.labels)
    ? raw.labels
        .map((label) =>
          typeof label === 'string'
            ? label
            : label && typeof label === 'object' && 'name' in label
              ? String((label as { name?: unknown }).name || '')
              : ''
        )
        .filter(Boolean)
    : [];
  const assignees = Array.isArray(raw.assignees)
    ? raw.assignees
        .map((person) =>
          person && typeof person === 'object' && 'login' in person
            ? String((person as { login?: unknown }).login || '')
            : ''
        )
        .filter(Boolean)
    : [];
  return {
    number: typeof raw.number === 'number' ? raw.number : 0,
    title: String(raw.title || '').slice(0, 256),
    body: String(raw.body || '').slice(0, 4000),
    state: String(raw.state || 'open'),
    labels,
    assignees,
    author: typeof user.login === 'string' ? user.login : null,
    comments: typeof raw.comments === 'number' ? raw.comments : 0,
    url: safeGitHubUrl(raw.html_url),
    updatedAt: typeof raw.updated_at === 'string' ? raw.updated_at : null,
  };
}

function mapWorkflowRun(raw: Record<string, unknown>): GitHubWorkflowRunSummary {
  return {
    id: typeof raw.id === 'number' ? raw.id : 0,
    name: String(raw.name || 'Workflow').slice(0, 200),
    workflowId: typeof raw.workflow_id === 'number' ? raw.workflow_id : null,
    branch: typeof raw.head_branch === 'string' ? raw.head_branch : null,
    event: typeof raw.event === 'string' ? raw.event : null,
    status: String(raw.status || 'unknown'),
    conclusion: typeof raw.conclusion === 'string' ? raw.conclusion : null,
    sha: String(raw.head_sha || '').slice(0, 40),
    runNumber: typeof raw.run_number === 'number' ? raw.run_number : null,
    url: safeGitHubUrl(raw.html_url),
    updatedAt: typeof raw.updated_at === 'string' ? raw.updated_at : null,
  };
}

// ---------- Repository Management ----------

export async function listGitHubRepositories(
  accessToken: string,
  params?: { perPage?: number; sort?: 'updated' | 'created' | 'pushed' | 'full_name'; visibility?: 'all' | 'public' | 'private' }
): Promise<GitHubRepoSummary[]> {
  const perPage = boundPerPage(params?.perPage, 20);
  const sort = params?.sort && ['updated', 'created', 'pushed', 'full_name'].includes(params.sort)
    ? params.sort
    : 'updated';
  const visibility = params?.visibility && ['all', 'public', 'private'].includes(params.visibility)
    ? params.visibility
    : 'all';
  const data = await githubRequest<unknown[]>({
    endpoint: { kind: 'user_repos' },
    query: { per_page: perPage, sort, visibility },
    accessToken,
    operation: 'read',
  });
  return Array.isArray(data)
    ? data.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')).map(mapRepo)
    : [];
}

export async function getGitHubRepository(
  accessToken: string,
  repo: string
): Promise<GitHubRepoSummary> {
  const { owner, name } = parseRepoParts(repo);
  const data = await githubRequest<Record<string, unknown>>({
    endpoint: { kind: 'repo', owner, name },
    accessToken,
    operation: 'read',
  });
  return mapRepo(data);
}

export async function createGitHubRepository(
  accessToken: string,
  input: { name: string; description?: string; isPrivate?: boolean; autoInit?: boolean }
): Promise<GitHubRepoSummary> {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!isValidRepoName(name)) throw new GitHubApiError('invalid-repo-name', 400);
  const description = input.description !== undefined
    ? requireBoundedString(input.description, 350, true)
    : undefined;
  const data = await githubRequest<Record<string, unknown>>({
    endpoint: { kind: 'user_repos' },
    accessToken,
    operation: 'write',
    method: 'POST',
    body: {
      name,
      ...(description !== undefined ? { description } : {}),
      private: input.isPrivate !== false,
      auto_init: Boolean(input.autoInit),
    },
  });
  return mapRepo(data);
}

export async function updateGitHubRepository(
  accessToken: string,
  repo: string,
  input: {
    description?: string;
    isPrivate?: boolean;
    defaultBranch?: string;
    hasIssues?: boolean;
    archived?: boolean;
  }
): Promise<GitHubRepoSummary> {
  const { owner, name } = parseRepoParts(repo);
  const body: Record<string, unknown> = {};
  if (input.description !== undefined) body.description = requireBoundedString(input.description, 350, true);
  if (typeof input.isPrivate === 'boolean') body.private = input.isPrivate;
  if (input.defaultBranch !== undefined) body.default_branch = requireValidRef(input.defaultBranch);
  if (typeof input.hasIssues === 'boolean') body.has_issues = input.hasIssues;
  if (typeof input.archived === 'boolean') body.archived = input.archived;
  if (Object.keys(body).length === 0) throw new GitHubApiError('invalid-input', 400);
  const data = await githubRequest<Record<string, unknown>>({
    endpoint: { kind: 'repo', owner, name },
    accessToken,
    operation: 'write',
    method: 'PATCH',
    body,
  });
  return mapRepo(data);
}

export async function listGitHubBranches(
  accessToken: string,
  repo: string,
  perPage?: number
): Promise<GitHubBranchSummary[]> {
  const { owner, name } = parseRepoParts(repo);
  const data = await githubRequest<unknown[]>({
    endpoint: { kind: 'branches', owner, name },
    query: { per_page: boundPerPage(perPage, 30) },
    accessToken,
    operation: 'read',
  });
  return Array.isArray(data)
    ? data
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((b) => {
          const commit = (b.commit || {}) as Record<string, unknown>;
          return {
            name: String(b.name || ''),
            sha: String(commit.sha || '').slice(0, 40),
            protected: Boolean(b.protected),
          };
        })
    : [];
}

export async function createGitHubBranch(
  accessToken: string,
  repo: string,
  input: { branch: string; fromBranch: string }
): Promise<{ ref: string; sha: string }> {
  const { owner, name } = parseRepoParts(repo);
  const branch = requireValidRef(input.branch);
  const fromBranch = requireValidRef(input.fromBranch);
  const baseRef = await githubRequest<{ object?: { sha?: string } }>({
    endpoint: { kind: 'git_ref_head', owner, name, ref: fromBranch },
    accessToken,
    operation: 'read',
  });
  const sha = typeof baseRef?.object?.sha === 'string' ? baseRef.object.sha : '';
  if (!/^[0-9a-f]{40}$/i.test(sha)) {
    throw new GitHubApiError('github-api-404', 404);
  }
  const created = await githubRequest<{ ref?: string; object?: { sha?: string } }>({
    endpoint: { kind: 'git_refs', owner, name },
    accessToken,
    operation: 'write',
    method: 'POST',
    body: { ref: `refs/heads/${branch}`, sha },
  });
  return {
    ref: String(created?.ref || `refs/heads/${branch}`),
    sha: String(created?.object?.sha || sha),
  };
}

export async function listGitHubCommits(
  accessToken: string,
  repo: string,
  params?: { branch?: string; perPage?: number }
): Promise<GitHubCommitSummary[]> {
  const { owner, name } = parseRepoParts(repo);
  const data = await githubRequest<unknown[]>({
    endpoint: { kind: 'commits', owner, name },
    query: {
      per_page: boundPerPage(params?.perPage, 20),
      sha: params?.branch ? requireValidRef(params.branch) : undefined,
    },
    accessToken,
    operation: 'read',
  });
  return Array.isArray(data)
    ? data
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((c) => {
          const commit = (c.commit || {}) as Record<string, unknown>;
          const author = (commit.author || {}) as Record<string, unknown>;
          return {
            sha: String(c.sha || '').slice(0, 7),
            message: String(commit.message || '').slice(0, 500),
            author: String(author.name || 'Developer'),
            date: typeof author.date === 'string' ? author.date : null,
            url: safeGitHubUrl(c.html_url),
          };
        })
    : [];
}

// ---------- Pull Requests ----------

export async function listGitHubPullRequests(
  accessToken: string,
  repo: string,
  params?: { state?: 'open' | 'closed' | 'all'; perPage?: number }
): Promise<GitHubPullRequestSummary[]> {
  const { owner, name } = parseRepoParts(repo);
  const state = params?.state && ['open', 'closed', 'all'].includes(params.state)
    ? params.state
    : 'open';
  const data = await githubRequest<unknown[]>({
    endpoint: { kind: 'pulls', owner, name },
    query: { state, per_page: boundPerPage(params?.perPage, 20) },
    accessToken,
    operation: 'read',
  });
  return Array.isArray(data)
    ? data.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')).map(mapPullRequest)
    : [];
}

export async function getGitHubPullRequest(
  accessToken: string,
  repo: string,
  pullNumber: number
): Promise<GitHubPullRequestSummary> {
  const { owner, name } = parseRepoParts(repo);
  const num = requirePositiveInt(pullNumber);
  const data = await githubRequest<Record<string, unknown>>({
    endpoint: { kind: 'pull', owner, name, number: num },
    accessToken,
    operation: 'read',
  });
  return mapPullRequest(data);
}

export async function createGitHubPullRequest(
  accessToken: string,
  repo: string,
  input: { title: string; head: string; base: string; body?: string; draft?: boolean }
): Promise<GitHubPullRequestSummary> {
  const { owner, name } = parseRepoParts(repo);
  const title = requireBoundedString(input.title, 256);
  const head = requireValidRef(input.head);
  const base = requireValidRef(input.base);
  const body = input.body !== undefined ? requireBoundedString(input.body, 16_000, true) : '';
  const data = await githubRequest<Record<string, unknown>>({
    endpoint: { kind: 'pulls', owner, name },
    accessToken,
    operation: 'write',
    method: 'POST',
    body: { title, head, base, body, draft: Boolean(input.draft) },
  });
  return mapPullRequest(data);
}

export async function updateGitHubPullRequest(
  accessToken: string,
  repo: string,
  pullNumber: number,
  input: { title?: string; body?: string; state?: 'open' | 'closed'; base?: string }
): Promise<GitHubPullRequestSummary> {
  const { owner, name } = parseRepoParts(repo);
  const num = requirePositiveInt(pullNumber);
  const body: Record<string, unknown> = {};
  if (input.title !== undefined) body.title = requireBoundedString(input.title, 256);
  if (input.body !== undefined) body.body = requireBoundedString(input.body, 16_000, true);
  if (input.state !== undefined) {
    if (input.state !== 'open' && input.state !== 'closed') {
      throw new GitHubApiError('invalid-input', 400);
    }
    body.state = input.state;
  }
  if (input.base !== undefined) body.base = requireValidRef(input.base);
  if (Object.keys(body).length === 0) throw new GitHubApiError('invalid-input', 400);
  const data = await githubRequest<Record<string, unknown>>({
    endpoint: { kind: 'pull', owner, name, number: num },
    accessToken,
    operation: 'write',
    method: 'PATCH',
    body,
  });
  return mapPullRequest(data);
}

export async function mergeGitHubPullRequest(
  accessToken: string,
  repo: string,
  pullNumber: number,
  input?: { commitTitle?: string; commitMessage?: string; mergeMethod?: 'merge' | 'squash' | 'rebase' }
): Promise<GitHubMergeResult> {
  const { owner, name } = parseRepoParts(repo);
  const num = requirePositiveInt(pullNumber);
  const mergeMethod = input?.mergeMethod ?? 'squash';
  if (!['merge', 'squash', 'rebase'].includes(mergeMethod)) {
    throw new GitHubApiError('invalid-input', 400);
  }
  const body: Record<string, unknown> = { merge_method: mergeMethod };
  if (input?.commitTitle !== undefined) {
    body.commit_title = requireBoundedString(input.commitTitle, 256, true);
  }
  if (input?.commitMessage !== undefined) {
    body.commit_message = requireBoundedString(input.commitMessage, 4000, true);
  }
  const data = await githubRequest<{ merged?: boolean; sha?: string; message?: string }>({
    endpoint: { kind: 'pull_merge', owner, name, number: num },
    accessToken,
    operation: 'write',
    method: 'PUT',
    body,
  });
  return {
    merged: Boolean(data?.merged),
    sha: typeof data?.sha === 'string' ? data.sha : null,
    message: String(data?.message || ''),
  };
}

// ---------- Issues ----------

export async function listGitHubIssues(
  accessToken: string,
  repo: string,
  params?: { state?: 'open' | 'closed' | 'all'; labels?: string[]; perPage?: number }
): Promise<GitHubIssueSummary[]> {
  const { owner, name } = parseRepoParts(repo);
  const state = params?.state && ['open', 'closed', 'all'].includes(params.state)
    ? params.state
    : 'open';
  const labels = sanitizeLabels(params?.labels);
  const data = await githubRequest<unknown[]>({
    endpoint: { kind: 'issues', owner, name },
    query: {
      state,
      per_page: boundPerPage(params?.perPage, 20),
      labels: labels && labels.length > 0 ? labels.join(',') : undefined,
    },
    accessToken,
    operation: 'read',
  });
  // GitHub's /issues endpoint includes pull requests; exclude them so callers see true issues only.
  return Array.isArray(data)
    ? data
        .filter(
          (item): item is Record<string, unknown> =>
            Boolean(item && typeof item === 'object' && !('pull_request' in item && item.pull_request))
        )
        .map(mapIssue)
    : [];
}

export async function getGitHubIssue(
  accessToken: string,
  repo: string,
  issueNumber: number
): Promise<GitHubIssueSummary> {
  const { owner, name } = parseRepoParts(repo);
  const num = requirePositiveInt(issueNumber);
  const data = await githubRequest<Record<string, unknown>>({
    endpoint: { kind: 'issue', owner, name, number: num },
    accessToken,
    operation: 'read',
  });
  return mapIssue(data);
}

export async function createGitHubIssue(
  accessToken: string,
  repo: string,
  input: { title: string; body?: string; labels?: string[]; assignees?: string[] }
): Promise<GitHubIssueSummary> {
  const { owner, name } = parseRepoParts(repo);
  const title = requireBoundedString(input.title, 256);
  const body = input.body !== undefined ? requireBoundedString(input.body, 16_000, true) : '';
  const labels = sanitizeLabels(input.labels);
  const assignees = sanitizeAssignees(input.assignees);
  const data = await githubRequest<Record<string, unknown>>({
    endpoint: { kind: 'issues', owner, name },
    accessToken,
    operation: 'write',
    method: 'POST',
    body: {
      title,
      body,
      ...(labels ? { labels } : {}),
      ...(assignees ? { assignees } : {}),
    },
  });
  return mapIssue(data);
}

export async function updateGitHubIssue(
  accessToken: string,
  repo: string,
  issueNumber: number,
  input: {
    title?: string;
    body?: string;
    state?: 'open' | 'closed';
    stateReason?: 'completed' | 'not_planned' | 'reopened';
    labels?: string[];
  }
): Promise<GitHubIssueSummary> {
  const { owner, name } = parseRepoParts(repo);
  const num = requirePositiveInt(issueNumber);
  const body: Record<string, unknown> = {};
  if (input.title !== undefined) body.title = requireBoundedString(input.title, 256);
  if (input.body !== undefined) body.body = requireBoundedString(input.body, 16_000, true);
  if (input.state !== undefined) {
    if (input.state !== 'open' && input.state !== 'closed') {
      throw new GitHubApiError('invalid-input', 400);
    }
    body.state = input.state;
  }
  if (input.stateReason !== undefined) {
    if (!['completed', 'not_planned', 'reopened'].includes(input.stateReason)) {
      throw new GitHubApiError('invalid-input', 400);
    }
    body.state_reason = input.stateReason;
  }
  const labels = sanitizeLabels(input.labels);
  if (labels !== undefined) body.labels = labels;
  if (Object.keys(body).length === 0) throw new GitHubApiError('invalid-input', 400);
  const data = await githubRequest<Record<string, unknown>>({
    endpoint: { kind: 'issue', owner, name, number: num },
    accessToken,
    operation: 'write',
    method: 'PATCH',
    body,
  });
  return mapIssue(data);
}

export async function commentGitHubIssue(
  accessToken: string,
  repo: string,
  issueNumber: number,
  commentBody: string
): Promise<GitHubCommentSummary> {
  const { owner, name } = parseRepoParts(repo);
  const num = requirePositiveInt(issueNumber);
  const body = requireBoundedString(commentBody, 16_000);
  const data = await githubRequest<Record<string, unknown>>({
    endpoint: { kind: 'issue_comments', owner, name, number: num },
    accessToken,
    operation: 'write',
    method: 'POST',
    body: { body },
  });
  const user = (data?.user || {}) as Record<string, unknown>;
  return {
    id: typeof data?.id === 'number' ? data.id : null,
    body: String(data?.body || '').slice(0, 4000),
    author: typeof user.login === 'string' ? user.login : null,
    url: safeGitHubUrl(data?.html_url),
    createdAt: typeof data?.created_at === 'string' ? data.created_at : null,
  };
}

// ---------- Workflows & Actions ----------

export async function listGitHubWorkflows(
  accessToken: string,
  repo: string,
  perPage?: number
): Promise<GitHubWorkflowSummary[]> {
  const { owner, name } = parseRepoParts(repo);
  const data = await githubRequest<{ workflows?: unknown[] }>({
    endpoint: { kind: 'workflows', owner, name },
    query: { per_page: boundPerPage(perPage, 30) },
    accessToken,
    operation: 'read',
  });
  const rows = Array.isArray(data?.workflows) ? data.workflows : [];
  return rows
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((w) => ({
      id: typeof w.id === 'number' ? w.id : 0,
      name: String(w.name || 'Workflow').slice(0, 200),
      path: String(w.path || ''),
      state: String(w.state || 'unknown'),
      url: safeGitHubUrl(w.html_url),
    }));
}

export async function listGitHubWorkflowRuns(
  accessToken: string,
  repo: string,
  params?: { workflowId?: string | number; branch?: string; status?: string; perPage?: number }
): Promise<GitHubWorkflowRunSummary[]> {
  const { owner, name } = parseRepoParts(repo);
  const query: Record<string, string | number | undefined> = {
    per_page: boundPerPage(params?.perPage, 20),
  };
  if (params?.branch) query.branch = requireValidRef(params.branch);
  if (params?.status) {
    const allowedStatuses = new Set([
      'completed',
      'action_required',
      'cancelled',
      'failure',
      'neutral',
      'skipped',
      'stale',
      'success',
      'timed_out',
      'in_progress',
      'queued',
      'requested',
      'waiting',
      'pending',
    ]);
    if (!allowedStatuses.has(params.status)) throw new GitHubApiError('invalid-input', 400);
    query.status = params.status;
  }
  const workflowId = params?.workflowId ? requireWorkflowId(params.workflowId) : undefined;
  const data = await githubRequest<{ workflow_runs?: unknown[] }>({
    endpoint: { kind: 'workflow_runs', owner, name, workflowId },
    query,
    accessToken,
    operation: 'read',
  });
  const runs = Array.isArray(data?.workflow_runs) ? data.workflow_runs : [];
  return runs
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map(mapWorkflowRun);
}

export async function getGitHubWorkflowRun(
  accessToken: string,
  repo: string,
  runId: number
): Promise<GitHubWorkflowRunSummary> {
  const { owner, name } = parseRepoParts(repo);
  const id = requirePositiveInt(runId);
  const data = await githubRequest<Record<string, unknown>>({
    endpoint: { kind: 'workflow_run', owner, name, runId: id },
    accessToken,
    operation: 'read',
  });
  return mapWorkflowRun(data);
}

export async function dispatchGitHubWorkflow(
  accessToken: string,
  repo: string,
  workflowId: string | number,
  input: { ref: string; inputs?: Record<string, string> }
): Promise<{ dispatched: true; workflowId: string; ref: string }> {
  const { owner, name } = parseRepoParts(repo);
  const wf = requireWorkflowId(workflowId);
  const ref = requireValidRef(input.ref);
  const inputs = sanitizeWorkflowInputs(input.inputs);
  await githubRequest<void>({
    endpoint: { kind: 'workflow_dispatch', owner, name, workflowId: wf },
    accessToken,
    operation: 'write',
    method: 'POST',
    body: { ref, ...(inputs && Object.keys(inputs).length > 0 ? { inputs } : {}) },
    allowNoContent: true,
  });
  return { dispatched: true, workflowId: String(workflowId).trim(), ref };
}

export async function rerunGitHubWorkflow(
  accessToken: string,
  repo: string,
  runId: number,
  failedOnly = false
): Promise<{ requested: true; runId: number; failedOnly: boolean }> {
  const { owner, name } = parseRepoParts(repo);
  const id = requirePositiveInt(runId);
  await githubRequest<void>({
    endpoint: { kind: 'workflow_rerun', owner, name, runId: id, failedOnly: Boolean(failedOnly) },
    accessToken,
    operation: 'write',
    method: 'POST',
    allowNoContent: true,
  });
  return { requested: true, runId: id, failedOnly: Boolean(failedOnly) };
}

export async function cancelGitHubWorkflowRun(
  accessToken: string,
  repo: string,
  runId: number
): Promise<{ cancelRequested: true; runId: number }> {
  const { owner, name } = parseRepoParts(repo);
  const id = requirePositiveInt(runId);
  await githubRequest<void>({
    endpoint: { kind: 'workflow_cancel', owner, name, runId: id },
    accessToken,
    operation: 'write',
    method: 'POST',
    allowNoContent: true,
  });
  return { cancelRequested: true, runId: id };
}
