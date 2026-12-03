'use client';

import React, { useEffect, useState } from 'react';
import {
  X,
  Blocks,
  CheckCircle2,
  Wrench,
  ExternalLink,
  GitBranch,
  Rocket,
} from 'lucide-react';
import { ConnectorApp, Language } from '@/types/arena';
import { DEFAULT_REPO } from '@/data/arenaData';

interface ConnectorsModalProps {
  open: boolean;
  lang: Language;
  connectors: ConnectorApp[];
  onClose: () => void;
  onToggleConnector: (slug: string) => void;
}

export default function ConnectorsModal({
  open,
  lang,
  connectors,
  onClose,
  onToggleConnector,
}: ConnectorsModalProps) {
  const [selectedSlug, setSelectedSlug] = useState<string | null>('vercel');
  const [ghData, setGhData] = useState<{
    fullName?: string;
    defaultBranch?: string;
    htmlUrl?: string;
    commits?: { sha: string; message: string }[];
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    fetch(`/api/github?repo=${encodeURIComponent(DEFAULT_REPO)}`)
      .then((r) => r.json())
      .then((d) => setGhData(d))
      .catch(() => null);
  }, [open]);

  if (!open) return null;

  const inspected = connectors.find((c) => c.slug === selectedSlug) || null;
  const vercelImportUrl = `https://vercel.com/new/import?s=${encodeURIComponent(
    `https://github.com/${DEFAULT_REPO}`
  )}&project-name=celasay&framework=nextjs`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12151e] text-zinc-900 dark:text-zinc-100 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
              <Blocks className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold">
                {lang === 'ar'
                  ? 'مركز التكامل والتطبيقات المتصلة (MCP Connectors)'
                  : 'Connected Apps & MCP Integrations'}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {lang === 'ar'
                  ? 'تحكم في التطبيقات السحابية المفعّلة للوكيل الذكي في هذه الجلسة'
                  : 'Toggle which cloud tools and repositories the autonomous agent can invoke'}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Live GitHub <-> Vercel Integration Banner */}
          <div className="rounded-2xl border border-indigo-500/35 bg-gradient-to-r from-indigo-500/10 via-zinc-900/5 to-emerald-500/10 p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-500">
                <GitBranch className="w-3.5 h-3.5" />
                <span>
                  {lang === 'ar'
                    ? 'جسر التكامل النشط: GitHub ↔ Vercel'
                    : 'Active Pipeline: GitHub ↔ Vercel'}
                </span>
              </div>
              <div className="text-xs text-zinc-700 dark:text-zinc-200">
                <span className="font-mono font-semibold">
                  {ghData?.fullName || DEFAULT_REPO}
                </span>{' '}
                <span className="text-zinc-400">·</span>{' '}
                <span className="font-mono text-indigo-400">
                  branch: {ghData?.defaultBranch || 'main'}
                </span>{' '}
                <span className="text-zinc-400">·</span>{' '}
                <span className="font-mono text-emerald-400">
                  Vercel: celiaelazamey-7132
                </span>
              </div>
              {ghData?.commits?.[0] && (
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Latest merged commit:{' '}
                  <code className="text-indigo-400">{ghData.commits[0].sha}</code> —{' '}
                  {ghData.commits[0].message.split('\n')[0]}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={ghData?.htmlUrl || `https://github.com/${DEFAULT_REPO}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold transition"
              >
                <span>GitHub Repo</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>

              <a
                href={vercelImportUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition shadow-sm"
              >
                <Rocket className="w-3.5 h-3.5" />
                <span>
                  {lang === 'ar'
                    ? '▲ استيراد ونشر مباشر على Vercel'
                    : '▲ Deploy Repo on Vercel'}
                </span>
              </a>
            </div>
          </div>

          {/* Apps Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {connectors.map((app) => (
              <div
                key={app.slug}
                onClick={() =>
                  setSelectedSlug(selectedSlug === app.slug ? null : app.slug)
                }
                className={`rounded-2xl border p-4 cursor-pointer transition ${
                  selectedSlug === app.slug
                    ? 'border-indigo-500 ring-1 ring-indigo-500/40 bg-indigo-500/[0.04] dark:bg-[#181d2b]'
                    : app.enabled
                    ? 'border-emerald-500/40 bg-emerald-500/[0.03] dark:bg-[#161b26]'
                    : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0f1219] opacity-70'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="w-8 h-8 rounded-xl flex items-center justify-center text-xs font-extrabold text-zinc-950 shrink-0"
                      style={{ backgroundColor: app.badgeColor }}
                    >
                      {app.shortCode}
                    </span>
                    <div>
                      <div className="text-xs font-bold">
                        {lang === 'ar' ? app.nameAr : app.name}
                      </div>
                      <div className="text-[10px] text-emerald-500 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>{app.enabled ? 'Enabled' : 'Paused'}</span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleConnector(app.slug);
                    }}
                    className={`w-10 h-5 rounded-full relative transition ${
                      app.enabled ? 'bg-emerald-500' : 'bg-zinc-400 dark:bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${
                        app.enabled ? 'left-5' : 'left-0.5'
                      }`}
                    />
                  </button>
                </div>

                <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                  {lang === 'ar' ? app.descriptionAr : app.description}
                </p>
              </div>
            ))}
          </div>

          {inspected && (
            <div className="rounded-2xl border border-indigo-500/30 bg-indigo-500/5 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-indigo-400">
                <Wrench className="w-3.5 h-3.5" />
                <span>Available MCP Tools for `{inspected.slug}`:</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" dir="ltr">
                {inspected.tools.map((tool) => (
                  <div
                    key={tool.name}
                    className="px-3 py-2 rounded-xl bg-white dark:bg-[#0e1118] border border-zinc-200 dark:border-zinc-800 text-xs"
                  >
                    <code className="text-indigo-500 font-semibold">{tool.name}</code>
                    <div className="text-zinc-500 text-[11px] mt-0.5">
                      {tool.description}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
