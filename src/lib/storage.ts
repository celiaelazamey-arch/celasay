import {
  AgentMode,
  ApiSettings,
  ChatMessage,
  ChatSession,
  ConnectorApp,
  Language,
  WorkspaceFile,
} from '@/types/arena';
import { DEFAULT_BRANCH, DEFAULT_REPO } from '@/data/arenaData';
import { newId, languageForPath, sanitizeWorkspacePath } from '@/lib/workspace';
import { normalizeModelId } from '@/lib/models';
import {
  isPurgeGenerationCurrent,
  type PurgeGeneration,
} from '@/lib/purgeGeneration';

/**
 * Validated (de)serialization of the persisted app state.
 * Anything malformed is dropped field-by-field instead of taking the whole
 * app down or silently persisting junk — hydration failures used to be
 * invisible to the user.
 */

/**
 * قرار مجلس سابق — الشكل المحفوظ محليًا. **لا آراء ولا اعتراضات ولا ملفات**:
 * ثلاثة حقول تُعيد للمستخدم سياق ما قرّره، ولا تصنع أرشيفًا من محادثاته.
 */
export interface StoredCouncilDecision {
  decision: 'proceed' | 'proceed-with-conditions' | 'blocked' | 'incomplete';
  rationale: string;
  prompt: string;
  decidedAt: string;
}

export const MAX_STORED_COUNCIL_DECISIONS = 5;

export interface PersistedState {
  lang: Language;
  darkMode: boolean;
  sessions: ChatSession[];
  activeSessionId: string;
  connectors: ConnectorApp[];
  apiSettings: ApiSettings;
  ownerToken: string;
  /** آخر قرارات المجلس — فارغة إن لم يُستخدم الوضع قط. */
  councilDecisions: StoredCouncilDecision[];
}

function sanitizeCouncilDecisions(raw: unknown): StoredCouncilDecision[] {
  if (!Array.isArray(raw)) return [];
  const allowed = ['proceed', 'proceed-with-conditions', 'blocked', 'incomplete'] as const;
  const out: StoredCouncilDecision[] = [];
  for (const item of raw) {
    if (!isObj(item)) continue;
    const decision = allowed.find((d) => d === item.decision);
    const rationale = str(item.rationale, 240);
    if (!decision || !rationale) continue;
    out.push({
      decision,
      rationale,
      prompt: str(item.prompt, 120) ?? '',
      decidedAt: str(item.decidedAt, 40) ?? '',
    });
    if (out.length >= MAX_STORED_COUNCIL_DECISIONS) break;
  }
  return out;
}

export const STORAGE_KEY = 'celasay_arena_state_v1';
export const OWNER_TOKEN_KEY = 'celasay_arena_owner_v1';

// Unscoped keys are legacy only. Never fall back to them for a signed-in user.
function localKey(account: string | undefined, legacy: string) {
  if (account === undefined) return legacy;
  if (!account.trim()) throw new Error('missing-account');
  return `celasay:v2:${encodeURIComponent(account)}:${legacy === STORAGE_KEY ? 'workspace' : 'owner'}`;
}

const MAX_SESSIONS = 30;
const MAX_MESSAGES_PER_SESSION = 200;
const MAX_FILES_PER_SESSION = 100;

const LANGS: Language[] = ['ar', 'en'];
const MODES: AgentMode[] = ['agent', 'battle', 'direct', 'council'];
const PROVIDERS: ApiSettings['provider'][] = ['auto', 'builtin', 'openrouter', 'openai', 'gemini'];
const FILE_LANGS: WorkspaceFile['language'][] = [
  'html',
  'css',
  'javascript',
  'typescript',
  'json',
  'markdown',
  'sql',
];

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v: unknown, max = 5000): string | null {
  return typeof v === 'string' ? v.slice(0, max) : null;
}

function parseGeneration(v: unknown): PurgeGeneration {
  // State written before purge generations existed belongs to generation zero.
  if (v === undefined) return 0;
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : -1;
}

export function sanitizeMessage(raw: unknown): ChatMessage | null {
  if (!isObj(raw)) return null;
  const id = str(raw.id, 100);
  const content = str(raw.content, 200_000);
  const timestamp = str(raw.timestamp, 40);
  const role = raw.role;
  if (!id || content === null || !timestamp) return null;
  if (role !== 'user' && role !== 'assistant') return null;

  const msg: ChatMessage = {
    id,
    role,
    content,
    timestamp,
  };
  if (typeof raw.simulated === 'boolean') msg.simulated = raw.simulated;
  if (typeof raw.liveFallback === 'boolean') msg.liveFallback = raw.liveFallback;
  if (typeof raw.errorDetail === 'string' && /^(?:HTTP [1-5]\d\d|stream-error|network-error|request-failed|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|charter-review|charter-block|agent-allowance-exhausted|agent-paused|agent-allowance-unavailable)$/.test(raw.errorDetail)) msg.errorDetail = raw.errorDetail;
  const thinking = str(raw.thinking, 20_000);
  if (thinking) msg.thinking = thinking;
  if (typeof raw.thinkingDurationMs === 'number') {
    msg.thinkingDurationMs = raw.thinkingDurationMs;
  }
  if (Array.isArray(raw.toolCalls)) {
    msg.toolCalls = (raw.toolCalls as unknown[])
      .filter(isObj)
      .slice(0, 50) as unknown as ChatMessage['toolCalls'];
  }
  const modelLabel = str(raw.modelLabel, 200);
  if (modelLabel) msg.modelLabel = modelLabel;
  if (Array.isArray(raw.suggestions)) {
    msg.suggestions = (raw.suggestions as unknown[])
      .map((s) => str(s, 300))
      .filter((s): s is string => Boolean(s))
      .slice(0, 10);
  }
  if (Array.isArray(raw.battleCandidates) && raw.battleCandidates.length === 2) {
    msg.battleCandidates = raw.battleCandidates as ChatMessage['battleCandidates'];
  }
  if (raw.battleVote === 'A' || raw.battleVote === 'B' || raw.battleVote === 'tie') {
    msg.battleVote = raw.battleVote;
  }
  return msg;
}

export function sanitizeFile(raw: unknown): WorkspaceFile | null {
  if (!isObj(raw)) return null;
  const path = sanitizeWorkspacePath(String(raw.path ?? ''));
  const content = str(raw.content, 300_000);
  if (!path || content === null) return null;
  const language = FILE_LANGS.includes(raw.language as WorkspaceFile['language'])
    ? (raw.language as WorkspaceFile['language'])
    : languageForPath(path);
  return {
    path,
    content,
    originalContent: str(raw.originalContent, 300_000) ?? '',
    language,
    updatedAt: str(raw.updatedAt, 40) ?? new Date().toISOString(),
  };
}

export function sanitizeSession(raw: unknown): ChatSession | null {
  if (!isObj(raw)) return null;
  const id = str(raw.id, 100);
  const title = str(raw.title, 200);
  if (!id || !title) return null;

  const messages = Array.isArray(raw.messages)
    ? (raw.messages
        .map(sanitizeMessage)
        .filter((m): m is ChatMessage => m !== null)
        .slice(-MAX_MESSAGES_PER_SESSION))
    : [];
  const files = Array.isArray(raw.files)
    ? (raw.files
        .map(sanitizeFile)
        .filter((f): f is WorkspaceFile => f !== null)
        .slice(0, MAX_FILES_PER_SESSION))
    : [];
  const terminalLogs = Array.isArray(raw.terminalLogs)
    ? (raw.terminalLogs as unknown[])
        .map((l) => str(l, 2000))
        .filter((l): l is string => l !== null)
        .slice(-500)
    : [];

  const now = new Date().toISOString();
  return {
    id,
    title,
    mode: MODES.includes(raw.mode as AgentMode) ? (raw.mode as AgentMode) : 'agent',
    modelId: normalizeModelId(str(raw.modelId, 100)),
    repo: str(raw.repo, 200) || DEFAULT_REPO,
    branch: str(raw.branch, 200) || DEFAULT_BRANCH,
    createdAt: str(raw.createdAt, 40) || now,
    updatedAt: str(raw.updatedAt, 40) || now,
    messages,
    files,
    terminalLogs,
  };
}

export function sanitizeApiSettings(raw: unknown): ApiSettings {
  const fallback: ApiSettings = {
    provider: 'auto',
    apiKey: '',
    baseUrl: '',
    customModel: '',
  };
  if (!isObj(raw)) return fallback;
  return {
    provider: PROVIDERS.includes(raw.provider as ApiSettings['provider'])
      ? (raw.provider as ApiSettings['provider'])
      : 'auto',
    apiKey: str(raw.apiKey, 500) || '',
    baseUrl: str(raw.baseUrl, 300) || '',
    customModel: str(raw.customModel, 200) || '',
  };
}

/** Merge stored connector toggles onto the canonical catalog (slug-based). */
export function mergeConnectors(
  canonical: ConnectorApp[],
  raw: unknown
): ConnectorApp[] {
  if (!Array.isArray(raw)) return canonical;
  const enabledMap = new Map<string, boolean>();
  for (const item of raw as unknown[]) {
    if (isObj(item) && typeof item.slug === 'string') {
      enabledMap.set(item.slug, Boolean(item.enabled));
    }
  }
  return canonical.map((c) =>
    enabledMap.has(c.slug) ? { ...c, enabled: enabledMap.get(c.slug)! } : c
  );
}

export function loadPersistedState(
  canonicalConnectors: ConnectorApp[],
  generation: PurgeGeneration,
  account?: string
): PersistedState | null {
  try {
    // Reject a document that became stale before or during hydration. Legacy
    // state has generation zero and remains readable until the first verified
    // purge advances the browser generation.
    if (!isPurgeGenerationCurrent(generation, account)) return null;
    const raw = localStorage.getItem(localKey(account, STORAGE_KEY));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isObj(parsed) || parsed.account !== account) return null;
    const storedGeneration = parseGeneration(parsed.purgeGeneration);
    if (storedGeneration !== generation) return null;

    const sessions = Array.isArray(parsed.sessions)
      ? parsed.sessions
          .map(sanitizeSession)
          .filter((s): s is ChatSession => s !== null)
          .slice(0, MAX_SESSIONS)
      : [];

    const lang: Language = LANGS.includes(parsed.lang as Language)
      ? (parsed.lang as Language)
      : 'ar';

    return {
      lang,
      darkMode: typeof parsed.darkMode === 'boolean' ? parsed.darkMode : true,
      sessions,
      activeSessionId: str(parsed.activeSessionId, 100) || '',
      connectors: mergeConnectors(canonicalConnectors, parsed.connectors),
      apiSettings: sanitizeApiSettings(parsed.apiSettings),
      ownerToken: str(parsed.ownerToken, 100) || '',
      councilDecisions: sanitizeCouncilDecisions(parsed.councilDecisions),
    };
  } catch {
    return null;
  }
}

export interface SaveResult {
  ok: boolean;
  error?: string;
}

export function savePersistedState(
  state: PersistedState,
  generation: PurgeGeneration,
  account?: string
): SaveResult {
  try {
    if (!isPurgeGenerationCurrent(generation, account)) {
      return { ok: false, error: 'stale-purge-generation' };
    }

    // Trim before writing so quota is never silently blown by growth.
    const trimmed: PersistedState = {
      ...state,
      apiSettings: { ...state.apiSettings, apiKey: '' },
      // سقف صريح: الذاكرة سياق لا أرشيف.
      councilDecisions: sanitizeCouncilDecisions(state.councilDecisions),
      sessions: state.sessions
        .slice(0, MAX_SESSIONS)
        .map((s) => ({
          ...s,
          messages: s.messages.slice(-MAX_MESSAGES_PER_SESSION),
          files: s.files.slice(0, MAX_FILES_PER_SESSION),
          terminalLogs: s.terminalLogs.slice(-500),
        })),
    };

    // Check again immediately before the only state write. A purge may have
    // completed while a large workspace was being serialized/trimmed.
    if (!isPurgeGenerationCurrent(generation, account)) {
      return { ok: false, error: 'stale-purge-generation' };
    }
    localStorage.setItem(
      localKey(account, STORAGE_KEY),
      JSON.stringify({ ...trimmed, account, purgeGeneration: generation })
    );
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error && err.name === 'QuotaExceededError'
          ? 'storage-quota'
          : 'storage-write-failed',
    };
  }
}

/** Per-browser ownership token used to scope cloud sync rows (never a secret credential). */
export function getOrCreateOwnerToken(generation: PurgeGeneration, account?: string): string {
  try {
    const existing = localStorage.getItem(localKey(account, OWNER_TOKEN_KEY));
    if (existing && existing.length >= 16) return existing;
    const token = newId('own');
    // Token creation is also a localStorage write, so an old document must be
    // rejected here just like it is at the larger state-write boundary.
    if (isPurgeGenerationCurrent(generation, account)) {
      localStorage.setItem(localKey(account, OWNER_TOKEN_KEY), token);
    }
    return token;
  } catch {
    return newId('own');
  }
}