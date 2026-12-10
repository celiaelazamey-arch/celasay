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
  GitCommit,
  FolderOpen,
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
  const [githubInfo, setGithubInfo] = useState<GithubSyncInfo | null>(null);
  const previewIframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/github?repo=${encodeURIComponent(repoName)}`);
        const data = await res.json();
        if (!cancelled) setGithubInfo(data);
      } catch {
        // GitHub info is optional; the studio works without it.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [repoName]);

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

  const modifiedFiles = files.filter((f) => f.content !== f.originalContent);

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
    <aside className="w-full h-full flex-1 min-h-0 flex flex-col border-s border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-[#0e1016] text-zinc-900 dark:text-zinc-100">
      {/* Studio Top Tabs */}
      <div className="h-14 px-3 border-b border-zinc-200 dark:border-zinc-800/80 flex items-center justify-between gap-2 bg-zinc-50/80 dark:bg-[#11141c]">
        <div className="flex items-center gap-1 overflow-x-auto">
          <button
            onClick={() => onSelectTab('preview')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
              activeTab === 'preview'
                ? 'bg-indigo-600 text-white'
                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{t.tabPreview}</span>
          </button>

          <button
            onClick={() => onSelectTab('code')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
              activeTab === 'code'
                ? 'bg-indigo-600 text-white'
                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>{t.tabCode}</span>
            <span className="text-[10px] opacity-75">({files.length})</span>
          </button>

          <button
            onClick={() => onSelectTab('diff')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
              activeTab === 'diff'
                ? 'bg-indigo-600 text-white'
                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>{t.tabDiff}</span>
            {modifiedFiles.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-400 text-[10px]">
                {modifiedFiles.length}
              </span>
            )}
          </button>

          <button
            onClick={() => onSelectTab('terminal')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
              activeTab === 'terminal'
                ? 'bg-indigo-600 text-white'
                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
            }`}
          >
            <TerminalIcon className="w-3.5 h-3.5" />
            <span>{t.tabTerminal}</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={handleExportZip}
            className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white hover:bg-zinc-200/60 dark:hover:bg-zinc-800 transition"
            title={lang === 'ar' ? 'تصدير المشروع كملف ZIP' : 'Export Workspace as ZIP'}
          >
            <Archive className="w-4 h-4" />
          </button>
          <button
            onClick={handleDownloadBundle}
            className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white hover:bg-zinc-200/60 dark:hover:bg-zinc-800 transition"
            title="Download Standalone HTML App"
          >
            <Download className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* TAB 1: LIVE PREVIEW */}
      {activeTab === 'preview' && (
        <div className="flex-1 flex flex-col min-h-0 bg-zinc-100 dark:bg-[#090b10]">
          {/* Browser Address & Viewport Bar */}
          <div className="px-3 py-1.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-end gap-2 bg-white dark:bg-[#12151e]">
            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={() => setViewport('desktop')}
                className={`p-1.5 rounded-lg ${
                  viewport === 'desktop'
                    ? 'bg-indigo-500/15 text-indigo-500'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title="Desktop View"
              >
                <Monitor className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setViewport('tablet')}
                className={`p-1.5 rounded-lg ${
                  viewport === 'tablet'
                    ? 'bg-indigo-500/15 text-indigo-500'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title="Tablet View"
              >
                <Tablet className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setViewport('mobile')}
                className={`p-1.5 rounded-lg ${
                  viewport === 'mobile'
                    ? 'bg-indigo-500/15 text-indigo-500'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title="Mobile View"
              >
                <Smartphone className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setPreviewKey((k) => k + 1)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                title="Reload Preview"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={handleOpenExternalPreview}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                title="Open in New Tab"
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
                title="Workspace Live Preview"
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
        <div className="flex-1 flex min-h-0" dir="ltr">
          {/* File Tree */}
          <div className="w-48 border-r border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#11141c] flex flex-col">
            <div className="px-3 py-2 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs font-semibold text-zinc-500">
              <span className="flex items-center gap-1.5">
                <FolderOpen className="w-3.5 h-3.5 text-indigo-500" />
                FILES
              </span>
              <button
                onClick={() => setAddingFile(!addingFile)}
                className="p-1 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300"
                title="New File"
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
                  aria-invalid={Boolean(fileError)}
                  className="w-full px-2 py-1 text-xs rounded bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 focus:outline-none"
                />
                {fileError && (
                  <p role="alert" className="text-[10px] text-red-500 leading-snug">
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
                    onClick={() => onSelectFile(file.path)}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-mono transition ${
                      selected
                        ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 font-semibold'
                        : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60'
                    }`}
                  >
                    <span className="truncate">{file.path}</span>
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
            {activeFile && (
              <>
                <div className="px-4 py-2 border-b border-zinc-800 flex items-center justify-between text-xs font-mono text-zinc-400 bg-[#10131c]">
                  <span>{activeFile.path}</span>
                  <span className="uppercase text-[10px] px-2 py-0.5 rounded bg-zinc-800 text-indigo-300">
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
          {/* Live GitHub Repo Card */}
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#131620] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className={`text-xs font-semibold ${githubInfo && githubInfo.synced === false ? 'text-amber-500' : 'text-emerald-500'}`}>
                  {githubInfo && githubInfo.synced === false
                    ? lang === 'ar'
                      ? '● GitHub API غير متاح حالياً'
                      : '● GitHub API currently unreachable'
                    : '● GitHub + ▲ Vercel Cloud Pipeline'}
                </div>
                <a
                  href={githubInfo?.htmlUrl || `https://github.com/${repoName}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm font-bold font-mono hover:text-indigo-400 transition"
                >
                  {githubInfo?.fullName || repoName} ↗
                </a>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono px-2.5 py-1 rounded-lg bg-indigo-500/15 text-indigo-400">
                  {githubInfo?.defaultBranch || 'main'}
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

            {githubInfo && githubInfo.synced === false && (
              <div className="text-[11px] text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2">
                {lang === 'ar'
                  ? `تعذّر جلب commits من GitHub API (${githubInfo.error || 'network-error'}). سيُعاد المحاولة تلقائياً.`
                  : `Could not fetch commits from the GitHub API (${githubInfo.error || 'network-error'}). Will retry automatically.`}
              </div>
            )}

            {githubInfo?.commits && githubInfo.commits.length > 0 && (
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
                      <GitCommit className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                      <code className="text-indigo-400">{c.sha}</code>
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
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold transition flex items-center gap-1.5"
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

            {modifiedFiles.map((f) => (
              <div
                key={f.path}
                className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden"
                dir="ltr"
              >
                <div className="px-3 py-1.5 bg-zinc-200/60 dark:bg-zinc-900 text-xs font-mono font-semibold">
                  M {f.path}
                </div>
                <pre className="p-3 bg-[#090b10] text-[11px] font-mono overflow-x-auto text-emerald-400 max-h-44">
                  {f.content
                    .split('\n')
                    .slice(0, 18)
                    .map((line) => `+ ${line}`)
                    .join('\n')}
                </pre>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: INTERACTIVE TERMINAL */}
      {activeTab === 'terminal' && (
        <div className="flex-1 flex flex-col bg-[#080a0f] text-zinc-200 font-mono text-xs p-4" dir="ltr">
          <div className="flex-1 overflow-y-auto space-y-1.5">
            <div className="text-emerald-400">
              celasay@workspace-sandbox:~/celasay ({branchName})$
            </div>
            <div className="text-zinc-500">
              Live read-only diagnostics — Type &apos;help&apos;, &apos;ls&apos;, &apos;git status&apos;, &apos;git log&apos;, &apos;checks&apos;, &apos;health&apos;, &apos;cat README.md&apos;, or &apos;clear&apos;. No shell execution.
            </div>
            {terminalLogs.map((line, i) => (
              <div
                key={i}
                className={
                  line.startsWith('$')
                    ? 'text-indigo-300 font-semibold pt-1'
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
              onChange={(e) => setTermInput(e.target.value)}
              placeholder="git status"
              className="flex-1 bg-transparent focus:outline-none text-zinc-100"
            />
          </form>
        </div>
      )}
    </aside>
  );
}
