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

function encodeRefPath(ref: string): string {
  return ref
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function encodeRepoPath(repo: string): string {
  if (!isValidRepoFullName(repo)) {
    throw new GitHubApiError('invalid-repo-param', 400);
  }
  const [owner, name] = repo.split('/');
  return `${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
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
  return encodeURIComponent(String(workflowId).trim());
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
  path: string;
  accessToken: string;
  operation: 'read' | 'write';
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT';
  body?: unknown;
  allowNoContent?: boolean;
}): Promise<T> {
  return observeConnectorOperation('github', params.operation, async () => {
    let res: Response;
    try {
      res = await fetch(`${GITHUB_API_BASE}${params.path}`, {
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
  const qs = new URLSearchParams({ per_page: String(perPage), sort, visibility });
  const data = await githubRequest<unknown[]>({
    path: `/user/repos?${qs.toString()}`,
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
  const repoPath = encodeRepoPath(repo);
  const data = await githubRequest<Record<string, unknown>>({
    path: `/repos/${repoPath}`,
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
    path: '/user/repos',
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
  const repoPath = encodeRepoPath(repo);
  const body: Record<string, unknown> = {};
  if (input.description !== undefined) body.description = requireBoundedString(input.description, 350, true);
  if (typeof input.isPrivate === 'boolean') body.private = input.isPrivate;
  if (input.defaultBranch !== undefined) body.default_branch = requireValidRef(input.defaultBranch);
  if (typeof input.hasIssues === 'boolean') body.has_issues = input.hasIssues;
  if (typeof input.archived === 'boolean') body.archived = input.archived;
  if (Object.keys(body).length === 0) throw new GitHubApiError('invalid-input', 400);
  const data = await githubRequest<Record<string, unknown>>({
    path: `/repos/${repoPath}`,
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
  const repoPath = encodeRepoPath(repo);
  const data = await githubRequest<unknown[]>({
    path: `/repos/${repoPath}/branches?per_page=${boundPerPage(perPage, 30)}`,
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
  const repoPath = encodeRepoPath(repo);
  const branch = requireValidRef(input.branch);
  const fromBranch = requireValidRef(input.fromBranch);
  const baseRef = await githubRequest<{ object?: { sha?: string } }>({
    path: `/repos/${repoPath}/git/ref/heads/${encodeRefPath(fromBranch)}`,
    accessToken,
    operation: 'read',
  });
  const sha = typeof baseRef?.object?.sha === 'string' ? baseRef.object.sha : '';
  if (!/^[0-9a-f]{40}$/i.test(sha)) {
    throw new GitHubApiError('github-api-404', 404);
  }
  const created = await githubRequest<{ ref?: string; object?: { sha?: string } }>({
    path: `/repos/${repoPath}/git/refs`,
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
  const repoPath = encodeRepoPath(repo);
  const qs = new URLSearchParams({ per_page: String(boundPerPage(params?.perPage, 20)) });
  if (params?.branch) qs.set('sha', requireValidRef(params.branch));
  const data = await githubRequest<unknown[]>({
    path: `/repos/${repoPath}/commits?${qs.toString()}`,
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
  const repoPath = encodeRepoPath(repo);
  const state = params?.state && ['open', 'closed', 'all'].includes(params.state)
    ? params.state
    : 'open';
  const qs = new URLSearchParams({ state, per_page: String(boundPerPage(params?.perPage, 20)) });
  const data = await githubRequest<unknown[]>({
    path: `/repos/${repoPath}/pulls?${qs.toString()}`,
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
  const repoPath = encodeRepoPath(repo);
  const num = requirePositiveInt(pullNumber);
  const data = await githubRequest<Record<string, unknown>>({
    path: `/repos/${repoPath}/pulls/${num}`,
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
  const repoPath = encodeRepoPath(repo);
  const title = requireBoundedString(input.title, 256);
  const head = requireValidRef(input.head);
  const base = requireValidRef(input.base);
  const body = input.body !== undefined ? requireBoundedString(input.body, 16_000, true) : '';
  const data = await githubRequest<Record<string, unknown>>({
    path: `/repos/${repoPath}/pulls`,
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
  const repoPath = encodeRepoPath(repo);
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
    path: `/repos/${repoPath}/pulls/${num}`,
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
  const repoPath = encodeRepoPath(repo);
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
    path: `/repos/${repoPath}/pulls/${num}/merge`,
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
  const repoPath = encodeRepoPath(repo);
  const state = params?.state && ['open', 'closed', 'all'].includes(params.state)
    ? params.state
    : 'open';
  const qs = new URLSearchParams({ state, per_page: String(boundPerPage(params?.perPage, 20)) });
  const labels = sanitizeLabels(params?.labels);
  if (labels && labels.length > 0) qs.set('labels', labels.join(','));
  const data = await githubRequest<unknown[]>({
    path: `/repos/${repoPath}/issues?${qs.toString()}`,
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
  const repoPath = encodeRepoPath(repo);
  const num = requirePositiveInt(issueNumber);
  const data = await githubRequest<Record<string, unknown>>({
    path: `/repos/${repoPath}/issues/${num}`,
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
  const repoPath = encodeRepoPath(repo);
  const title = requireBoundedString(input.title, 256);
  const body = input.body !== undefined ? requireBoundedString(input.body, 16_000, true) : '';
  const labels = sanitizeLabels(input.labels);
  const assignees = sanitizeAssignees(input.assignees);
  const data = await githubRequest<Record<string, unknown>>({
    path: `/repos/${repoPath}/issues`,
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
  const repoPath = encodeRepoPath(repo);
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
    path: `/repos/${repoPath}/issues/${num}`,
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
  const repoPath = encodeRepoPath(repo);
  const num = requirePositiveInt(issueNumber);
  const body = requireBoundedString(commentBody, 16_000);
  const data = await githubRequest<Record<string, unknown>>({
    path: `/repos/${repoPath}/issues/${num}/comments`,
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
  const repoPath = encodeRepoPath(repo);
  const data = await githubRequest<{ workflows?: unknown[] }>({
    path: `/repos/${repoPath}/actions/workflows?per_page=${boundPerPage(perPage, 30)}`,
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
  const repoPath = encodeRepoPath(repo);
  const qs = new URLSearchParams({ per_page: String(boundPerPage(params?.perPage, 20)) });
  if (params?.branch) qs.set('branch', requireValidRef(params.branch));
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
    qs.set('status', params.status);
  }
  const basePath = params?.workflowId
    ? `/repos/${repoPath}/actions/workflows/${requireWorkflowId(params.workflowId)}/runs`
    : `/repos/${repoPath}/actions/runs`;
  const data = await githubRequest<{ workflow_runs?: unknown[] }>({
    path: `${basePath}?${qs.toString()}`,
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
  const repoPath = encodeRepoPath(repo);
  const id = requirePositiveInt(runId);
  const data = await githubRequest<Record<string, unknown>>({
    path: `/repos/${repoPath}/actions/runs/${id}`,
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
  const repoPath = encodeRepoPath(repo);
  const wf = requireWorkflowId(workflowId);
  const ref = requireValidRef(input.ref);
  const inputs = sanitizeWorkflowInputs(input.inputs);
  await githubRequest<void>({
    path: `/repos/${repoPath}/actions/workflows/${wf}/dispatches`,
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
  const repoPath = encodeRepoPath(repo);
  const id = requirePositiveInt(runId);
  const suffix = failedOnly ? 'rerun-failed-jobs' : 'rerun';
  await githubRequest<void>({
    path: `/repos/${repoPath}/actions/runs/${id}/${suffix}`,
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
  const repoPath = encodeRepoPath(repo);
  const id = requirePositiveInt(runId);
  await githubRequest<void>({
    path: `/repos/${repoPath}/actions/runs/${id}/cancel`,
    accessToken,
    operation: 'write',
    method: 'POST',
    allowNoContent: true,
  });
  return { cancelRequested: true, runId: id };
}
