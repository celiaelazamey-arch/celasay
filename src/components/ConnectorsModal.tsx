'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Blocks,
  CheckCircle2,
  Wrench,
  ExternalLink,
  GitBranch,
  Rocket,
  Database,
  RefreshCw,
  Globe,
  Gauge,
} from 'lucide-react';
import { ChatSession, ConnectorApp, Language } from '@/types/arena';
import { DEFAULT_REPO } from '@/data/arenaData';
import { resolveVercelStatus, type VercelStatusResponse } from '@/lib/vercelStatus';
import { trapDialogFocus } from '@/lib/focusTrap';
import { syncSessionToCloud } from '@/lib/cloudSync';

interface ConnectorsModalProps {
  open: boolean;
  lang: Language;
  connectors: ConnectorApp[];
  activeSession?: ChatSession;
  ownerToken: string;
  /** Changes when the user signs in/out, so the cloud status is re-read. */
  authUserId: string | null;
  /** Access token of the signed-in user, or null when anonymous. */
  getAccessToken: () => Promise<string | null>;
  onClose: () => void;
  onToggleConnector: (slug: string) => void;
}

interface GithubData {
  synced?: boolean;
  error?: string;
  fullName?: string;
  defaultBranch?: string;
  htmlUrl?: string;
  commits?: { sha: string; message: string }[];
}

interface SupabaseData {
  connected?: boolean;
  liveReachable?: boolean;
  projectRef?: string;
  error?: string;
  hint?: string;
  sessions?: { id: string; title: string }[];
}

// Lists the cloud sessions of the signed-in account.
async function fetchSupabaseStatus(
  ownerToken: string,
  getAccessToken: () => Promise<string | null>
): Promise<SupabaseData | null> {
  try {
    const accessToken = await getAccessToken();
    const headers: Record<string, string> = { 'x-owner-token': ownerToken };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    const res = await fetch('/api/supabase', { headers, cache: 'no-store' });
    return (await res.json()) as SupabaseData;
  } catch {
    return null;
  }
}

export default function ConnectorsModal({
  open,
  lang,
  connectors,
  activeSession,
  ownerToken,
  authUserId,
  getAccessToken,
  onClose,
  onToggleConnector,
}: ConnectorsModalProps) {
  const [selectedSlug, setSelectedSlug] = useState<string | null>('supabase');
  const [ghData, setGhData] = useState<GithubData | null>(null);
  const [vercelData, setVercelData] = useState<VercelStatusResponse | null>(null);
  const [sbData, setSbData] = useState<SupabaseData | null>(null);
  const [syncingDb, setSyncingDb] = useState(false);
  const [syncSuccess, setSyncSuccess] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  // Accessibility: focus the dialog on open + Escape closes it.
  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => trapDialogFocus(dialogRef.current, e, onClose);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prevFocus?.focus?.();
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    // Every API route requires the signed-in user's access token.
    void (async () => {
      const token = await getAccessToken();
      const authHeader: Record<string, string> = token
        ? { Authorization: `Bearer ${token}` }
        : {};

      fetch(`/api/github?repo=${encodeURIComponent(DEFAULT_REPO)}`, { headers: authHeader })
        .then((r) => r.json())
        .then((d) => {
          if (!cancelled) setGhData(d);
        })
        .catch(() => null);

      fetch('/api/vercel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeader },
        body: JSON.stringify({ action: 'status' }),
      })
        .then((r) => r.json())
        .then((d) => {
          if (!cancelled) setVercelData(d);
        })
        .catch(() => {
          if (!cancelled) setVercelData({ configured: false, error: 'network-error' });
        });
    })();

    if (ownerToken) {
      fetchSupabaseStatus(ownerToken, getAccessToken).then((d) => {
        if (d && !cancelled) setSbData(d);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [open, ownerToken, authUserId, getAccessToken]);

  if (!open) return null;

  const inspected = connectors.find((c) => c.slug === selectedSlug) || null;

  const handleSyncToSupabase = async () => {
    if (!activeSession || syncingDb) return;
    setSyncingDb(true);
    setSyncSuccess(false);
    setSyncError(null);
    try {
      const result = await syncSessionToCloud({
        session: { ...activeSession },
        ownerToken,
        accessToken: await getAccessToken(),
      });
      const res = { status: result.status };
      const data = result.data as { error?: string } | null;
      if (result.ok) {
        setSyncSuccess(true);
        const refreshed = await fetchSupabaseStatus(ownerToken, getAccessToken);
        if (refreshed) setSbData(refreshed);
        setTimeout(() => setSyncSuccess(false), 3000);
      } else {
        setSyncError(
          data?.error === 'supabase-not-configured'
            ? lang === 'ar'
              ? 'المزامنة غير مهيأة: أضف SUPABASE_SERVICE_ROLE_KEY في بيئة الخادم وطبّق ملفات supabase/migrations'
              : 'Sync not configured: add SUPABASE_SERVICE_ROLE_KEY to the server environment and apply the SQL files in supabase/migrations'
            : lang === 'ar'
            ? `فشلت المزامنة: ${data?.error || `HTTP ${res.status}`}`
            : `Sync failed: ${data?.error || `HTTP ${res.status}`}`
        );
      }
    } catch {
      setSyncError(
        lang === 'ar' ? 'تعذّر الاتصال بخادم التطبيق' : 'Could not reach the app server'
      );
    } finally {
      setSyncingDb(false);
    }
  };

  const supabaseStatus = sbData?.liveReachable
    ? {
        color: 'text-emerald-400',
        border: 'border-emerald-500/30',
        bg: 'bg-emerald-500/[0.05]',
        labelAr: 'قاعدة بيانات Supabase PostgreSQL — متصلة',
        labelEn: 'Supabase PostgreSQL — Connected',
      }
    : {
        color: 'text-amber-400',
        border: 'border-amber-500/30',
        bg: 'bg-amber-500/[0.05]',
        labelAr: 'قاعدة بيانات Supabase — غير متصلة الآن',
        labelEn: 'Supabase database — currently not connected',
      };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={
          lang === 'ar' ? 'مركز التكامل السحابي' : 'Cloud Integration Center'
        }
        tabIndex={-1}
        className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12151e] text-zinc-900 dark:text-zinc-100 shadow-2xl overflow-hidden focus:outline-none"
      >
        <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
              <Blocks className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold">
                {lang === 'ar' ? 'مركز التكامل السحابي الموحّد' : 'Unified Cloud Integration Center'}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {lang === 'ar'
                  ? 'الربط الحي الفعلي: GitHub API وSupabase وVercel — بقية التطبيقات واجهات توضيحية (Demo) وليست متصلة بحساباتك'
                  : 'Live integrations: GitHub API, Supabase & Vercel — the remaining apps are illustrative demos, not connected to your accounts'}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
            className="p-2 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {/* 1. Live Vercel + Speed Insights + Domain Banner */}
          <div className="rounded-2xl border border-indigo-500/35 bg-gradient-to-r from-indigo-500/10 via-zinc-900/5 to-emerald-500/10 p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              {(() => {
                const vercelStatus = resolveVercelStatus(vercelData, lang);
                return (
                  <div
                    className={`flex flex-wrap items-center gap-2 text-xs font-bold ${
                      vercelStatus.isLive ? 'text-emerald-500' : 'text-amber-500'
                    }`}
                  >
                    <GitBranch className="w-3.5 h-3.5" />
                    <span>{vercelStatus.label}</span>
                    {vercelStatus.isLive && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-400 text-[10px]">
                        <Gauge className="w-3 h-3" />
                        Speed Insights Enabled
                      </span>
                    )}
                  </div>
                );
              })()}
              <div className="text-xs text-zinc-700 dark:text-zinc-200">
                {ghData && ghData.synced === false ? (
                  <span className="text-amber-500">
                    {lang === 'ar'
                      ? `GitHub API غير متاح حالياً (${ghData.error || 'network-error'})`
                      : `GitHub API currently unreachable (${ghData.error || 'network-error'})`}
                  </span>
                ) : (
                  <>
                    <span className="font-mono font-semibold">
                      {ghData?.fullName || DEFAULT_REPO}
                    </span>{' '}
                    <span className="text-zinc-400">·</span>{' '}
                    <span className="font-mono text-indigo-400">
                      branch: {ghData?.defaultBranch || 'main'}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(() => {
                const vercelStatus = resolveVercelStatus(vercelData, lang);
                if (!vercelStatus.isLive || !vercelStatus.url) return null;
                return (
                  <a
                    href={vercelStatus.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition shadow-sm"
                  >
                    <Rocket className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'فتح الموقع الحي' : 'Open Live App'}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                );
              })()}

              <a
                href="https://vercel.com/httpsgithubcomceliaelazamey-archcelapro2/celasay/settings/domains"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold transition"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'إدارة النطاق (Domains)' : 'Custom Domains'}</span>
              </a>
            </div>
          </div>

          {/* 2. Supabase PostgreSQL Cloud Persistence Card (honest status) */}
          <div className={`rounded-2xl border ${supabaseStatus.border} ${supabaseStatus.bg} p-4 flex flex-wrap items-center justify-between gap-4`}>
            <div className="space-y-1">
              <div className={`flex items-center gap-2 text-xs font-bold ${supabaseStatus.color}`}>
                <Database className="w-3.5 h-3.5" />
                <span>
                  {lang === 'ar' ? supabaseStatus.labelAr : supabaseStatus.labelEn}
                </span>
              </div>
              <div className="text-xs text-zinc-600 dark:text-zinc-300 font-mono">
                ref: {sbData?.projectRef || 'yqzhgogmtscoqejuxplv'} · tables:
                agent_sessions, agent_messages, workspace_files ·{' '}
                {sbData?.liveReachable
                  ? `${sbData?.sessions?.length ?? 0} cloud session(s)`
                  : sbData?.error || 'not connected'}
              </div>
              {!sbData?.liveReachable && sbData?.hint && (
                <div className="text-[11px] text-amber-500/90 font-sans max-w-xl leading-relaxed">
                  {sbData.hint}
                </div>
              )}
              {syncError && (
                <div role="alert" className="text-[11px] text-red-400 font-sans max-w-xl">
                  ⚠ {syncError}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSyncToSupabase}
                disabled={syncingDb}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingDb ? 'animate-spin' : ''}`} />
                <span>
                  {syncSuccess
                    ? lang === 'ar'
                      ? '✓ تمت المزامنة السحابية'
                      : '✓ Synced to Cloud'
                    : lang === 'ar'
                    ? 'مزامنة الجلسة مع Supabase'
                    : 'Sync Session to Supabase'}
                </span>
              </button>

              <a
                href="https://supabase.com/dashboard/project/yqzhgogmtscoqejuxplv/editor"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold transition"
              >
                <span>Table Editor</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          {/* 3. Connected Cloud Apps Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {connectors.map((app) => {
              const liveConnected =
                app.slug === 'supabase'
                  ? Boolean(sbData?.liveReachable)
                  : app.slug === 'vercel'
                  ? resolveVercelStatus(vercelData, lang).isLive
                  : app.slug === 'github'
                  ? app.connected
                  : false;
              return (
              <div
                key={app.slug}
                onClick={() =>
                  setSelectedSlug(selectedSlug === app.slug ? null : app.slug)
                }
                className={`rounded-2xl border p-4 cursor-pointer transition flex flex-col justify-between ${
                  selectedSlug === app.slug
                    ? 'border-indigo-500 ring-1 ring-indigo-500/40 bg-indigo-500/[0.04] dark:bg-[#181d2b]'
                    : app.enabled
                    ? 'border-emerald-500/40 bg-emerald-500/[0.03] dark:bg-[#161b26]'
                    : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0f1219] opacity-70'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="w-8 h-8 rounded-xl flex items-center justify-center text-xs font-extrabold text-zinc-950 shrink-0"
                        style={{ backgroundColor: app.badgeColor }}
                      >
                        {app.shortCode}
                      </span>
                      <div>
                        <div className="text-xs font-bold flex items-center gap-1.5">
                          <span>{lang === 'ar' ? app.nameAr : app.name}</span>
                          {app.enabled && !liveConnected && (
                            <span className="text-[9px] px-1.5 py-px rounded-full bg-amber-500/15 text-amber-500 font-semibold uppercase">
                              Demo
                            </span>
                          )}
                        </div>
                        <div
                          className={`text-[10px] flex items-center gap-1 ${
                            app.enabled && liveConnected
                              ? 'text-emerald-500'
                              : app.enabled
                              ? 'text-amber-500'
                              : 'text-zinc-400'
                          }`}
                        >
                          {app.enabled && liveConnected ? (
                            <>
                              <CheckCircle2 className="w-3 h-3" />
                              <span>
                                {lang === 'ar' ? 'متصل فعلياً (Live)' : 'Live · Connected'}
                              </span>
                            </>
                          ) : app.enabled ? (
                            <span>
                              {lang === 'ar'
                                ? 'مفعّل · واجهة توضيحية'
                                : 'Enabled · Demo interface'}
                            </span>
                          ) : (
                            <span>{lang === 'ar' ? 'موقوف' : 'Paused'}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleConnector(app.slug);
                      }}
                      aria-pressed={app.enabled}
                      aria-label={
                        lang === 'ar'
                          ? `تبديل ${app.nameAr}`
                          : `Toggle ${app.name}`
                      }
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

                  <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed mb-3">
                    {lang === 'ar' ? app.descriptionAr : app.description}
                  </p>
                </div>

                {app.liveResourceUrl && (
                  <a
                    href={app.liveResourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-[#0e1118] hover:bg-indigo-500/15 border border-zinc-200 dark:border-zinc-800 text-[11px] font-medium text-indigo-500 dark:text-indigo-400 transition"
                  >
                    <span className="truncate">
                      {app.liveResourceLabel || 'Open Resource'}
                    </span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                )}
              </div>
            );})}
          </div>

          {inspected && (
            <div className="rounded-2xl border border-indigo-500/30 bg-indigo-500/5 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-indigo-400">
                <Wrench className="w-3.5 h-3.5" />
                <span>
                  {lang === 'ar'
                    ? `أدوات MCP مقترحة لـ \`${inspected.slug}\` (توضيحية — غير مفعّلة فعلياً):`
                    : `Suggested MCP tools for \`${inspected.slug}\` (illustrative — not active):`}
                </span>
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