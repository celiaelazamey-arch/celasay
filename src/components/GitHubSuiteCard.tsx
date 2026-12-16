'use client';

import React, { useState } from 'react';
import {
  FolderGit2,
  GitMerge,
  GitPullRequest,
  MessageSquarePlus,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Square,
} from 'lucide-react';
import { DEFAULT_REPO } from '@/data/arenaData';
import type { Language } from '@/types/arena';

export interface GitHubConnectorStatus {
  ok?: boolean;
  configured?: boolean;
  connected?: boolean;
  scope?: string;
  suiteGranted?: boolean;
  services?: Record<'repositories' | 'pull_requests' | 'issues' | 'actions', boolean>;
  missingScopes?: string[];
  accountEmail?: string | null;
  updatedAt?: string | null;
}

type SuiteTab = 'repos' | 'prs' | 'issues' | 'actions';

async function readJson(res: Response): Promise<Record<string, unknown>> {
  return (await res.json().catch(() => ({ error: `http-${res.status}` }))) as Record<
    string,
    unknown
  >;
}

export default function GitHubSuiteCard({
  lang,
  status,
}: {
  lang: Language;
  status: GitHubConnectorStatus | null;
}) {
  const ar = lang === 'ar';
  const [tab, setTab] = useState<SuiteTab>('repos');
  const [repo, setRepo] = useState(DEFAULT_REPO);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Record<string, unknown> | null>(null);

  // Repositories form state
  const [newRepoName, setNewRepoName] = useState('');
  const [newRepoDesc, setNewRepoDesc] = useState('');
  const [newRepoPrivate, setNewRepoPrivate] = useState(true);
  const [newBranchName, setNewBranchName] = useState('');
  const [baseBranch, setBaseBranch] = useState('main');

  // Pull Requests form state
  const [prTitle, setPrTitle] = useState('');
  const [prHead, setPrHead] = useState('');
  const [prBase, setPrBase] = useState('main');
  const [prBody, setPrBody] = useState('');
  const [prNumber, setPrNumber] = useState('');
  const [mergeMethod, setMergeMethod] = useState<'squash' | 'merge' | 'rebase'>('squash');
  const [mergeConfirmed, setMergeConfirmed] = useState(false);

  // Issues form state
  const [issueTitle, setIssueTitle] = useState('');
  const [issueBody, setIssueBody] = useState('');
  const [issueLabels, setIssueLabels] = useState('');
  const [issueNumber, setIssueNumber] = useState('');
  const [issueComment, setIssueComment] = useState('');

  // Actions form state
  const [workflowId, setWorkflowId] = useState('ci.yml');
  const [workflowRef, setWorkflowRef] = useState('main');
  const [workflowInputs, setWorkflowInputs] = useState('');
  const [runId, setRunId] = useState('');

  const services = status?.services;
  const ready = Boolean(status?.configured && status?.connected && status?.suiteGranted);

  const runRead = async (operation: string, extra: Record<string, string> = {}) => {
    setBusy(operation);
    setError(null);
    setResult(null);
    try {
      const qs = new URLSearchParams({ operation, ...extra });
      if (operation !== 'list_repositories' && repo.trim()) qs.set('repo', repo.trim());
      const res = await fetch(`/api/connectors/github/operations?${qs.toString()}`, {
        cache: 'no-store',
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(String(data.error || `http-${res.status}`));
      setResult(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'request-failed');
    } finally {
      setBusy(null);
    }
  };

  const runWrite = async (action: string, payload: Record<string, unknown>) => {
    setBusy(action);
    setError(null);
    setResult(null);
    try {
      const res = await fetch('/api/connectors/github/operations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...payload }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(String(data.error || `http-${res.status}`));
      setResult(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'request-failed');
    } finally {
      setBusy(null);
    }
  };

  const handleDispatch = async () => {
    let inputs: Record<string, string> | undefined;
    if (workflowInputs.trim()) {
      try {
        const parsed = JSON.parse(workflowInputs) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          setError(ar ? 'مدخلات سير العمل يجب أن تكون كائن JSON.' : 'Workflow inputs must be a JSON object.');
          return;
        }
        inputs = Object.fromEntries(
          Object.entries(parsed as Record<string, unknown>).map(([k, v]) => [k, String(v)])
        );
      } catch {
        setError(ar ? 'صيغة JSON غير صالحة لمدخلات سير العمل.' : 'Invalid JSON for workflow inputs.');
        return;
      }
    }
    await runWrite('dispatch_workflow', {
      repo: repo.trim(),
      workflowId: workflowId.trim(),
      ref: workflowRef.trim() || 'main',
      ...(inputs ? { inputs } : {}),
    });
  };

  if (!status?.configured || !status?.connected) {
    return null;
  }

  const tabs: { id: SuiteTab; label: string }[] = [
    { id: 'repos', label: ar ? 'المستودعات' : 'Repositories' },
    { id: 'prs', label: ar ? 'طلبات السحب' : 'Pull Requests' },
    { id: 'issues', label: ar ? 'المشكلات' : 'Issues' },
    { id: 'actions', label: ar ? 'سير العمل' : 'Actions' },
  ];

  const serviceLabels: { key: keyof NonNullable<GitHubConnectorStatus['services']>; label: string }[] = [
    { key: 'repositories', label: ar ? 'المستودعات' : 'repositories' },
    { key: 'pull_requests', label: ar ? 'طلبات السحب' : 'pull_requests' },
    { key: 'issues', label: ar ? 'المشكلات' : 'issues' },
    { key: 'actions', label: ar ? 'سير العمل والإجراءات' : 'actions' },
  ];

  return (
    <section
      className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white/70 dark:bg-[#0b0e14] p-3.5 space-y-3"
      aria-label={ar ? 'عمليات GitHub الشاملة' : 'GitHub Operations Suite'}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-800 dark:text-zinc-100">
            <ShieldCheck className={`w-3.5 h-3.5 ${ready ? 'text-emerald-400' : 'text-amber-400'}`} />
            <span>
              {ready
                ? ar
                  ? 'عمليات GitHub الشاملة — مفعّلة'
                  : 'GitHub Operations Suite — Ready'
                : ar
                ? 'عمليات GitHub الشاملة — تتطلب ترقية الصلاحيات'
                : 'GitHub Operations Suite — Scope upgrade required'}
            </span>
          </div>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 max-w-2xl">
            {ar
              ? 'نطاقات الترقية: repo + workflow (إدارة المستودعات، الفروع، طلبات السحب، المشكلات، وسير العمل). مستبعد عمداً: delete_repo وadmin:org.'
              : 'Upgrade scopes: repo + workflow (repositories, branches, pull requests, issues, and Actions). Intentionally excluded: delete_repo and admin:org.'}
          </p>
        </div>

        {!ready && (
          <a
            href="/api/connectors/github/connect?suite=1"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-brand-red-500 hover:bg-brand-red-400 text-white text-xs font-semibold transition"
          >
            <FolderGit2 className="w-3.5 h-3.5" />
            <span>
              {ar ? 'ترقية صلاحيات GitHub (repo + workflow)' : 'Upgrade GitHub permissions (repo + workflow)'}
            </span>
          </a>
        )}
      </div>

      {services ? (
        <div className="flex flex-wrap gap-1.5">
          {serviceLabels.map(({ key, label }) => {
            const granted = Boolean(services[key]);
            return (
              <span
                key={key}
                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  granted
                    ? 'bg-emerald-500/15 text-emerald-500 dark:text-emerald-400'
                    : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                }`}
              >
                {granted ? '✓' : '○'} {label}
              </span>
            );
          })}
        </div>
      ) : null}

      {ready ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={repo}
              onChange={(e) => setRepo(e.target.value)}
              placeholder="owner/repo"
              aria-label={ar ? 'المستودع (owner/repo)' : 'Repository (owner/repo)'}
              className="flex-1 min-w-[200px] rounded-md border border-zinc-300 dark:border-zinc-700 bg-transparent px-2.5 py-1.5 text-xs font-mono"
            />
            <div className="flex flex-wrap gap-1" role="tablist">
              {tabs.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  onClick={() => setTab(item.id)}
                  className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold transition ${
                    tab === item.id
                      ? 'bg-brand-red-500 text-white'
                      : 'border border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {tab === 'repos' && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void runRead('list_repositories')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-xs hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{ar ? 'قائمة المستودعات' : 'List repositories'}</span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void runRead('get_repository')}
                  className="px-2.5 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-xs hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50"
                >
                  {ar ? 'تفاصيل المستودع' : 'Get repository'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void runRead('list_branches')}
                  className="px-2.5 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-xs hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50"
                >
                  {ar ? 'الفروع' : 'List branches'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void runRead('list_commits', { branch: baseBranch.trim() || 'main' })}
                  className="px-2.5 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-xs hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50"
                >
                  {ar ? 'الالتزامات' : 'List commits'}
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-3 rounded-lg border border-zinc-200 dark:border-zinc-800 p-2.5">
                <input
                  value={newRepoName}
                  onChange={(e) => setNewRepoName(e.target.value)}
                  placeholder={ar ? 'اسم المستودع الجديد' : 'New repository name'}
                  className="rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1 text-xs"
                />
                <input
                  value={newRepoDesc}
                  onChange={(e) => setNewRepoDesc(e.target.value)}
                  placeholder={ar ? 'وصف (اختياري)' : 'Description (optional)'}
                  className="rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1 text-xs"
                />
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1 text-[11px]">
                    <input
                      type="checkbox"
                      checked={newRepoPrivate}
                      onChange={(e) => setNewRepoPrivate(e.target.checked)}
                    />
                    {ar ? 'خاص' : 'Private'}
                  </label>
                  <button
                    type="button"
                    disabled={Boolean(busy) || !newRepoName.trim()}
                    onClick={() =>
                      void runWrite('create_repository', {
                        name: newRepoName.trim(),
                        description: newRepoDesc.trim(),
                        private: newRepoPrivate,
                        autoInit: true,
                      })
                    }
                    className="px-2.5 py-1 rounded bg-zinc-900 dark:bg-zinc-800 text-white text-[11px] font-semibold disabled:opacity-50"
                  >
                    {ar ? 'إنشاء مستودع' : 'Create repo'}
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 p-2.5">
                <input
                  value={newBranchName}
                  onChange={(e) => setNewBranchName(e.target.value)}
                  placeholder={ar ? 'اسم الفرع الجديد' : 'New branch name'}
                  className="rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1 text-xs font-mono"
                />
                <input
                  value={baseBranch}
                  onChange={(e) => setBaseBranch(e.target.value)}
                  placeholder={ar ? 'من الفرع' : 'From branch'}
                  className="w-32 rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1 text-xs font-mono"
                />
                <button
                  type="button"
                  disabled={Boolean(busy) || !newBranchName.trim()}
                  onClick={() =>
                    void runWrite('create_branch', {
                      repo: repo.trim(),
                      branch: newBranchName.trim(),
                      fromBranch: baseBranch.trim() || 'main',
                    })
                  }
                  className="px-2.5 py-1 rounded bg-zinc-900 dark:bg-zinc-800 text-white text-[11px] font-semibold disabled:opacity-50"
                >
                  {ar ? 'إنشاء فرع' : 'Create branch'}
                </button>
              </div>
            </div>
          )}

          {tab === 'prs' && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void runRead('list_pull_requests', { state: 'open' })}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-xs disabled:opacity-50"
                >
                  <GitPullRequest className="w-3 h-3" />
                  <span>{ar ? 'طلبات السحب المفتوحة' : 'List open PRs'}</span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void runRead('list_pull_requests', { state: 'all' })}
                  className="px-2.5 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-xs disabled:opacity-50"
                >
                  {ar ? 'الكل' : 'List all PRs'}
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 rounded-lg border border-zinc-200 dark:border-zinc-800 p-2.5">
                <input
                  value={prTitle}
                  onChange={(e) => setPrTitle(e.target.value)}
                  placeholder={ar ? 'عنوان طلب السحب' : 'PR title'}
                  className="rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1 text-xs"
                />
                <div className="flex gap-2">
                  <input
                    value={prHead}
                    onChange={(e) => setPrHead(e.target.value)}
                    placeholder="head"
                    className="flex-1 rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1 text-xs font-mono"
                  />
                  <input
                    value={prBase}
                    onChange={(e) => setPrBase(e.target.value)}
                    placeholder="base"
                    className="w-24 rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1 text-xs font-mono"
                  />
                </div>
                <textarea
                  value={prBody}
                  onChange={(e) => setPrBody(e.target.value)}
                  placeholder={ar ? 'وصف طلب السحب' : 'PR body'}
                  rows={2}
                  className="sm:col-span-2 rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1 text-xs"
                />
                <button
                  type="button"
                  disabled={Boolean(busy) || !prTitle.trim() || !prHead.trim() || !prBase.trim()}
                  onClick={() =>
                    void runWrite('create_pull_request', {
                      repo: repo.trim(),
                      title: prTitle.trim(),
                      head: prHead.trim(),
                      base: prBase.trim(),
                      body: prBody,
                    })
                  }
                  className="justify-self-start px-2.5 py-1 rounded bg-zinc-900 dark:bg-zinc-800 text-white text-[11px] font-semibold disabled:opacity-50"
                >
                  {ar ? 'إنشاء طلب سحب' : 'Create PR'}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 p-2.5">
                <input
                  value={prNumber}
                  onChange={(e) => setPrNumber(e.target.value)}
                  placeholder={ar ? 'رقم PR' : 'PR #'}
                  className="w-20 rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1 text-xs font-mono"
                />
                <select
                  value={mergeMethod}
                  onChange={(e) => setMergeMethod(e.target.value as 'squash' | 'merge' | 'rebase')}
                  className="rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1 text-xs"
                >
                  <option value="squash">squash</option>
                  <option value="merge">merge</option>
                  <option value="rebase">rebase</option>
                </select>
                <label className="flex items-center gap-1 text-[11px]">
                  <input
                    type="checkbox"
                    checked={mergeConfirmed}
                    onChange={(e) => setMergeConfirmed(e.target.checked)}
                  />
                  {ar ? 'تأكيد الدمج' : 'Confirm merge'}
                </label>
                <button
                  type="button"
                  disabled={Boolean(busy) || !prNumber.trim() || !mergeConfirmed}
                  onClick={() =>
                    void runWrite('merge_pull_request', {
                      repo: repo.trim(),
                      pullNumber: Number.parseInt(prNumber, 10),
                      mergeMethod,
                      confirm: mergeConfirmed,
                    })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-brand-red-500 text-white text-[11px] font-semibold disabled:opacity-50"
                >
                  <GitMerge className="w-3 h-3" />
                  <span>{ar ? 'دمج PR' : 'Merge PR'}</span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(busy) || !prNumber.trim()}
                  onClick={() =>
                    void runWrite('update_pull_request', {
                      repo: repo.trim(),
                      pullNumber: Number.parseInt(prNumber, 10),
                      state: 'closed',
                    })
                  }
                  className="px-2.5 py-1 rounded border border-zinc-300 dark:border-zinc-700 text-[11px] disabled:opacity-50"
                >
                  {ar ? 'إغلاق PR' : 'Close PR'}
                </button>
              </div>
            </div>
          )}

          {tab === 'issues' && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void runRead('list_issues', { state: 'open' })}
                  className="px-2.5 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-xs disabled:opacity-50"
                >
                  {ar ? 'المشكلات المفتوحة' : 'List open issues'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void runRead('list_issues', { state: 'all' })}
                  className="px-2.5 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-xs disabled:opacity-50"
                >
                  {ar ? 'كل المشكلات' : 'List all issues'}
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 rounded-lg border border-zinc-200 dark:border-zinc-800 p-2.5">
                <input
                  value={issueTitle}
                  onChange={(e) => setIssueTitle(e.target.value)}
                  placeholder={ar ? 'عنوان المشكلة' : 'Issue title'}
                  className="rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1 text-xs"
                />
                <input
                  value={issueLabels}
                  onChange={(e) => setIssueLabels(e.target.value)}
                  placeholder={ar ? 'تسميات مفصولة بفواصل' : 'Labels (comma-separated)'}
                  className="rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1 text-xs"
                />
                <textarea
                  value={issueBody}
                  onChange={(e) => setIssueBody(e.target.value)}
                  placeholder={ar ? 'تفاصيل المشكلة' : 'Issue body'}
                  rows={2}
                  className="sm:col-span-2 rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1 text-xs"
                />
                <button
                  type="button"
                  disabled={Boolean(busy) || !issueTitle.trim()}
                  onClick={() =>
                    void runWrite('create_issue', {
                      repo: repo.trim(),
                      title: issueTitle.trim(),
                      body: issueBody,
                      labels: issueLabels
                        .split(',')
                        .map((item) => item.trim())
                        .filter(Boolean),
                    })
                  }
                  className="justify-self-start px-2.5 py-1 rounded bg-zinc-900 dark:bg-zinc-800 text-white text-[11px] font-semibold disabled:opacity-50"
                >
                  {ar ? 'إنشاء مشكلة' : 'Create issue'}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 p-2.5">
                <input
                  value={issueNumber}
                  onChange={(e) => setIssueNumber(e.target.value)}
                  placeholder={ar ? 'رقم #' : 'Issue #'}
                  className="w-20 rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1 text-xs font-mono"
                />
                <input
                  value={issueComment}
                  onChange={(e) => setIssueComment(e.target.value)}
                  placeholder={ar ? 'تعليق' : 'Comment'}
                  className="flex-1 min-w-[140px] rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1 text-xs"
                />
                <button
                  type="button"
                  disabled={Boolean(busy) || !issueNumber.trim() || !issueComment.trim()}
                  onClick={() =>
                    void runWrite('comment_issue', {
                      repo: repo.trim(),
                      issueNumber: Number.parseInt(issueNumber, 10),
                      body: issueComment,
                    })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-zinc-900 dark:bg-zinc-800 text-white text-[11px] font-semibold disabled:opacity-50"
                >
                  <MessageSquarePlus className="w-3 h-3" />
                  <span>{ar ? 'تعليق' : 'Comment'}</span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(busy) || !issueNumber.trim()}
                  onClick={() =>
                    void runWrite('update_issue', {
                      repo: repo.trim(),
                      issueNumber: Number.parseInt(issueNumber, 10),
                      state: 'closed',
                    })
                  }
                  className="px-2.5 py-1 rounded border border-zinc-300 dark:border-zinc-700 text-[11px] disabled:opacity-50"
                >
                  {ar ? 'إغلاق' : 'Close'}
                </button>
              </div>
            </div>
          )}

          {tab === 'actions' && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void runRead('list_workflows')}
                  className="px-2.5 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-xs disabled:opacity-50"
                >
                  {ar ? 'سير العمل' : 'List workflows'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void runRead('list_workflow_runs')}
                  className="px-2.5 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-xs disabled:opacity-50"
                >
                  {ar ? 'عمليات التشغيل' : 'List runs'}
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 rounded-lg border border-zinc-200 dark:border-zinc-800 p-2.5">
                <input
                  value={workflowId}
                  onChange={(e) => setWorkflowId(e.target.value)}
                  placeholder="ci.yml"
                  className="rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1 text-xs font-mono"
                />
                <input
                  value={workflowRef}
                  onChange={(e) => setWorkflowRef(e.target.value)}
                  placeholder="main"
                  className="rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1 text-xs font-mono"
                />
                <input
                  value={workflowInputs}
                  onChange={(e) => setWorkflowInputs(e.target.value)}
                  placeholder={ar ? 'مدخلات JSON (اختياري)' : 'JSON inputs (optional)'}
                  className="sm:col-span-2 rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1 text-xs font-mono"
                />
                <button
                  type="button"
                  disabled={Boolean(busy) || !workflowId.trim() || !workflowRef.trim()}
                  onClick={() => void handleDispatch()}
                  className="inline-flex items-center gap-1 justify-self-start px-2.5 py-1 rounded bg-zinc-900 dark:bg-zinc-800 text-white text-[11px] font-semibold disabled:opacity-50"
                >
                  <Play className="w-3 h-3" />
                  <span>{ar ? 'تشغيل سير العمل' : 'Dispatch workflow'}</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 p-2.5">
                <input
                  value={runId}
                  onChange={(e) => setRunId(e.target.value)}
                  placeholder={ar ? 'معرّف التشغيل Run ID' : 'Run ID'}
                  className="w-36 rounded border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1 text-xs font-mono"
                />
                <button
                  type="button"
                  disabled={Boolean(busy) || !runId.trim()}
                  onClick={() =>
                    void runWrite('rerun_workflow', {
                      repo: repo.trim(),
                      runId: Number.parseInt(runId, 10),
                      failedOnly: true,
                    })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-zinc-300 dark:border-zinc-700 text-[11px] disabled:opacity-50"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{ar ? 'إعادة تشغيل الفاشل' : 'Rerun failed jobs'}</span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(busy) || !runId.trim()}
                  onClick={() =>
                    void runWrite('cancel_workflow_run', {
                      repo: repo.trim(),
                      runId: Number.parseInt(runId, 10),
                    })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-brand-red-500/40 text-brand-red-400 text-[11px] disabled:opacity-50"
                >
                  <Square className="w-3 h-3" />
                  <span>{ar ? 'إلغاء التشغيل' : 'Cancel run'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="text-[11px] text-red-400">
          ⚠ {error}
        </div>
      ) : null}
      {result ? (
        <pre
          className="max-h-56 overflow-auto rounded-lg bg-zinc-950 p-2.5 text-[10px] leading-relaxed text-zinc-300"
          dir="ltr"
        >
          {JSON.stringify(result, null, 2)}
        </pre>
      ) : null}
    </section>
  );
}
