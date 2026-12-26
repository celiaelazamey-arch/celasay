/**
 * قارئات PCP المرحلة 2 — قراءات موصلات حقيقية خلف رابط الوكيل، بحقول منتقاة.
 *
 * كل قارئٍ يستخدم موصل المستودع القائم أصلًا: محلّل الرموز المجدِّد
 * (`resolveLinearAccessToken`، `resolveDropboxAccessToken`،
 * `resolveValidNotionAccessToken`) أو فكّ رمز GitHub المخزّن، وفهرس
 * Drive المموّه (`searchDriveIndex`)، وبقية Supabase عبر REST بنفس
 * أسلوب `driveIndex`. لا كتابة في أيٍّ منها إطلاقًا.
 *
 * حاجز التسريب هو المحوّلات (`map*`) وحدها: كلٌّ يبني كائن المخرج
 * حقلًا حقلًا من الحمولة الخام — الرموز ومعرّفات الحسابات والحقول
 * الزائدة لا تعبر أبدًا، حتى لو حملتها الحمولة. النصوص مقصوصة
 * والقوائم محدودة هنا قبل الموزّع. العقد مع الموزّع واحد:
 * `null` = غير موصول (الموزّع يرد 404)، والرمي = فشل صاعد (يرد 503
 * برمز عام) — لا رسالة خطأ خام تصل الرابط أبدًا.
 */
import { decryptSecret } from '@/lib/tokenEncryption';
import {
  getGitHubConnectorRecord,
} from '@/lib/connectors/github';
import { resolveLinearAccessToken } from '@/lib/connectors/linear';
import { resolveDropboxAccessToken } from '@/lib/connectors/dropbox';
import {
  NOTION_VERSION,
  resolveValidNotionAccessToken,
} from '@/lib/notionConnector';
import {
  resolveDriveIndexEnv,
  searchDriveIndex,
  type DriveIndexMatch,
} from '@/lib/driveIndex';

const GITHUB_TIMEOUT_MS = 6_000;
const PROVIDER_TIMEOUT_MS = 10_000;
const SESSIONS_TIMEOUT_MS = 8_000;
const TITLE_MAX_CHARS = 200;
const SHORT_TEXT_MAX_CHARS = 300;

function truncText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function truncNullable(value: unknown, max: number): string | null {
  const text = truncText(value, max);
  return text ? text : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

// ── GitHub ───────────────────────────────────────────────────────────────

export interface PcpGithubRepoSummary {
  fullName: string;
  htmlUrl: string;
  description: string | null;
  visibility: 'private' | 'public';
  defaultBranch: string;
  updatedAt: string | null;
  recentCommits: { sha: string; message: string; author: string; date: string }[];
}

/** محلّل رمز GitHub: رموز تطبيقات OAuth لا تنتهي ولا تتجدد — فكٌّ مباشر أو لا شيء. */
async function resolveGitHubAccessToken(userId: string): Promise<string | null> {
  const record = await getGitHubConnectorRecord(userId).catch(() => null);
  if (!record?.encrypted_access_token) return null;
  try {
    return decryptSecret(record.encrypted_access_token) || null;
  } catch {
    return null;
  }
}

export function mapGitHubRepoSummary(
  repoRaw: unknown,
  commitsRaw: unknown,
  fallbackSlug: string
): PcpGithubRepoSummary {
  const repo = asRecord(repoRaw) ?? {};
  const commits = Array.isArray(commitsRaw) ? commitsRaw : [];
  return {
    fullName: truncText(repo.full_name, 200) || fallbackSlug,
    htmlUrl: truncText(repo.html_url, SHORT_TEXT_MAX_CHARS) || `https://github.com/${fallbackSlug}`,
    description: truncNullable(repo.description, SHORT_TEXT_MAX_CHARS),
    visibility: repo.private === true ? 'private' : 'public',
    defaultBranch: truncText(repo.default_branch, 100) || 'main',
    updatedAt: truncNullable(repo.updated_at, 40),
    recentCommits: commits.slice(0, 5).flatMap((raw) => {
      const entry = asRecord(raw);
      if (!entry) return [];
      const commit = asRecord(entry.commit) ?? {};
      const author = asRecord(commit.author) ?? {};
      return [{
        sha: truncText(entry.sha, 7),
        message: truncText(commit.message, TITLE_MAX_CHARS) || 'Commit',
        author: truncText(author.name, 100) || 'Developer',
        date: truncText(author.date, 40),
      }];
    }),
  };
}

async function readGitHubRepo(userId: string, repoSlug: string): Promise<PcpGithubRepoSummary | null> {
  const accessToken = await resolveGitHubAccessToken(userId);
  if (!accessToken) return null;
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${accessToken}`,
  };
  const [repoRes, commitsRes] = await Promise.all([
    fetch(`https://api.github.com/repos/${repoSlug}`, {
      headers,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
    }),
    fetch(`https://api.github.com/repos/${repoSlug}/commits?per_page=5`, {
      headers,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
    }),
  ]);
  if (!repoRes.ok) throw new Error(`github-upstream-${repoRes.status}`);
  const repoData: unknown = await repoRes.json();
  const commitsData: unknown = commitsRes.ok ? await commitsRes.json() : [];
  return mapGitHubRepoSummary(repoData, commitsData, repoSlug);
}

// ── Linear ───────────────────────────────────────────────────────────────

export interface PcpLinearIssue {
  identifier: string;
  title: string;
  state: string | null;
  url: string | null;
}

export function mapLinearIssues(nodesRaw: unknown, limit: number): PcpLinearIssue[] {
  const nodes = Array.isArray(nodesRaw) ? nodesRaw : [];
  return nodes.slice(0, limit).flatMap((raw) => {
    const node = asRecord(raw);
    if (!node) return [];
    const state = asRecord(node.state);
    const url = truncText(node.url, SHORT_TEXT_MAX_CHARS);
    return [{
      identifier: truncText(node.identifier, 32),
      title: truncText(node.title, TITLE_MAX_CHARS),
      state: truncNullable(state?.name, 64),
      url: url.startsWith('https://linear.app/') ? url : null,
    }];
  });
}

async function readLinearIssues(userId: string, limit: number): Promise<PcpLinearIssue[] | null> {
  const resolved = await resolveLinearAccessToken(userId).catch(() => null);
  if (!resolved) return null;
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
    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`linear-upstream-${res.status}`);
  const data = asRecord(await res.json());
  const viewer = asRecord(asRecord(data?.data)?.viewer);
  const nodes = asRecord(viewer?.assignedIssues)?.nodes;
  return mapLinearIssues(nodes, limit);
}

// ── Notion ───────────────────────────────────────────────────────────────

export interface PcpNotionPage {
  title: string;
  kind: 'page' | 'database' | 'other';
  lastEditedAt: string | null;
}

function notionPlainText(value: unknown): string {
  if (!Array.isArray(value)) return '';
  return value
    .slice(0, 8)
    .map((item) => {
      const rec = asRecord(item);
      return rec ? truncText(rec.plain_text, TITLE_MAX_CHARS) : '';
    })
    .join('')
    .slice(0, TITLE_MAX_CHARS);
}

function notionPageTitle(raw: Record<string, unknown>): string {
  // قاعدة بيانات: حقل `title` على الجذر. صفحة: أول خاصية من نوع title.
  const databaseTitle = notionPlainText(raw.title);
  if (databaseTitle) return databaseTitle;
  const properties = asRecord(raw.properties);
  if (properties) {
    for (const value of Object.values(properties)) {
      const prop = asRecord(value);
      if (prop?.type === 'title') {
        const text = notionPlainText(prop.title);
        if (text) return text;
      }
    }
    // احتياط أخير: خاصيتا الاسم الشائعتان بأي شكلٍ جاءتا.
    for (const key of ['title', 'Name', 'name']) {
      const prop = asRecord(properties[key]);
      const text = prop ? notionPlainText(prop.title) : '';
      if (text) return text;
    }
  }
  return 'بلا عنوان';
}

export function mapNotionSearchResults(resultsRaw: unknown, limit: number): PcpNotionPage[] {
  const results = Array.isArray(resultsRaw) ? resultsRaw : [];
  return results.slice(0, limit).flatMap((raw) => {
    const entry = asRecord(raw);
    if (!entry) return [];
    const object = typeof entry.object === 'string' ? entry.object : '';
    return [{
      title: notionPageTitle(entry),
      kind: (object === 'page' || object === 'database' ? object : 'other') as PcpNotionPage['kind'],
      lastEditedAt: truncNullable(entry.last_edited_time, 40),
    }];
  });
}

async function readNotionSearch(userId: string, query: string): Promise<PcpNotionPage[] | null> {
  const accessToken = await resolveValidNotionAccessToken(userId).catch(() => null);
  if (!accessToken) return null;
  const res = await fetch('https://api.notion.com/v1/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
      'Notion-Version': NOTION_VERSION,
    },
    body: JSON.stringify({ query, page_size: 10 }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`notion-upstream-${res.status}`);
  const data = asRecord(await res.json());
  return mapNotionSearchResults(data?.results, 10);
}

// ── Dropbox ──────────────────────────────────────────────────────────────

export interface PcpDropboxEntry {
  name: string;
  path: string;
  kind: 'file' | 'folder' | 'other';
  sizeBytes: number | null;
  modifiedAt: string | null;
}

export function mapDropboxEntries(entriesRaw: unknown, limit: number): PcpDropboxEntry[] {
  const entries = Array.isArray(entriesRaw) ? entriesRaw : [];
  return entries.slice(0, limit).flatMap((raw) => {
    const entry = asRecord(raw);
    if (!entry) return [];
    const tag = typeof entry['.tag'] === 'string' ? entry['.tag'] : '';
    const size = entry.size;
    return [{
      name: truncText(entry.name, TITLE_MAX_CHARS),
      path: truncText(entry.path_display, SHORT_TEXT_MAX_CHARS),
      kind: (tag === 'file' || tag === 'folder' ? tag : 'other') as PcpDropboxEntry['kind'],
      sizeBytes: typeof size === 'number' && Number.isFinite(size) && size >= 0 ? Math.floor(size) : null,
      modifiedAt: truncNullable(entry.server_modified, 40) ?? truncNullable(entry.client_modified, 40),
    }];
  });
}

async function readDropboxList(userId: string, path: string): Promise<PcpDropboxEntry[] | null> {
  const resolved = await resolveDropboxAccessToken(userId).catch(() => null);
  if (!resolved) return null;
  const res = await fetch('https://api.dropboxapi.com/2/files/list_folder', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${resolved.accessToken}`,
    },
    body: JSON.stringify({ path: path || '', recursive: false, limit: 50 }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`dropbox-upstream-${res.status}`);
  const data = asRecord(await res.json());
  return mapDropboxEntries(data?.entries, 50);
}

// ── فهرس Drive الدلالي ───────────────────────────────────────────────────

export interface PcpDriveMatch {
  name: string;
  mimeType: string;
  excerpt: string;
  webViewLink: string | null;
  similarity: number;
}

/** حقول منتقاة فقط: معرّف الملف الداخلي (`driveFileId`) لا يعبر الرابط أبدًا. */
export function mapDriveMatches(matches: readonly DriveIndexMatch[]): PcpDriveMatch[] {
  return matches.map((m) => ({
    name: truncText(m.name, TITLE_MAX_CHARS),
    mimeType: truncText(m.mimeType, SHORT_TEXT_MAX_CHARS),
    excerpt: truncText(m.excerpt, 500),
    webViewLink: truncNullable(m.webViewLink, SHORT_TEXT_MAX_CHARS),
    similarity: Math.round(m.similarity * 1000) / 1000,
  }));
}

async function readDriveSearch(userId: string, query: string, limit: number): Promise<PcpDriveMatch[]> {
  const env = resolveDriveIndexEnv();
  if (!env) throw new Error('drive-index-env-missing');
  const result = await searchDriveIndex(env, userId, query, { limit });
  if (!result.available) throw new Error('drive-index-unavailable');
  return mapDriveMatches(result.matches);
}

// ── جلسات مساحة العمل (ملخصات فقط — بلا نصوص رسائل) ──────────────────────

export interface PcpSessionSummary {
  id: string;
  title: string;
  mode: string;
  modelId: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export function mapSessionRows(rowsRaw: unknown, limit: number): PcpSessionSummary[] {
  const rows = Array.isArray(rowsRaw) ? rowsRaw : [];
  return rows.slice(0, limit).flatMap((raw) => {
    const row = asRecord(raw);
    if (!row) return [];
    return [{
      id: truncText(row.id, 128),
      title: truncText(row.title, 120),
      mode: truncText(row.mode, 32),
      modelId: truncText(row.model_id, 64),
      createdAt: truncNullable(row.created_at, 40),
      updatedAt: truncNullable(row.updated_at, 40),
    }];
  });
}

async function readSessionsList(userId: string, limit: number): Promise<PcpSessionSummary[]> {
  const env = resolveDriveIndexEnv();
  if (!env) throw new Error('sessions-env-missing');
  const headers: Record<string, string> = {
    apikey: env.serviceKey,
    'Content-Type': 'application/json',
  };
  if (!env.serviceKey.startsWith('sb_')) {
    headers.Authorization = `Bearer ${env.serviceKey}`;
  }
  const select = 'id,title,mode,model_id,created_at,updated_at';
  const url =
    `${env.url}/rest/v1/agent_sessions?select=${select}` +
    `&user_id=eq.${encodeURIComponent(userId)}&order=updated_at.desc&limit=${limit}`;
  const res = await fetch(url, {
    headers,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(SESSIONS_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`sessions-upstream-${res.status}`);
  const rows: unknown = await res.json();
  return mapSessionRows(rows, limit);
}

// ── سطح الموزّع ──────────────────────────────────────────────────────────

export interface PcpConnectorReads {
  githubRepo(userId: string, repoSlug: string): Promise<PcpGithubRepoSummary | null>;
  linearIssues(userId: string, limit: number): Promise<PcpLinearIssue[] | null>;
  notionSearch(userId: string, query: string): Promise<PcpNotionPage[] | null>;
  dropboxList(userId: string, path: string): Promise<PcpDropboxEntry[] | null>;
  driveSearch(userId: string, query: string, limit: number): Promise<PcpDriveMatch[]>;
  sessionsList(userId: string, limit: number): Promise<PcpSessionSummary[]>;
}

export const pcpConnectorReads: PcpConnectorReads = {
  githubRepo: readGitHubRepo,
  linearIssues: readLinearIssues,
  notionSearch: readNotionSearch,
  dropboxList: readDropboxList,
  driveSearch: readDriveSearch,
  sessionsList: readSessionsList,
};
