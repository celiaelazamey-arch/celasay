'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Eye,
  Code2,
  GitCompare,
  Terminal as TerminalIcon,
  RefreshCw,
  Monitor,
  Tablet,
  Smartphone,
  ExternalLink,
  Plus,
  Download,
  Archive,
  Check,
  X,
  ShieldCheck,
  AlertTriangle,
  GitCommit,
  FolderOpen,
  Activity,
} from 'lucide-react';
import { Language, WorkspaceFile, WorkspaceTab } from '@/types/arena';
import { UI_STRINGS } from '@/data/arenaData';
import { getVercelRepoAction } from '@/lib/vercelStatus';
import {
  bundlePreviewHtml,
  PREVIEW_HANDOFF_CHANNEL,
  PREVIEW_HANDOFF_KEY,
} from '@/lib/previewBundle';
import { buildZipArchive } from '@/lib/zipExport';
import { sanitizeWorkspacePath } from '@/lib/workspace';
import {
  compactAtomicHunks,
  compareText,
  type AtomicPatchSummary,
  type DiffRow,
} from '@/lib/diffEngine';
import type { PendingWorkspacePatch } from '@/lib/patchProposal';
import type { TraceEntry } from '@/lib/traceTimeline';

function renderAtomicRowLines(row: DiffRow): { prefix: '-' | '+' | ' '; text: string; tone: string }[] {
  if (row.kind === 'equal') {
    return [{ prefix: ' ', text: row.newLine ?? row.oldLine ?? '', tone: 'text-zinc-400' }];
  }
  if (row.kind === 'removed') {
    return [{ prefix: '-', text: row.oldLine ?? '', tone: 'bg-brand-red-500/15 text-brand-red-300' }];
  }
  if (row.kind === 'added') {
    return [{ prefix: '+', text: row.newLine ?? '', tone: 'bg-emerald-500/15 text-emerald-300' }];
  }
  return [
    { prefix: '-', text: row.oldLine ?? '', tone: 'bg-brand-red-500/15 text-brand-red-300' },
    { prefix: '+', text: row.newLine ?? '', tone: 'bg-emerald-500/15 text-emerald-300' },
  ];
}

function AtomicPatchView({
  atomic,
  lang,
}: {
  atomic: AtomicPatchSummary;
  lang: Language;
}) {
  if (atomic.isNoOp || atomic.hunks.length === 0) {
    return (
      <div className="p-3 bg-[#090b10] text-[11px] font-mono text-zinc-400">
        {lang === 'ar'
          ? 'لا توجد فروق نصية بعد حذف الأسطر المتطابقة (المقابلة).'
          : 'No line differences after compacting identical lines.'}
      </div>
    );
  }
  return (
    <div className="bg-[#090b10] text-[11px] font-mono overflow-x-auto max-h-64 divide-y divide-zinc-800/70" dir="ltr">
      {atomic.hunks.map((hunk, hIdx) => (
        <div key={hIdx}>
          {hunk.collapsedBefore > 0 && (
            <div className="px-3 py-1 bg-zinc-900/90 text-[10px] text-zinc-500">
              ⋯ {hunk.collapsedBefore}{' '}
              {lang === 'ar'
                ? 'سطر مطابق طُوي بالمقابلة'
                : 'identical line(s) compacted'}
            </div>
          )}
          <div className="px-3 py-1 bg-brand-silver-950 text-[10px] text-brand-silver-300">
            @@ -{hunk.oldStart},{hunk.oldCount} +{hunk.newStart},{hunk.newCount} @@
          </div>
          <div className="py-1">
            {hunk.rows.flatMap((row, rIdx) =>
              renderAtomicRowLines(row).map((line, lIdx) => (
                <div
                  key={`${rIdx}-${lIdx}`}
                  className={`px-3 py-0.5 whitespace-pre ${line.tone}`}
                >
                  <span className="select-none opacity-75 mr-2">{line.prefix}</span>
                  <span>{line.text}</span>
                </div>
              ))
            )}
          </div>
        </div>
      ))}
      {atomic.collapsedAfter > 0 && (
        <div className="px-3 py-1 bg-zinc-900/90 text-[10px] text-zinc-500">
          ⋯ {atomic.collapsedAfter}{' '}
          {lang === 'ar'
            ? 'سطر مطابق متبقٍ في نهاية الملف'
            : 'trailing identical line(s) compacted'}
        </div>
      )}
    </div>
  );
}

interface GithubSyncInfo {
  synced?: boolean;
  error?: string;
  fullName: string;
  htmlUrl: string;
  defaultBranch?: string;
  commits?: { sha: string; message: string; author: string; date: string }[];
}

interface WorkspaceStudioProps {
  lang: Language;
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  files: WorkspaceFile[];
  selectedFilePath: string;
  onSelectFile: (path: string) => void;
  onUpdateFileContent: (path: string, content: string) => void;
  onCreateFile: (path: string) => void;
  onCommitSnapshot: (message: string) => void;
  terminalLogs: string[];
  onRunTerminalCommand: (cmd: string) => void;
  repoName: string;
  branchName: string;
  pendingPatch?: PendingWorkspacePatch | null;
  patchConflictError?: string | null;
  onApplyPendingPatch?: () => void;
  onRejectPendingPatch?: () => void;
  /** الخط الزمني للتنفيذ (تبويب Timeline/Trace) — مبني من رسائل الجولة وسجلّ الرقع. */
  timeline?: TraceEntry[];
}

export default function WorkspaceStudio({
  lang,
  activeTab,
  onSelectTab,
  files,
  selectedFilePath,
  onSelectFile,
  onUpdateFileContent,
  onCreateFile,
  onCommitSnapshot,
  terminalLogs,
  onRunTerminalCommand,
  repoName,
  branchName,
  pendingPatch = null,
  patchConflictError = null,
  onApplyPendingPatch,
  onRejectPendingPatch,
  timeline = [],
}: WorkspaceStudioProps) {
  const t = UI_STRINGS[lang];
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [previewKey, setPreviewKey] = useState(0);
  const [newFileName, setNewFileName] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [addingFile, setAddingFile] = useState(false);
  const [commitMsg, setCommitMsg] = useState('');
  const [committedToast, setCommittedToast] = useState(false);
  const [termInput, setTermInput] = useState('');
  const [githubResult, setGithubResult] = useState<{
    repoName: string;
    info: GithubSyncInfo | null;
    error: boolean;
  } | null>(null);
  const previewIframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/github?repo=${encodeURIComponent(repoName)}`);
        const data = (await res.json()) as GithubSyncInfo;
        if (!cancelled) {
          setGithubResult({
            repoName,
            info: data,
            error: !res.ok || data.synced === false,
          });
        }
      } catch {
        if (!cancelled) setGithubResult({ repoName, info: null, error: true });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [repoName]);

  const githubLoading = githubResult?.repoName !== repoName;
  const githubInfo = githubLoading ? null : githubResult?.info ?? null;
  const githubError = !githubLoading && githubResult?.error === true;

  const bundledSrcDoc = useMemo(() => bundlePreviewHtml(files, { errorGuard: true }), [files]);

  const sendPreviewToEmbed = useCallback(() => {
    const win = previewIframeRef.current?.contentWindow;
    if (!win || typeof window === 'undefined') return;
    win.postMessage({ type: 'preview-doc', doc: bundledSrcDoc }, window.location.origin);
  }, [bundledSrcDoc]);

  useEffect(() => {
    sendPreviewToEmbed();
  }, [sendPreviewToEmbed]);

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (
        ev.origin === window.location.origin &&
        ev.source === previewIframeRef.current?.contentWindow &&
        ev.data?.type === 'preview-embed-ready'
      ) {
        sendPreviewToEmbed();
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [sendPreviewToEmbed]);

  const activeFile =
    files.find((f) => f.path === selectedFilePath) || files[0] || null;

  const modifiedFiles = useMemo(
    () => files.filter((f) => f.content !== f.originalContent),
    [files]
  );

  const modifiedWithAtomic = useMemo(
    () =>
      modifiedFiles.map((f) => ({
        file: f,
        atomic: compactAtomicHunks(compareText(f.originalContent, f.content), 2),
      })),
    [modifiedFiles]
  );

  const pendingBadgeCount = pendingPatch
    ? Math.max(1, pendingPatch.entries.length)
    : 0;
  const canApplyPatch = Boolean(
    pendingPatch &&
      pendingPatch.entries.length > 0 &&
      pendingPatch.jabr.ok &&
      !patchConflictError
  );
  const githubUnavailable = githubError || githubInfo?.synced === false;

  const handleOpenExternalPreview = () => {
    // NEVER open a same-origin Blob/data URL: untrusted LLM JS would inherit
    // the Celasay origin and could read localStorage tokens or call /api/*.
    // Hand off to /preview-tab, which renders inside an opaque-origin iframe.
    try {
      window.sessionStorage.setItem(PREVIEW_HANDOFF_KEY, bundledSrcDoc);
    } catch {
      // Ignore quota errors; BroadcastChannel below also delivers the payload.
    }
    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel(PREVIEW_HANDOFF_CHANNEL);
      bc.onmessage = (ev) => {
        if (ev.data?.type === 'preview-ready') {
          bc.postMessage({ type: 'preview-doc', doc: bundledSrcDoc });
          bc.close();
        }
      };
      setTimeout(() => bc.close(), 10_000);
    }
    window.open('/preview-tab', '_blank', 'noopener,noreferrer');
  };

  const handleDownloadBundle = () => {
    const standalone = bundlePreviewHtml(files, { standaloneDownload: true });
    const blob = new Blob([standalone], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'celasay-workspace-app.html';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportZip = () => {
    const zipBytes = buildZipArchive(files);
    const copy = new Uint8Array(zipBytes.length);
    copy.set(zipBytes);
    const blob = new Blob([copy], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'celasay-workspace.zip';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <aside
      id="workspace-studio"
      aria-label={lang === 'ar' ? 'استوديو مساحة العمل' : 'Workspace studio'}
      className="w-full h-full flex-1 min-h-0 flex flex-col border-s border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-[#0e1016] text-zinc-900 dark:text-zinc-100"
    >
      {/* Studio Top Tabs */}
      <div className="h-14 px-3 border-b border-zinc-200 dark:border-zinc-800/80 flex items-center justify-between gap-2 bg-zinc-50/80 dark:bg-[#11141c]">
        <div
          role="group"
          aria-label={lang === 'ar' ? 'أدوات مساحة العمل' : 'Workspace tools'}
          className="flex min-w-0 items-center gap-1 overflow-x-auto"
        >
          <button
            type="button"
            aria-pressed={activeTab === 'preview'}
            onClick={() => onSelectTab('preview')}
            className={`flex shrink-0 items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
              activeTab === 'preview'
                ? 'bg-brand-red-500 text-white'
                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{t.tabPreview}</span>
          </button>

          <button
            type="button"
            aria-pressed={activeTab === 'code'}
            onClick={() => onSelectTab('code')}
            className={`flex shrink-0 items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
              activeTab === 'code'
                ? 'bg-brand-red-500 text-white'
                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>{t.tabCode}</span>
            <span className="text-[10px] opacity-75">({files.length})</span>
          </button>

          <button
            type="button"
            aria-pressed={activeTab === 'diff'}
            onClick={() => onSelectTab('diff')}
            className={`flex shrink-0 items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
              activeTab === 'diff'
                ? 'bg-brand-red-500 text-white'
                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>{t.tabDiff}</span>
            {pendingBadgeCount > 0 ? (
              <span className="px-1.5 py-0.2 rounded-full bg-brand-red-500/25 text-brand-red-300 text-[10px] font-bold">
                {pendingBadgeCount}
              </span>
            ) : (
              modifiedFiles.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-400 text-[10px]">
                  {modifiedFiles.length}
                </span>
              )
            )}
          </button>

          <button
            type="button"
            aria-pressed={activeTab === 'trace'}
            onClick={() => onSelectTab('trace')}
            className={`flex shrink-0 items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
              activeTab === 'trace'
                ? 'bg-brand-red-500 text-white'
                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>{t.tabTrace}</span>
          </button>

          <button
            type="button"
            aria-pressed={activeTab === 'terminal'}
            onClick={() => onSelectTab('terminal')}
            className={`flex shrink-0 items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
              activeTab === 'terminal'
                ? 'bg-brand-red-500 text-white'
                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
            }`}
          >
            <TerminalIcon className="w-3.5 h-3.5" />
            <span>{t.tabTerminal}</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={lang === 'ar' ? 'تصدير المشروع كملف ZIP' : 'Export Workspace as ZIP'}
            onClick={handleExportZip}
            className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white hover:bg-zinc-200/60 dark:hover:bg-zinc-800 transition"
            title={lang === 'ar' ? 'تصدير المشروع كملف ZIP' : 'Export Workspace as ZIP'}
          >
            <Archive className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label={lang === 'ar' ? 'تحميل تطبيق HTML مستقل' : 'Download Standalone HTML App'}
            onClick={handleDownloadBundle}
            className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white hover:bg-zinc-200/60 dark:hover:bg-zinc-800 transition"
            title={lang === 'ar' ? 'تحميل تطبيق HTML مستقل' : 'Download Standalone HTML App'}
          >
            <Download className="w-4 h-4" />
          </button>
        </div>
      </div>

      {pendingPatch && activeTab !== 'diff' && (
        <div
          role="region"
          aria-label={lang === 'ar' ? 'معاينة التعديلات المعلقة' : 'Pending patch approval'}
          className="px-3 py-2 border-b border-amber-500/30 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <span className="font-semibold text-amber-600 dark:text-amber-300">
            {lang === 'ar'
              ? `رقعة تعديل معلّقة (${pendingPatch.entries.length} ملف · بصمة #${pendingPatch.patchFingerprint.slice(0, 8)}) — لم تُطبّق بعد`
              : `Pending patch (${pendingPatch.entries.length} file(s) · #${pendingPatch.patchFingerprint.slice(0, 8)}) — awaiting approval`}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onSelectTab('diff')}
              className="px-2.5 py-1 rounded-lg bg-zinc-900 dark:bg-zinc-800 text-white font-semibold hover:opacity-90 transition"
            >
              {lang === 'ar' ? 'مراجعة الفروقات' : 'Review Diff'}
            </button>
            <button
              type="button"
              disabled={!canApplyPatch}
              onClick={onApplyPendingPatch}
              className="px-2.5 py-1 rounded-lg bg-brand-red-500 hover:bg-brand-red-400 disabled:opacity-40 text-white font-semibold transition"
            >
              {lang === 'ar' ? 'تطبيق' : 'Apply'}
            </button>
            <button
              type="button"
              onClick={onRejectPendingPatch}
              className="px-2.5 py-1 rounded-lg bg-brand-red-500 hover:bg-brand-red-400 text-white font-semibold transition"
            >
              {lang === 'ar' ? 'رفض' : 'Reject'}
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: LIVE PREVIEW */}
      {activeTab === 'preview' && (
        <div className="flex-1 flex flex-col min-h-0 bg-zinc-100 dark:bg-[#090b10]">
          {/* Browser Address & Viewport Bar */}
          <div className="px-3 py-1.5 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-end gap-2 bg-white dark:bg-[#12151e]">
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                aria-pressed={viewport === 'desktop'}
                aria-label={lang === 'ar' ? 'عرض سطح المكتب' : 'Desktop View'}
                onClick={() => setViewport('desktop')}
                className={`p-1.5 rounded-lg ${
                  viewport === 'desktop'
                    ? 'bg-brand-red-500/12 text-brand-red-500'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title="Desktop View"
              >
                <Monitor className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-pressed={viewport === 'tablet'}
                aria-label={lang === 'ar' ? 'عرض اللوح' : 'Tablet View'}
                onClick={() => setViewport('tablet')}
                className={`p-1.5 rounded-lg ${
                  viewport === 'tablet'
                    ? 'bg-brand-red-500/12 text-brand-red-500'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title="Tablet View"
              >
                <Tablet className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-pressed={viewport === 'mobile'}
                aria-label={lang === 'ar' ? 'عرض الهاتف' : 'Mobile View'}
                onClick={() => setViewport('mobile')}
                className={`p-1.5 rounded-lg ${
                  viewport === 'mobile'
                    ? 'bg-brand-red-500/12 text-brand-red-500'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title="Mobile View"
              >
                <Smartphone className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label={lang === 'ar' ? 'إعادة تحميل المعاينة' : 'Reload preview'}
                onClick={() => setPreviewKey((k) => k + 1)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                title={lang === 'ar' ? 'إعادة تحميل المعاينة' : 'Reload preview'}
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label={lang === 'ar' ? 'فتح المعاينة في تبويب جديد' : 'Open preview in a new tab'}
                onClick={handleOpenExternalPreview}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                title={lang === 'ar' ? 'فتح المعاينة في تبويب جديد' : 'Open preview in a new tab'}
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Sandboxed Iframe Container */}
          <div className="flex-1 flex items-center justify-center p-2 overflow-auto">
            <div
              className={`h-full bg-white dark:bg-[#090b10] rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800 shadow-lg transition-all duration-200 ${
                viewport === 'mobile'
                  ? 'w-[390px]'
                  : viewport === 'tablet'
                  ? 'w-[768px]'
                  : 'w-full'
              }`}
            >
              <iframe
                ref={previewIframeRef}
                key={previewKey}
                title={lang === 'ar' ? 'معاينة مساحة العمل الحية' : 'Workspace Live Preview'}
                src="/preview-tab?embed=1"
                referrerPolicy="no-referrer"
                onLoad={sendPreviewToEmbed}
                className="w-full h-full border-0 bg-white"
              />
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CODE & FILE EXPLORER */}
      {activeTab === 'code' && (
        <div className="flex-1 flex flex-col sm:flex-row min-h-0" dir="ltr">
          {/* File Tree */}
          <div className="w-full sm:w-48 max-h-56 sm:max-h-none border-b sm:border-b-0 sm:border-r border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#11141c] flex flex-col">
            <div className="px-3 py-2 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs font-semibold text-zinc-500">
              <span className="flex items-center gap-1.5" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
                <FolderOpen className="w-3.5 h-3.5 text-brand-red-500" aria-hidden="true" />
                {lang === 'ar' ? 'الملفات' : 'FILES'}
              </span>
              <button
                type="button"
                aria-label={lang === 'ar' ? 'إنشاء ملف جديد' : 'New file'}
                aria-expanded={addingFile}
                onClick={() => setAddingFile(!addingFile)}
                className="p-1 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300"
                title={lang === 'ar' ? 'إنشاء ملف جديد' : 'New file'}
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            {addingFile && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = sanitizeWorkspacePath(newFileName);
                  if (!clean) {
                    setFileError(
                      lang === 'ar'
                        ? 'مسار غير صالح: يُمنع استخدام / في البداية أو .. أو \\'
                        : 'Invalid path: leading /, .., and backslashes are not allowed'
                    );
                    return;
                  }
                  setFileError(null);
                  onCreateFile(clean);
                  setNewFileName('');
                  setAddingFile(false);
                }}
                className="p-2 border-b border-zinc-200 dark:border-zinc-800 space-y-1.5"
              >
                <input
                  autoFocus
                  value={newFileName}
                  onChange={(e) => setNewFileName(e.target.value)}
                  placeholder="notes.md"
                  aria-label={lang === 'ar' ? 'اسم الملف الجديد' : 'New file name'}
                  aria-invalid={Boolean(fileError)}
                  aria-describedby={fileError ? 'new-file-error' : undefined}
                  className="w-full px-2 py-1 text-xs rounded bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 focus:outline-none"
                />
                <button
                  type="submit"
                  className="w-full rounded-lg border border-brand-red-500/40 px-2 py-1.5 text-xs font-semibold text-brand-red-600 transition hover:bg-brand-red-500/10 dark:text-brand-red-300"
                >
                  {lang === 'ar' ? 'إنشاء الملف' : 'Create file'}
                </button>
                {fileError && (
                  <p id="new-file-error" role="alert" className="text-[10px] text-red-500 leading-snug">
                    {fileError}
                  </p>
                )}
              </form>
            )}

            <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
              {files.map((file) => {
                const isModified = file.content !== file.originalContent;
                const selected = activeFile?.path === file.path;
                return (
                  <button
                    key={file.path}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onSelectFile(file.path)}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-mono transition ${
                      selected
                        ? 'bg-brand-red-500/12 text-brand-red-600 dark:text-brand-red-300 font-semibold'
                        : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60'
                    }`}
                  >
                    <span className="truncate" dir="ltr">{file.path}</span>
                    {isModified && (
                      <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Code Editor */}
          <div className="flex-1 flex flex-col min-w-0 bg-[#0b0d13] text-zinc-100">
            {files.length === 0 && (
              <div
                data-testid="code-empty-state"
                dir={lang === 'ar' ? 'rtl' : 'ltr'}
                className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center"
              >
                <FolderOpen className="h-6 w-6 text-brand-red-500" aria-hidden="true" />
                <p className="text-xs text-zinc-400">
                  {lang === 'ar' ? 'لا توجد ملفات في مساحة العمل بعد.' : 'No files in this workspace yet.'}
                </p>
                <button
                  type="button"
                  onClick={() => setAddingFile(true)}
                  className="rounded-lg border border-brand-red-500/40 px-3 py-1.5 text-xs font-semibold text-brand-red-300 transition hover:bg-brand-red-500/10"
                >
                  {lang === 'ar' ? 'إنشاء أول ملف' : 'Create the first file'}
                </button>
              </div>
            )}
            {activeFile && (
              <>
                <div className="px-4 py-2 border-b border-zinc-800 flex items-center justify-between text-xs font-mono text-zinc-400 bg-[#10131c]">
                  <span>{activeFile.path}</span>
                  <span className="uppercase text-[10px] px-2 py-0.5 rounded bg-zinc-800 text-brand-silver-300">
                    {activeFile.language}
                  </span>
                </div>
                {(['python', 'typescript', 'sql'].includes(activeFile.language) || activeFile.language === 'javascript') && (
                  <p className="border-b border-amber-500/15 bg-amber-500/5 px-4 py-2 text-[11px] leading-relaxed text-amber-200/80" role="note">
                    {activeFile.language === 'python'
                      ? lang === 'ar' ? 'Python: تحرير وحفظ المصدر متاحان؛ لا يوجد مشغّل Python مفعّل في بيئة الإنتاج.' : 'Python: source editing and saving are available; no Python runtime is enabled in production.'
                      : activeFile.language === 'typescript'
                        ? lang === 'ar' ? 'TypeScript: تحرير المصدر متاح؛ لا يُحوَّل أو يُنفَّذ في المعاينة الحالية.' : 'TypeScript: source editing is available; this workspace does not compile or execute it in preview.'
                        : activeFile.language === 'sql'
                          ? lang === 'ar' ? 'SQL: تحرير المصدر متاح؛ لا يُنفَّذ على قاعدة بيانات من هذه المحررة.' : 'SQL: source editing is available; this editor does not execute queries against a database.'
                          : lang === 'ar' ? 'JavaScript: تُنفَّذ المعاينة فقط داخل حزمة الويب المعزولة؛ ملف JS منفرد لا يُشغَّل.' : 'JavaScript: only the isolated web preview bundle executes; standalone JS files are not run.'}
                  </p>
                )}
                <textarea
                  spellCheck={false}
                  dir="ltr"
                  aria-label={lang === 'ar' ? `محتوى ${activeFile.path}` : `Content of ${activeFile.path}`}
                  value={activeFile.content}
                  onChange={(e) =>
                    onUpdateFileContent(activeFile.path, e.target.value)
                  }
                  className="flex-1 w-full p-4 bg-transparent font-mono text-xs leading-relaxed text-zinc-100 focus:outline-none resize-none"
                />
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: GITHUB SYNC & DIFF */}
      {activeTab === 'diff' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Pending Agent Patch Gate (Al-Jabr & Al-Muqabala) */}
          {pendingPatch && (
            <section
              data-testid="pending-patch-panel"
              aria-label={lang === 'ar' ? 'بوابة اعتماد التعديلات المقترحة' : 'Proposed patch approval gate'}
              className="rounded-2xl border border-brand-red-500/40 bg-zinc-50 dark:bg-[#131620] p-4 space-y-3 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-brand-red-600 dark:text-brand-red-300">
                      {lang === 'ar'
                        ? 'معاينة التعديلات المقترحة (الجبر والمقابلة)'
                        : 'Proposed Atomic Patch (Al-Jabr & Al-Muqabala)'}
                    </span>
                    <code className="text-[10px] px-2 py-0.5 rounded bg-brand-red-500/12 text-brand-red-400">
                      #{pendingPatch.patchFingerprint.slice(0, 10)}
                    </code>
                  </div>
                  <div className="text-[11px] text-zinc-600 dark:text-zinc-400">
                    {lang === 'ar'
                      ? `${pendingPatch.entries.length} ملف مقترح · ${pendingPatch.totalTouchedLines} سطر متأثر · ${pendingPatch.totalEliminatedLines} سطر مطابق حُذف بالمقابلة · نسبة التعديل ${Math.round(pendingPatch.aggregateChangeRatio * 100)}%`
                      : `${pendingPatch.entries.length} proposed file(s) · ${pendingPatch.totalTouchedLines} touched line(s) · ${pendingPatch.totalEliminatedLines} identical line(s) compacted · ${Math.round(pendingPatch.aggregateChangeRatio * 100)}% change ratio`}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="apply-pending-patch"
                    disabled={!canApplyPatch}
                    onClick={onApplyPendingPatch}
                    className="px-3.5 py-1.5 rounded-xl bg-brand-red-500 hover:bg-brand-red-400 disabled:opacity-40 text-white text-xs font-semibold transition flex items-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'تطبيق التعديلات' : 'Apply Patch'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="reject-pending-patch"
                    onClick={onRejectPendingPatch}
                    className="px-3.5 py-1.5 rounded-xl bg-brand-red-500 hover:bg-brand-red-400 text-white text-xs font-semibold transition flex items-center gap-1.5"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'رفض' : 'Reject'}</span>
                  </button>
                </div>
              </div>

              {/* Al-Jabr Deterministic Integrity Verdict */}
              {pendingPatch.jabr.ok && !patchConflictError ? (
                <div className="flex items-center gap-2 text-[11px] text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-3 py-2">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>
                    {lang === 'ar'
                      ? 'فحص الجبر المحلي: سليم (المسارات معقمة، بنية JSON صحيحة، التبعيات المحلية مكتملة، وبصمة الملفات الأصلية مطابقة).'
                      : 'Local Al-Jabr check passed: sanitized paths, valid JSON, complete local file references, and intact base snapshot.'}
                  </span>
                </div>
              ) : (
                <div
                  role="alert"
                  className="space-y-1.5 text-[11px] text-brand-red-600 dark:text-brand-red-300 bg-brand-red-500/10 border border-brand-red-500/30 rounded-xl px-3 py-2"
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      {lang === 'ar'
                        ? 'أوقفت بوابة الجبر زر التطبيق حتى تُعالج المشكلات التالية:'
                        : 'Al-Jabr gate blocked Apply due to the following integrity issues:'}
                    </span>
                  </div>
                  <ul className="list-disc ps-5 space-y-0.5">
                    {patchConflictError && <li>{patchConflictError}</li>}
                    {pendingPatch.jabr.rejectedPaths.length > 0 && (
                      <li>
                        {lang === 'ar' ? 'مسارات مرفوضة أمنياً: ' : 'Rejected paths: '}
                        <code>{pendingPatch.jabr.rejectedPaths.join(', ')}</code>
                      </li>
                    )}
                    {pendingPatch.jabr.duplicatePaths.length > 0 && (
                      <li>
                        {lang === 'ar' ? 'مسارات مكررة في نفس الرقعة: ' : 'Duplicate target paths: '}
                        <code>{pendingPatch.jabr.duplicatePaths.join(', ')}</code>
                      </li>
                    )}
                    {pendingPatch.jabr.invalidJsonFiles.length > 0 && (
                      <li>
                        {lang === 'ar' ? 'بنية JSON غير صالحة: ' : 'Invalid JSON syntax: '}
                        <code>{pendingPatch.jabr.invalidJsonFiles.join(', ')}</code>
                      </li>
                    )}
                    {pendingPatch.jabr.missingLocalRefs.map((ref, idx) => (
                      <li key={idx}>
                        {lang === 'ar' ? 'تبعية محلية مفقودة: ' : 'Missing local reference: '}
                        <code>{ref.fromPath}</code> → <code>{ref.missingPath}</code>
                      </li>
                    ))}
                    {(pendingPatch.jabr.missingNamedExports ?? []).map((sym, idx) => (
                      <li key={`export-${idx}`}>
                        {lang === 'ar'
                          ? 'رمز مستورد غير مُصدَّر (المقابلة الرمزية): '
                          : 'Missing named export in local module: '}
                        <code>{sym.fromPath}</code> → <code>{sym.targetPath}</code> (
                        <code>{sym.symbolName}</code>)
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {pendingPatch.jabr.externalAssetWarnings.length > 0 && (
                <div className="text-[11px] text-amber-600 dark:text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
                  {lang === 'ar'
                    ? `تنبيه صندوق العزل: مراجع خارجية ستُحجب بواسطة CSP في المعاينة (${pendingPatch.jabr.externalAssetWarnings.map((w) => w.path).join(', ')}).`
                    : `Sandbox CSP note: external asset URLs in ${pendingPatch.jabr.externalAssetWarnings.map((w) => w.path).join(', ')} are blocked inside the isolated preview.`}
                </div>
              )}

              <div className="space-y-3">
                {pendingPatch.entries.map((entry) => (
                  <div
                    key={entry.path}
                    className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden"
                  >
                    <div
                      className="px-3 py-1.5 bg-zinc-200/60 dark:bg-zinc-900 flex flex-wrap items-center justify-between gap-2 text-xs font-mono"
                      dir="ltr"
                    >
                      <span className="font-semibold">
                        {entry.status === 'added' ? 'A' : 'M'} {entry.path}
                      </span>
                      <span className="text-[10px] text-zinc-500">
                        +{entry.diff.added} / -{entry.diff.removed} ·{' '}
                        {Math.round(entry.atomic.changeRatio * 100)}% touched
                      </span>
                    </div>
                    <AtomicPatchView atomic={entry.atomic} lang={lang} />
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Live GitHub Repo Card */}
          <div
            data-testid="github-repo-card"
            aria-busy={githubLoading}
            className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#131620] p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div
                  data-testid="github-status"
                  role={githubLoading ? 'status' : undefined}
                  aria-live={githubLoading ? 'polite' : undefined}
                  className={`text-xs font-semibold ${githubLoading ? 'text-zinc-500' : githubUnavailable ? 'text-amber-500' : 'text-emerald-500'}`}
                >
                  {githubLoading
                    ? lang === 'ar' ? '● جارٍ التحقق من حالة GitHub…' : '● Checking GitHub status…'
                    : githubUnavailable
                      ? lang === 'ar' ? '● GitHub غير متاح حالياً' : '● GitHub currently unavailable'
                      : lang === 'ar' ? '● مستودع GitHub' : '● GitHub repository'}
                </div>
                <a
                  href={githubInfo?.htmlUrl || `https://github.com/${repoName}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm font-bold font-mono hover:text-brand-red-400 transition"
                >
                  {githubInfo?.fullName || repoName} ↗
                </a>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono px-2.5 py-1 rounded-lg bg-brand-red-500/12 text-brand-red-400">
                  {githubInfo?.defaultBranch ?? '—'}
                </span>
                {(() => {
                  const vercelAction = getVercelRepoAction(repoName, lang);
                  return (
                    <a
                      href={vercelAction.href}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 transition"
                    >
                      {vercelAction.label}
                    </a>
                  );
                })()}
              </div>
            </div>

            {githubUnavailable && !githubLoading && (
              <div
                data-testid="github-error"
                role="alert"
                className="text-[11px] text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2"
              >
                {lang === 'ar'
                  ? 'تعذّر جلب بيانات مستودع GitHub. يمكن استخدام الاستوديو المحلي بدونها.'
                  : 'Could not fetch GitHub repository data. Local workspace features remain available.'}
              </div>
            )}

            {!githubUnavailable && githubInfo?.commits && githubInfo.commits.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <div className="text-[11px] font-semibold text-zinc-400">
                  {lang === 'ar' ? 'أحدث التعديلات على GitHub:' : 'Recent Repository Commits:'}
                </div>
                {githubInfo.commits.map((c, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between text-xs bg-white dark:bg-[#0d1017] px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800/80"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <GitCommit className="w-3.5 h-3.5 text-brand-red-400 shrink-0" />
                      <code className="text-brand-red-400">{c.sha}</code>
                      <span className="truncate">{c.message}</span>
                    </div>
                    <span className="text-[11px] text-zinc-500 shrink-0">{c.author}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Snapshot Commit Form */}
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#131620] p-4 space-y-3">
            <div className="text-xs font-bold">
              {lang === 'ar'
                ? `الملفات المعدلة في الجلسة (${modifiedFiles.length})`
                : `Modified Workspace Files (${modifiedFiles.length})`}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!commitMsg.trim()) return;
                onCommitSnapshot(commitMsg.trim());
                setCommitMsg('');
                setCommittedToast(true);
                setTimeout(() => setCommittedToast(false), 2500);
              }}
              className="flex gap-2"
            >
              <input
                value={commitMsg}
                onChange={(e) => setCommitMsg(e.target.value)}
                placeholder={
                  lang === 'ar'
                    ? 'رسالة حفظ التعديلات (مثال: feat: update dashboard)...'
                    : 'Commit snapshot message...'
                }
                className="flex-1 px-3 py-2 rounded-xl text-xs bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 focus:outline-none"
              />
              <button
                type="submit"
                disabled={modifiedFiles.length === 0 || !commitMsg.trim()}
                className="px-4 py-2 rounded-xl bg-brand-red-500 hover:bg-brand-red-400 disabled:opacity-40 text-white text-xs font-semibold transition flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'حفظ' : 'Commit'}</span>
              </button>
            </form>

            {committedToast && (
              <div className="text-xs text-emerald-500 font-medium">
                ✓ Workspace snapshot committed cleanly!
              </div>
            )}

            {modifiedWithAtomic.map(({ file: f, atomic }) => (
              <div
                key={f.path}
                className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden"
                dir="ltr"
              >
                <div className="px-3 py-1.5 bg-zinc-200/60 dark:bg-zinc-900 flex items-center justify-between gap-2 text-xs font-mono">
                  <span className="font-semibold">M {f.path}</span>
                  <span className="text-[10px] text-zinc-500">
                    {atomic.touchedLines} touched · {Math.round(atomic.changeRatio * 100)}%
                  </span>
                </div>
                <AtomicPatchView atomic={atomic} lang={lang} />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: INTERACTIVE TERMINAL */}
      {activeTab === 'trace' && (
        <div
          data-testid="trace-timeline"
          className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2"
          dir={lang === 'ar' ? 'rtl' : 'ltr'}
        >
          {timeline.length === 0 ? (
            <p role="status" className="text-xs text-zinc-500">
              {lang === 'ar'
                ? 'لا أحداث بعد — أرسل مهمة لعرض الخط الزمني للتنفيذ.'
                : 'No events yet — run a task to see the execution timeline.'}
            </p>
          ) : (
            timeline.map((entry) => (
              <div
                key={entry.id}
                data-testid={`trace-entry-${entry.status}`}
                className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#11141c] px-3 py-2 text-xs space-y-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`px-1.5 py-0.5 rounded-full font-semibold ${
                      entry.status === 'simulated'
                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                        : entry.status === 'executed'
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'bg-violet-500/15 text-violet-600 dark:text-violet-400'
                    }`}
                  >
                    {entry.status === 'simulated'
                      ? lang === 'ar' ? 'محاكاة' : 'Simulated'
                      : entry.status === 'executed'
                        ? lang === 'ar' ? 'منفَّذ' : 'Executed'
                        : lang === 'ar' ? 'مُطبَّق — بلا تحقق' : 'Applied — unverified'}
                  </span>
                  <span className="text-zinc-500 font-mono shrink-0" dir="ltr">
                    {entry.at.slice(11, 19)}
                  </span>
                </div>
                <div className="text-zinc-600 dark:text-zinc-400 break-words" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
                  {entry.status === 'applied-unverified'
                    ? lang === 'ar'
                      ? `${entry.files ?? 0} ملفًا بعد تطبيق الرقعة — الاختبارات لم تُشغَّل`
                      : `${entry.files ?? 0} file(s) after patch apply — tests were not run`
                    : [
                        entry.detail,
                        entry.tools !== undefined
                          ? lang === 'ar'
                            ? `${entry.tools} خطوة أدوات${entry.toolMs !== undefined ? ` · ${entry.toolMs}ms` : ''}`
                            : `${entry.tools} tool step(s)${entry.toolMs !== undefined ? ` · ${entry.toolMs}ms` : ''}`
                          : null,
                        entry.taskState ?? null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                </div>
                {entry.traceId ? (
                  <div className="text-[10px] text-zinc-500 font-mono" dir="ltr" data-testid="entry-trace">
                    trace {entry.traceId.slice(0, 8)}
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>
      )}

      {activeTab === 'terminal' && (
        <div className="flex-1 flex flex-col bg-[#080a0f] text-zinc-200 font-mono text-xs p-4" dir="ltr">
          <div
            role="log"
            aria-label={lang === 'ar' ? 'سجل الطرفية' : 'Terminal log'}
            className="flex-1 overflow-y-auto space-y-1.5"
          >
            <div className="text-emerald-400">
              celasay@workspace-sandbox:~/celasay ({branchName})$
            </div>
            <div className="text-zinc-500">
              {lang === 'ar'
                ? 'تشخيص للقراءة فقط — اكتب help أو ls أو git status أو git log أو checks أو health أو cat README.md أو clear. لا يوجد تنفيذ أوامر.'
                : 'Live read-only diagnostics — Type &apos;help&apos;, &apos;ls&apos;, &apos;git status&apos;, &apos;git log&apos;, &apos;checks&apos;, &apos;health&apos;, &apos;cat README.md&apos;, or &apos;clear&apos;. No shell execution.'}
            </div>
            {terminalLogs.map((line, i) => (
              <div
                key={i}
                className={
                  line.startsWith('$')
                    ? 'text-brand-silver-300 font-semibold pt-1'
                    : line.startsWith('✓')
                    ? 'text-emerald-400'
                    : 'text-zinc-300 whitespace-pre-wrap'
                }
              >
                {line}
              </div>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!termInput.trim()) return;
              onRunTerminalCommand(termInput.trim());
              setTermInput('');
            }}
            className="mt-3 pt-2.5 border-t border-zinc-800 flex items-center gap-2"
          >
            <span className="text-emerald-400 font-bold">$</span>
            <input
              value={termInput}
              aria-label={lang === 'ar' ? 'أمر الطرفية' : 'Terminal command'}
              onChange={(e) => setTermInput(e.target.value)}
              placeholder="git status"
              className="min-w-0 flex-1 bg-transparent focus:outline-none text-zinc-100"
            />
            <button
              type="submit"
              aria-label={lang === 'ar' ? 'إرسال أمر التشخيص' : 'Send diagnostic command'}
              className="shrink-0 rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-200 transition hover:bg-zinc-800"
            >
              {lang === 'ar' ? 'إرسال' : 'Run'}
            </button>
          </form>
        </div>
      )}
    </aside>
  );
}
