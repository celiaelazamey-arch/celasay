/**
 * Patch Proposal & Algebraic Gate — معاينة الفروقات الذرية وبوابة الموافقة الحتمية
 * مستلهمة من مبدأي الخوارزمي:
 *   1. «المقابلة» (Al-Muqabala): إسقاط الملفات والأسطر المتطابقة والاقتصار على
 *      أصغر رقعة تعديل ذرية (Minimal Atomic Patch) مع قياس نسبة التغيير الفعلية.
 *   2. «الجبر» (Al-Jabr): فحص بنيوي حتمي محلي قبل التطبيق (سلامة المسارات، عدم تكرار
 *      الهدف في الدفعة نفسها، صحة JSON، واكتمال المراجع المحلية بين HTML وملفات
 *      JS/CSS داخل مساحة العمل، ومطابقة بصمة الملف الأصلية لمنع الكتابة فوق تعديل متزامن).
 *
 * حدود صريحة (وفق ADR-0001): هذا الفحص يعمل بالكامل داخل المتصفح بلا ادعاء تشغيل
 * حزمة اختبارات الخادم (Vitest) على ملفات المستخدم.
 */

import {
  compactAtomicHunks,
  compareText,
  type AtomicPatchSummary,
  type DiffResult,
} from '@/lib/diffEngine';
import {
  applyUpdatedFiles,
  languageForPath,
  sanitizeWorkspacePath,
  type UpdatedFileInput,
} from '@/lib/workspace';
import type { WorkspaceFile } from '@/types/arena';

export interface FilePatchEntry {
  path: string;
  status: 'added' | 'modified';
  language: WorkspaceFile['language'];
  baseContent: string | null;
  nextContent: string;
  baseHash: string;
  nextHash: string;
  diff: DiffResult;
  atomic: AtomicPatchSummary;
}

export interface MissingLocalRef {
  fromPath: string;
  missingPath: string;
}

export interface MissingNamedExport {
  fromPath: string;
  targetPath: string;
  symbolName: string;
}

export interface PatchJabrReport {
  ok: boolean;
  rejectedPaths: string[];
  duplicatePaths: string[];
  invalidJsonFiles: string[];
  missingLocalRefs: MissingLocalRef[];
  missingNamedExports: MissingNamedExport[];
  externalAssetWarnings: { path: string; urls: string[] }[];
}

export interface PendingWorkspacePatch {
  id: string;
  createdAt: string;
  patchFingerprint: string;
  entries: FilePatchEntry[];
  noOpEliminatedPaths: string[];
  totalTouchedLines: number;
  totalEliminatedLines: number;
  aggregateChangeRatio: number;
  jabr: PatchJabrReport;
}

export type ApplyPatchBlockReason =
  | 'jabr-integrity-failed'
  | 'stale-base-conflict';

export type ApplyPatchOutcome =
  | {
      ok: true;
      files: WorkspaceFile[];
      auditLines: string[];
    }
  | {
      ok: false;
      reason: ApplyPatchBlockReason;
      stalePaths: string[];
      auditLines: string[];
    };

/**
 * بصمة حتمية متزامنة (Dual-lane FNV-1a 64-bit + طول النص) لربط كل رقعة
 * بحالتها الأصلية داخل مخفّضات الحالة التفاعلية دون سباق غير متزامن.
 */
export function fingerprintContent(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 ^= code & 0xff;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (code >>> 8) ^ (code & 0xff);
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  }
  const hex =
    h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
  return `${hex}:${text.length}`;
}

const SCRIPT_TAG_RE = /<script\b[^>]*\bsrc\s*=\s*(['"])([^'"]+)\1[^>]*>/gi;
const STYLESHEET_LINK_RE =
  /<link\b[^>]*\brel\s*=\s*(['"])stylesheet\1[^>]*\bhref\s*=\s*(['"])([^'"]+)\2[^>]*>|<link\b[^>]*\bhref\s*=\s*(['"])([^'"]+)\4[^>]*\brel\s*=\s*(['"])stylesheet\6[^>]*>/gi;
const ANY_LINK_HREF_RE = /<link\b[^>]*\bhref\s*=\s*(['"])([^'"]+)\1[^>]*>/gi;
const CSS_URL_RE = /url\(\s*['"]?(https?:\/\/[^'")\s]+)['"]?\s*\)/gi;

const URI_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;

function isExternalUrl(raw: string): boolean {
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) || trimmed.startsWith('//');
}

function isNonWorkspaceUri(raw: string): boolean {
  const trimmed = raw.trim();
  return !trimmed || trimmed.startsWith('#') || URI_SCHEME_RE.test(trimmed);
}

/**
 * يحوّل مرجعاً محلياً داخل ملف HTML إلى مسار قياسي داخل مساحة العمل.
 * يعيد `null` للمراجع الخارجية أو مخططات URI غير الملفية، ويعيد علامة هروب
 * صريحة إذا حاول المرجع الخروج من جذر مساحة العمل (`..`).
 */
export function resolveLocalWorkspaceRef(
  fromHtmlPath: string,
  rawRef: string
): string | null {
  const clean = rawRef.trim().split(/[?#]/, 1)[0]?.trim() ?? '';
  if (!clean || isExternalUrl(clean) || isNonWorkspaceUri(clean)) {
    return null;
  }

  if (clean.startsWith('/')) {
    const rooted = sanitizeWorkspacePath(clean.replace(/^\/+/, ''));
    return rooted ?? `__invalid__:${clean}`;
  }

  const baseSegments = fromHtmlPath.split('/').slice(0, -1);
  const relSegments = clean.replace(/\\/g, '/').split('/');
  const resolved = [...baseSegments];

  for (const seg of relSegments) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (resolved.length === 0) {
        return `__invalid__:${clean}`;
      }
      resolved.pop();
      continue;
    }
    resolved.push(seg);
  }

  const candidate = sanitizeWorkspacePath(resolved.join('/'));
  return candidate ?? `__invalid__:${clean}`;
}

const MODULE_EXT_CANDIDATES = [
  '',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.json',
  '.css',
  '/index.ts',
  '/index.tsx',
  '/index.js',
  '/index.jsx',
] as const;

const JS_LIKE_LANGUAGES = new Set<WorkspaceFile['language']>([
  'javascript',
  'typescript',
]);

/**
 * إزالة التعليقات النصية (`//` و`/* ... *\/`) خطياً O(n) دون تعبيرات نمطية متداخلة.
 */
function stripJsCommentsLinear(source: string): string {
  let out = '';
  let i = 0;
  const n = source.length;
  let quote: '"' | "'" | '`' | null = null;

  while (i < n) {
    const ch = source[i];
    const next = i + 1 < n ? source[i + 1] : '';

    if (quote !== null) {
      out += ch;
      if (ch === '\\' && i + 1 < n) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < n && source[i] !== '\n') i += 1;
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i + 1 < n && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i += 1;
      }
      i += 2;
      continue;
    }

    out += ch;
    i += 1;
  }
  return out;
}

function resolveLocalModuleTarget(
  fromPath: string,
  specifier: string,
  existingPaths: ReadonlySet<string>
): { resolvedPath: string | null; normalizedCandidate: string } {
  const rawResolved = resolveLocalWorkspaceRef(fromPath, specifier);
  if (!rawResolved || rawResolved.startsWith('__invalid__:')) {
    return {
      resolvedPath: null,
      normalizedCandidate: (rawResolved ?? specifier).replace(/^__invalid__:/, ''),
    };
  }
  for (const suffix of MODULE_EXT_CANDIDATES) {
    const candidate = `${rawResolved}${suffix}`;
    if (existingPaths.has(candidate)) {
      return { resolvedPath: candidate, normalizedCandidate: rawResolved };
    }
  }
  return { resolvedPath: null, normalizedCandidate: rawResolved };
}

interface ExtractedExports {
  names: Set<string>;
  hasDynamicExport: boolean;
}

const DECL_EXPORT_RE =
  /\bexport\s+(?:declare\s+)?(?:async\s+)?(?:function\*?|class|const|let|var|type|interface|enum)\s+([A-Za-z_$][\w$]*)/g;
const NAMED_EXPORT_BLOCK_RE =
  /\bexport\s+(?:type\s+)?\{([^}]{1,2000})\}(?:\s*from\s*(['"])([^'"]{1,300})\2)?/g;
const NAMESPACE_REEXPORT_RE =
  /\bexport\s*\*\s*as\s+([A-Za-z_$][\w$]*)\s+from\s*(['"])([^'"]{1,300})\2/g;
const WILDCARD_REEXPORT_RE =
  /\bexport\s*\*\s*from\s*(['"])([^'"]{1,300})\1/g;
const DESTRUCTURED_EXPORT_RE = /\bexport\s+(?:const|let|var)\s*[\[{]/;
const CJS_EXPORT_RE = /\b(?:module\.exports|exports\.[A-Za-z_$])/;

const RELATIVE_IMPORT_SPEC_RE =
  /\b(?:import|export)\s+(?:[^'"{};]{1,200}\s+from\s+|\{[^}]{1,2000}\}\s*from\s+)?(['"])(\.{1,2}\/[^'"]{1,300})\1/g;
const NAMED_RELATIVE_IMPORT_RE =
  /\bimport\s+(?:type\s+)?(?:[A-Za-z_$][\w$]*\s*,\s*)?\{([^}]{1,2000})\}\s*from\s*(['"])(\.{1,2}\/[^'"]{1,300})\2/g;

function extractModuleExports(
  targetPath: string,
  filesByPath: ReadonlyMap<string, WorkspaceFile>,
  existingPaths: ReadonlySet<string>,
  cache: Map<string, ExtractedExports>,
  visiting: Set<string> = new Set()
): ExtractedExports {
  const cached = cache.get(targetPath);
  if (cached) return cached;

  const empty: ExtractedExports = { names: new Set(), hasDynamicExport: false };
  if (visiting.has(targetPath)) return empty;
  const file = filesByPath.get(targetPath);
  if (!file || !JS_LIKE_LANGUAGES.has(file.language)) {
    return { names: new Set(), hasDynamicExport: true };
  }

  visiting.add(targetPath);
  const stripped = stripJsCommentsLinear(file.content);
  const names = new Set<string>();
  let hasDynamicExport =
    DESTRUCTURED_EXPORT_RE.test(stripped) || CJS_EXPORT_RE.test(stripped);

  if (/\bexport\s+default\b/.test(stripped)) {
    names.add('default');
  }

  DECL_EXPORT_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = DECL_EXPORT_RE.exec(stripped)) !== null) {
    names.add(match[1]);
  }

  NAMESPACE_REEXPORT_RE.lastIndex = 0;
  while ((match = NAMESPACE_REEXPORT_RE.exec(stripped)) !== null) {
    names.add(match[1]);
  }

  NAMED_EXPORT_BLOCK_RE.lastIndex = 0;
  while ((match = NAMED_EXPORT_BLOCK_RE.exec(stripped)) !== null) {
    const rawList = match[1];
    for (const part of rawList.split(',')) {
      const cleaned = part.trim().replace(/^type\s+/, '').trim();
      if (!cleaned) continue;
      const asParts = cleaned.split(/\s+as\s+/);
      const exportedSymbol = (asParts[1] ?? asParts[0]).trim();
      if (exportedSymbol) names.add(exportedSymbol);
    }
  }

  WILDCARD_REEXPORT_RE.lastIndex = 0;
  while ((match = WILDCARD_REEXPORT_RE.exec(stripped)) !== null) {
    const spec = match[2];
    if (spec.startsWith('./') || spec.startsWith('../')) {
      const { resolvedPath } = resolveLocalModuleTarget(
        targetPath,
        spec,
        existingPaths
      );
      if (resolvedPath) {
        const sub = extractModuleExports(
          resolvedPath,
          filesByPath,
          existingPaths,
          cache,
          visiting
        );
        for (const sym of sub.names) {
          if (sym !== 'default') names.add(sym);
        }
        if (sub.hasDynamicExport) hasDynamicExport = true;
      } else {
        hasDynamicExport = true;
      }
    } else {
      hasDynamicExport = true;
    }
  }

  visiting.delete(targetPath);
  const result: ExtractedExports = { names, hasDynamicExport };
  cache.set(targetPath, result);
  return result;
}

function collectAssetsAndRefs(
  postApplyFiles: WorkspaceFile[],
  touchedPaths: ReadonlySet<string>
): Pick<
  PatchJabrReport,
  'missingLocalRefs' | 'missingNamedExports' | 'externalAssetWarnings'
> {
  const existingPaths = new Set(postApplyFiles.map((f) => f.path));
  const filesByPath = new Map(postApplyFiles.map((f) => [f.path, f]));
  const exportsCache = new Map<string, ExtractedExports>();
  const missingLocalRefs: MissingLocalRef[] = [];
  const seenMissing = new Set<string>();
  const missingNamedExports: MissingNamedExport[] = [];
  const seenMissingExports = new Set<string>();
  const externalAssetWarnings: { path: string; urls: string[] }[] = [];

  for (const file of postApplyFiles) {
    if (!touchedPaths.has(file.path)) continue;

    if (file.language === 'html') {
      const externalUrls = new Set<string>();

      SCRIPT_TAG_RE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = SCRIPT_TAG_RE.exec(file.content)) !== null) {
        const ref = match[2];
        if (isExternalUrl(ref)) {
          externalUrls.add(ref.slice(0, 200));
        } else {
          const local = resolveLocalWorkspaceRef(file.path, ref);
          if (local && !existingPaths.has(local)) {
            const missingKey = `${file.path}->${local}`;
            if (!seenMissing.has(missingKey)) {
              seenMissing.add(missingKey);
              missingLocalRefs.push({
                fromPath: file.path,
                missingPath: local.replace(/^__invalid__:/, ''),
              });
            }
          }
        }
      }

      STYLESHEET_LINK_RE.lastIndex = 0;
      while ((match = STYLESHEET_LINK_RE.exec(file.content)) !== null) {
        const ref = match[3] ?? match[5] ?? '';
        if (!isExternalUrl(ref)) {
          const local = resolveLocalWorkspaceRef(file.path, ref);
          if (local && !existingPaths.has(local)) {
            const missingKey = `${file.path}->${local}`;
            if (!seenMissing.has(missingKey)) {
              seenMissing.add(missingKey);
              missingLocalRefs.push({
                fromPath: file.path,
                missingPath: local.replace(/^__invalid__:/, ''),
              });
            }
          }
        }
      }

      ANY_LINK_HREF_RE.lastIndex = 0;
      while ((match = ANY_LINK_HREF_RE.exec(file.content)) !== null) {
        const ref = match[2];
        if (isExternalUrl(ref)) {
          externalUrls.add(ref.slice(0, 200));
        }
      }

      CSS_URL_RE.lastIndex = 0;
      while ((match = CSS_URL_RE.exec(file.content)) !== null) {
        externalUrls.add(match[1].slice(0, 200));
      }

      if (externalUrls.size > 0) {
        externalAssetWarnings.push({
          path: file.path,
          urls: [...externalUrls].slice(0, 10),
        });
      }
    } else if (file.language === 'css') {
      const externalUrls = new Set<string>();
      CSS_URL_RE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = CSS_URL_RE.exec(file.content)) !== null) {
        externalUrls.add(match[1].slice(0, 200));
      }
      if (externalUrls.size > 0) {
        externalAssetWarnings.push({
          path: file.path,
          urls: [...externalUrls].slice(0, 10),
        });
      }
    } else if (JS_LIKE_LANGUAGES.has(file.language)) {
      const stripped = stripJsCommentsLinear(file.content);

      RELATIVE_IMPORT_SPEC_RE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = RELATIVE_IMPORT_SPEC_RE.exec(stripped)) !== null) {
        const specifier = match[2];
        const { resolvedPath, normalizedCandidate } = resolveLocalModuleTarget(
          file.path,
          specifier,
          existingPaths
        );
        if (!resolvedPath) {
          const missingKey = `${file.path}->${normalizedCandidate}`;
          if (!seenMissing.has(missingKey)) {
            seenMissing.add(missingKey);
            missingLocalRefs.push({
              fromPath: file.path,
              missingPath: normalizedCandidate,
            });
          }
        }
      }

      NAMED_RELATIVE_IMPORT_RE.lastIndex = 0;
      while ((match = NAMED_RELATIVE_IMPORT_RE.exec(stripped)) !== null) {
        const rawSpecifiers = match[1];
        const specifier = match[3];
        const { resolvedPath } = resolveLocalModuleTarget(
          file.path,
          specifier,
          existingPaths
        );
        if (!resolvedPath) continue;

        const targetExports = extractModuleExports(
          resolvedPath,
          filesByPath,
          existingPaths,
          exportsCache
        );
        if (targetExports.hasDynamicExport) continue;

        for (const item of rawSpecifiers.split(',')) {
          const cleaned = item.trim().replace(/^type\s+/, '').trim();
          if (!cleaned) continue;
          const importedSymbol = cleaned.split(/\s+as\s+/)[0]?.trim() ?? '';
          if (!importedSymbol) continue;
          if (!targetExports.names.has(importedSymbol)) {
            const key = `${file.path}->${resolvedPath}:${importedSymbol}`;
            if (!seenMissingExports.has(key)) {
              seenMissingExports.add(key);
              missingNamedExports.push({
                fromPath: file.path,
                targetPath: resolvedPath,
                symbolName: importedSymbol,
              });
            }
          }
        }
      }
    }
  }

  return { missingLocalRefs, missingNamedExports, externalAssetWarnings };
}

export function buildPendingPatch(
  currentFiles: WorkspaceFile[],
  rawUpdates: UpdatedFileInput[] | undefined,
  now = new Date().toISOString()
): PendingWorkspacePatch {
  const byCurrentPath = new Map(currentFiles.map((f) => [f.path, f]));
  const rejectedPaths: string[] = [];
  const duplicatePaths: string[] = [];
  const noOpEliminatedPaths: string[] = [];
  const stagedByPath = new Map<string, string>();

  for (const item of (rawUpdates ?? []).slice(0, 100)) {
    if (!item || typeof item.path !== 'string' || typeof item.content !== 'string') {
      continue;
    }
    const safePath = sanitizeWorkspacePath(item.path);
    if (!safePath) {
      rejectedPaths.push(String(item.path).slice(0, 120) || '(empty)');
      continue;
    }
    if (stagedByPath.has(safePath) && !duplicatePaths.includes(safePath)) {
      duplicatePaths.push(safePath);
    }
    stagedByPath.set(safePath, item.content);
  }

  const entries: FilePatchEntry[] = [];
  const invalidJsonFiles: string[] = [];
  let totalTouchedLines = 0;
  let totalEliminatedLines = 0;
  let totalComparedLines = 0;

  for (const [path, nextContent] of stagedByPath.entries()) {
    const existing = byCurrentPath.get(path) ?? null;
    if (existing && existing.content === nextContent) {
      noOpEliminatedPaths.push(path);
      continue;
    }

    const language = languageForPath(path);
    if (language === 'json') {
      try {
        JSON.parse(nextContent);
      } catch {
        invalidJsonFiles.push(path);
      }
    }

    const baseContent = existing ? existing.content : null;
    const baseHash =
      baseContent === null ? 'new:0' : fingerprintContent(baseContent);
    const nextHash = fingerprintContent(nextContent);
    const diff = compareText(baseContent ?? '', nextContent);
    const atomic = compactAtomicHunks(diff, 2);

    totalTouchedLines += atomic.touchedLines;
    totalEliminatedLines += atomic.eliminatedLines;
    totalComparedLines += atomic.totalLines;

    entries.push({
      path,
      status: existing ? 'modified' : 'added',
      language,
      baseContent,
      nextContent,
      baseHash,
      nextHash,
      diff,
      atomic,
    });
  }

  const postApplyFiles = applyUpdatedFiles(
    currentFiles,
    entries.map((e) => ({ path: e.path, content: e.nextContent })),
    now
  );
  const touchedSet = new Set(entries.map((e) => e.path));
  const { missingLocalRefs, missingNamedExports, externalAssetWarnings } =
    collectAssetsAndRefs(postApplyFiles, touchedSet);

  const ok =
    rejectedPaths.length === 0 &&
    duplicatePaths.length === 0 &&
    invalidJsonFiles.length === 0 &&
    missingLocalRefs.length === 0 &&
    missingNamedExports.length === 0;

  const canonical = entries
    .map((e) => `${e.path}|${e.baseHash}|${e.nextHash}`)
    .join('\n');
  const patchFingerprint = fingerprintContent(
    `${canonical}#ok=${ok ? '1' : '0'}`
  ).split(':', 1)[0];

  const aggregateChangeRatio =
    totalComparedLines === 0
      ? 0
      : Number((totalTouchedLines / totalComparedLines).toFixed(4));

  return {
    id: `patch-${patchFingerprint}`,
    createdAt: now,
    patchFingerprint,
    entries,
    noOpEliminatedPaths,
    totalTouchedLines,
    totalEliminatedLines,
    aggregateChangeRatio,
    jabr: {
      ok,
      rejectedPaths,
      duplicatePaths,
      invalidJsonFiles,
      missingLocalRefs,
      missingNamedExports,
      externalAssetWarnings,
    },
  };
}

export function verifyAndApplyPendingPatch(
  currentFiles: WorkspaceFile[],
  patch: PendingWorkspacePatch,
  now = new Date().toISOString()
): ApplyPatchOutcome {
  if (!patch.jabr.ok) {
    const reasons: string[] = [];
    if (patch.jabr.rejectedPaths.length > 0) {
      reasons.push(`rejected=${patch.jabr.rejectedPaths.join(',')}`);
    }
    if (patch.jabr.duplicatePaths.length > 0) {
      reasons.push(`duplicate=${patch.jabr.duplicatePaths.join(',')}`);
    }
    if (patch.jabr.invalidJsonFiles.length > 0) {
      reasons.push(`invalid-json=${patch.jabr.invalidJsonFiles.join(',')}`);
    }
    if (patch.jabr.missingLocalRefs.length > 0) {
      reasons.push(
        `missing-ref=${patch.jabr.missingLocalRefs
          .map((r) => `${r.fromPath}->${r.missingPath}`)
          .join(',')}`
      );
    }
    if (patch.jabr.missingNamedExports.length > 0) {
      reasons.push(
        `missing-export=${patch.jabr.missingNamedExports
          .map((m) => `${m.fromPath}->${m.targetPath}#${m.symbolName}`)
          .join(',')}`
      );
    }
    return {
      ok: false,
      reason: 'jabr-integrity-failed',
      stalePaths: [],
      auditLines: [
        `$ patch apply ${patch.patchFingerprint}`,
        `✗ Blocked by Al-Jabr gate (${reasons.join(' · ')})`,
      ],
    };
  }

  const byCurrentPath = new Map(currentFiles.map((f) => [f.path, f]));
  const stalePaths: string[] = [];

  for (const entry of patch.entries) {
    const live = byCurrentPath.get(entry.path) ?? null;
    if (entry.baseContent === null) {
      if (live !== null && live.content !== entry.nextContent) {
        stalePaths.push(entry.path);
      }
    } else if (
      live === null ||
      live.content !== entry.baseContent ||
      fingerprintContent(live.content) !== entry.baseHash
    ) {
      stalePaths.push(entry.path);
    }
  }

  if (stalePaths.length > 0) {
    return {
      ok: false,
      reason: 'stale-base-conflict',
      stalePaths,
      auditLines: [
        `$ patch apply ${patch.patchFingerprint}`,
        `✗ Blocked stale overwrite on modified file(s): ${stalePaths.join(', ')}`,
      ],
    };
  }

  const nextFiles = applyUpdatedFiles(
    currentFiles,
    patch.entries.map((e) => ({ path: e.path, content: e.nextContent })),
    now
  );

  return {
    ok: true,
    files: nextFiles,
    auditLines: [
      `$ patch apply ${patch.patchFingerprint}`,
      `✓ Applied ${patch.entries.length} file(s) (${patch.totalTouchedLines} touched line(s), ${patch.totalEliminatedLines} unchanged line(s) compacted) · jabr=pass`,
    ],
  };
}
