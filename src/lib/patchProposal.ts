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
  newId,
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

export interface PatchJabrReport {
  ok: boolean;
  rejectedPaths: string[];
  duplicatePaths: string[];
  invalidJsonFiles: string[];
  missingLocalRefs: MissingLocalRef[];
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

function isExternalUrl(raw: string): boolean {
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) || trimmed.startsWith('//');
}

function isIgnoredProtocol(raw: string): boolean {
  const trimmed = raw.trim().toLowerCase();
  return (
    !trimmed ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('tel:') ||
    trimmed.startsWith('javascript:')
  );
}

/**
 * يحوّل مرجعاً محلياً داخل ملف HTML إلى مسار قياسي داخل مساحة العمل.
 * يعيد `null` للمراجع الخارجية أو البروتوكولات غير الملفية، ويعيد علامة هروب
 * صريحة إذا حاول المرجع الخروج من جذر مساحة العمل (`..`).
 */
export function resolveLocalWorkspaceRef(
  fromHtmlPath: string,
  rawRef: string
): string | null {
  const clean = rawRef.trim().split(/[?#]/, 1)[0]?.trim() ?? '';
  if (!clean || isExternalUrl(clean) || isIgnoredProtocol(clean)) {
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

function collectAssetsAndRefs(
  postApplyFiles: WorkspaceFile[],
  touchedPaths: ReadonlySet<string>
): Pick<PatchJabrReport, 'missingLocalRefs' | 'externalAssetWarnings'> {
  const existingPaths = new Set(postApplyFiles.map((f) => f.path));
  const missingLocalRefs: MissingLocalRef[] = [];
  const seenMissing = new Set<string>();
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
    }
  }

  return { missingLocalRefs, externalAssetWarnings };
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
  const { missingLocalRefs, externalAssetWarnings } = collectAssetsAndRefs(
    postApplyFiles,
    touchedSet
  );

  const ok =
    rejectedPaths.length === 0 &&
    duplicatePaths.length === 0 &&
    invalidJsonFiles.length === 0 &&
    missingLocalRefs.length === 0;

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
    id: newId('patch'),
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
