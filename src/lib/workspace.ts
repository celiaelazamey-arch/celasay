import { WorkspaceFile } from '@/types/arena';

export type WorkspaceLanguage = WorkspaceFile['language'];

const EXTENSION_LANGUAGE_MAP: Record<string, WorkspaceLanguage> = {
  html: 'html',
  htm: 'html',
  css: 'css',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  py: 'python',
  pyw: 'python',
  json: 'json',
  sql: 'sql',
  md: 'markdown',
  markdown: 'markdown',
};

const VALID_LANGUAGES: WorkspaceLanguage[] = [
  'html',
  'css',
  'javascript',
  'typescript',
  'python',
  'json',
  'markdown',
  'sql',
];

/**
 * Single source of truth for mapping a file path to a workspace language.
 * Used by the chat panel, the studio "new file" flow and the API routes so
 * the same extension always yields the same language.
 */
export function languageForPath(path: string): WorkspaceLanguage {
  const base = path.split('/').pop() || path;
  const dot = base.lastIndexOf('.');
  const ext = dot >= 0 ? base.slice(dot + 1).toLowerCase() : '';
  return EXTENSION_LANGUAGE_MAP[ext] || 'markdown';
}

/** Starter snippets are editable source files, not claims of an available runtime. */
export function starterContentForPath(path: string): string {
  switch (languageForPath(path)) {
    case 'python':
      return '# Python source — editing supported; execution runtime not configured.\n\ndef main() -> None:\n    print("Hello, Celasay")\n\nif __name__ == "__main__":\n    main()\n';
    case 'javascript':
      return '// JavaScript source — web preview runs only when bundled with index.html.\n\nfunction main() {\n  console.log("Hello, Celasay");\n}\n\nmain();\n';
    case 'typescript':
      return '// TypeScript source — editing supported; no in-browser compiler configured.\n\nfunction greet(name: string): string {\n  return `Hello, ${name}`;\n}\n\nconsole.log(greet("Celasay"));\n';
    case 'sql':
      return '-- SQL source — editing supported; no database execution configured.\n\nSELECT \'Hello, Celasay\' AS greeting;\n';
    default:
      return `/* ${path} */\n`;
  }
}

let fallbackIdCounter = 0;

/** Collision-safe ID generator backed by Web Crypto CSPRNG (no Math.random). */
export function newId(prefix: string): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${prefix}-${hex}`;
  }
  fallbackIdCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${fallbackIdCounter.toString(36)}`;
}

export interface UpdatedFileInput {
  path: string;
  content: string;
  language?: WorkspaceLanguage;
}

const MAX_CONTENT_LENGTH = 300_000; // ~300 KB per file guard

/**
 * Validates and normalizes a relative workspace file path.
 * Rejects absolute paths, Windows drive/UNC prefixes, backslashes, control
 * characters and any `.` / `..` traversal segment so untrusted LLM or upload
 * input can never escape the workspace (in previews, cloud rows, or ZIPs).
 */
export function sanitizeWorkspacePath(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const path = raw.trim();
  if (!path || path.length > 200) return null;
  // Control chars (incl. NUL), backslashes, absolute/UNC/drive-letter prefixes.
  if (/[\x00-\x1f\x7f\\]/.test(path)) return null;
  if (path.startsWith('/') || /^[a-zA-Z]:/.test(path)) return null;
  const segments = path.split('/');
  if (
    segments.some(
      (seg) => seg.length === 0 || seg === '.' || seg === '..' || seg.endsWith(' ')
    )
  ) {
    return null;
  }
  return segments.join('/');
}

function sanitizeFileInput(f: UpdatedFileInput): { path: string; content: string } | null {
  if (!f || typeof f.path !== 'string' || typeof f.content !== 'string') return null;
  const path = sanitizeWorkspacePath(f.path);
  if (!path) return null;
  return { path, content: f.content.slice(0, MAX_CONTENT_LENGTH) };
}

/**
 * Merge user-attached files into the workspace without touching unrelated
 * entries. Must be applied through a functional state update so concurrent
 * edits are never lost.
 */
export function mergeAttachments(
  current: WorkspaceFile[],
  attached: { name: string; content: string }[] | undefined,
  now: string = new Date().toISOString()
): WorkspaceFile[] {
  if (!attached || attached.length === 0) return current;
  let files = current;
  for (const att of attached) {
    const clean = sanitizeFileInput({ path: att.name, content: att.content });
    if (!clean) continue;
    const idx = files.findIndex((f) => f.path === clean.path);
    if (idx >= 0) {
      files = files.map((f, i) =>
        i === idx
          ? { ...f, content: clean.content, updatedAt: now }
          : f
      );
    } else {
      files = [
        ...files,
        {
          path: clean.path,
          content: clean.content,
          originalContent: '',
          language: languageForPath(clean.path),
          updatedAt: now,
        },
      ];
    }
  }
  return files;
}

/**
 * Apply agent/LLM-produced file updates on top of the *current* workspace
 * state (called inside a functional updater). Untrusted `language` values
 * coming from an external model are ignored in favour of the extension-based
 * mapping, and paths/content are sanitized.
 */
export function applyUpdatedFiles(
  current: WorkspaceFile[],
  updates: UpdatedFileInput[] | undefined,
  now: string = new Date().toISOString()
): WorkspaceFile[] {
  if (!Array.isArray(updates) || updates.length === 0) return current;
  let files = current;
  for (const uf of updates.slice(0, 100)) {
    const clean = sanitizeFileInput(uf);
    if (!clean) continue;
    const language = languageForPath(clean.path);
    const idx = files.findIndex((f) => f.path === clean.path);
    if (idx >= 0) {
      files = files.map((f, i) =>
        i === idx ? { ...f, content: clean.content, language, updatedAt: now } : f
      );
    } else {
      files = [
        ...files,
        {
          path: clean.path,
          content: clean.content,
          originalContent: '',
          language,
          updatedAt: now,
        },
      ];
    }
  }
  return files;
}

export function isValidWorkspaceLanguage(value: unknown): value is WorkspaceLanguage {
  return typeof value === 'string' && VALID_LANGUAGES.includes(value as WorkspaceLanguage);
}