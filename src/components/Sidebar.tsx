'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import {
  Plus,
  Trophy,
  Search,
  Blocks,
  Settings,
  ShieldCheck,
  PanelLeftClose,
  PanelLeftOpen,
  MessageSquare,
  Trash2,
  Globe,
  Sun,
  Moon,
  LogIn,
  CircleUser,
  X,
  Cloud,
  FileDiff,
} from 'lucide-react';
import { ChatSession, Language, NavSection } from '@/types/arena';
import { UI_STRINGS } from '@/data/arenaData';

interface SidebarProps {
  lang: Language;
  onToggleLang: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  activeNav: NavSection;
  onSelectNav: (nav: NavSection) => void;
  sessions: ChatSession[];
  activeSessionId: string;
  onSelectSession: (id: string) => void;
  onNewSession: () => void;
  onDeleteSession: (id: string) => void;
  enabledConnectorsCount: number;
  onOpenConnectors: () => void;
  onOpenSettings: () => void;
  /** Email (or id) of the signed-in user; null when signed out. */
  accountLabel: string | null;
  onOpenAuth: () => void;
  /** Mobile drawer state (<lg screens). */
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  cloudSyncedIds?: Set<string>;
}

export default function Sidebar({
  lang,
  onToggleLang,
  darkMode,
  onToggleDarkMode,
  collapsed,
  onToggleCollapse,
  activeNav,
  onSelectNav,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewSession,
  onDeleteSession,
  enabledConnectorsCount,
  onOpenConnectors,
  onOpenSettings,
  accountLabel,
  onOpenAuth,
  mobileOpen = false,
  onCloseMobile,
  cloudSyncedIds,
}: SidebarProps) {
  const t = UI_STRINGS[lang];
  const [searchQuery, setSearchQuery] = useState('');

  const filteredSessions = sessions.filter((s) =>
    s.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <>
    {mobileOpen && (
      <button
        type="button"
        aria-label={lang === 'ar' ? 'إغلاق القائمة' : 'Close navigation'}
        onClick={onCloseMobile}
        className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px] lg:hidden"
      />
    )}
    <aside
      className={`flex flex-col border-e transition-transform lg:transition-[width] duration-200 select-none shrink-0
        fixed inset-y-0 start-0 z-50 w-72 lg:static lg:z-auto lg:translate-x-0 rtl:lg:translate-x-0
        ${mobileOpen ? 'translate-x-0 rtl:translate-x-0' : '-translate-x-full rtl:translate-x-full'}
        ${collapsed ? 'lg:w-16' : 'lg:w-72'}
        bg-white dark:bg-[#101217] border-zinc-200 dark:border-zinc-800/80 text-zinc-900 dark:text-zinc-100`}
    >
      {/* Header */}
      <div className="h-14 px-3 flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800/80">
        {(!collapsed || mobileOpen) && (
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="celasay-logo-frame h-11 w-[6.4rem] shrink-0 overflow-hidden rounded-xl">
              <Image src="/celasay-logo.webp" alt="celasay.pro" width={192} height={128} className="h-full w-full object-contain mix-blend-lighten" priority />
            </div>
          </div>
        )}
        <button
          onClick={() => {
            if (typeof window !== 'undefined' && window.innerWidth < 1024) onCloseMobile?.();
            else onToggleCollapse();
          }}
          title="Toggle Sidebar"
          className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800/70 transition mx-auto"
        >
          <span className="hidden lg:inline-flex">
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </span>
          <X className="w-4 h-4 lg:hidden" />
        </button>
      </div>

      {/* Primary New Chat Action */}
      <div className="p-3">
        <button
          onClick={() => {
            onNewSession();
            onSelectNav('chat');
            onCloseMobile?.();
          }}
          className={`celasay-kinetic-button w-full flex items-center justify-center gap-2 rounded-xl font-medium text-sm transition shadow-sm ${
            collapsed ? 'p-2.5' : 'px-3.5 py-2.5'
          } bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950`}
        >
          <Plus className="w-4 h-4 shrink-0" />
          {(!collapsed || mobileOpen) && <span>{t.newChat}</span>}
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="px-2.5 space-y-1">
        <button
          onClick={() => onSelectNav('leaderboard')}
          className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm transition ${
            activeNav === 'leaderboard'
              ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-semibold'
              : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/60'
          }`}
        >
          <Trophy className="w-4 h-4 shrink-0" />
          {(!collapsed || mobileOpen) && <span>{t.leaderboard}</span>}
        </button>

        <button
          onClick={onOpenConnectors}
          className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/60 transition"
        >
          <span className="flex items-center gap-3">
            <Blocks className="w-4 h-4 shrink-0" />
            {(!collapsed || mobileOpen) && <span>{t.connectedApps}</span>}
          </span>
          {(!collapsed || mobileOpen) && (
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold">
              {enabledConnectorsCount}
            </span>
          )}
        </button>
      </nav>

      {/* Search & Session History */}
      {(!collapsed || mobileOpen) && (
        <div className="px-3 mt-4 mb-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute top-2.5 start-3 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.searchHistory}
              className="w-full ps-8 pe-3 py-1.5 text-xs rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:outline-none focus:border-indigo-500 text-zinc-800 dark:text-zinc-200 placeholder-zinc-400"
            />
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-2.5 py-1 space-y-1">
        {(!collapsed || mobileOpen) &&
          filteredSessions.map((session) => {
            const isActive = session.id === activeSessionId && activeNav === 'chat';
            return (
              <div
                key={session.id}
                onClick={() => {
                  onSelectSession(session.id);
                  onSelectNav('chat');
                  onCloseMobile?.();
                }}
                className={`group flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs cursor-pointer transition ${
                  isActive
                    ? 'bg-zinc-200/80 dark:bg-zinc-800/90 text-zinc-950 dark:text-white font-medium'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/50'
                }`}
              >
                <div className="flex items-center gap-2.5 truncate">
                  <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-75" />
                  <span className="truncate">{session.title}</span>
                  {cloudSyncedIds?.has(session.id) && (
                    <Cloud
                      className="w-3 h-3 text-emerald-500 shrink-0"
                      aria-label={lang === 'ar' ? 'مزامنة سحابياً' : 'Cloud synced'}
                    />
                  )}
                </div>
                {sessions.length > 1 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteSession(session.id);
                    }}
                    className="opacity-100 lg:opacity-0 lg:group-hover:opacity-100 focus-visible:opacity-100 p-1 rounded hover:bg-red-500/15 hover:text-red-500 transition"
                    title="Delete session"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
      </div>

      {/* Footer Controls */}
      <div className="p-2.5 border-t border-zinc-200 dark:border-zinc-800/80">
        <button
          onClick={onOpenAuth}
          title={accountLabel ? `${t.account}: ${accountLabel}` : t.signIn}
          aria-label={accountLabel ? `${t.account}: ${accountLabel}` : t.signIn}
          className={`w-full mb-2 flex items-center gap-2 rounded-lg text-xs font-medium transition ${
            collapsed ? 'justify-center p-2' : 'px-2.5 py-2'
          } ${
            accountLabel
              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20'
              : 'bg-indigo-600 hover:bg-indigo-500 text-white'
          }`}
        >
          {accountLabel ? (
            <CircleUser className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <LogIn className="w-3.5 h-3.5 shrink-0" />
          )}
          {(!collapsed || mobileOpen) && (
            <span className="truncate" dir={accountLabel ? 'ltr' : undefined}>
              {accountLabel || t.signIn}
            </span>
          )}
        </button>
        <div className={`flex items-center ${collapsed ? 'flex-col gap-1.5' : 'justify-between gap-1'}`}>
          <button
            onClick={onToggleLang}
            className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-100 dark:bg-zinc-800/80 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition"
            title="Switch Language"
          >
            <Globe className="w-3.5 h-3.5 text-indigo-500" />
            {(!collapsed || mobileOpen) && <span>{lang === 'ar' ? 'English' : 'العربية'}</span>}
          </button>

          <button
            onClick={onToggleDarkMode}
            className="p-2 rounded-lg bg-zinc-100 dark:bg-zinc-800/80 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition"
            title="Toggle Theme"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-zinc-600" />}
          </button>

          {/* مدخل حالة الحراس: الأدلة المقيسة في مكان يصل إليه المستخدم. */}
          <a
            href="/tools/diff"
            data-testid="diff-tool-link"
            className="p-2 rounded-lg bg-zinc-100 dark:bg-zinc-800/80 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition"
            title={lang === 'ar' ? 'أداة مقارنة الفروق' : 'Diff checker'}
          >
            <FileDiff className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
          </a>

          <a
            href="/system"
            data-testid="system-link"
            className="p-2 rounded-lg bg-zinc-100 dark:bg-zinc-800/80 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition"
            title={t.settings === 'الإعدادات' ? 'حالة الحراس والأدلة' : 'Guard status & evidence'}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          </a>

          <button
            onClick={onOpenSettings}
            className="p-2 rounded-lg bg-zinc-100 dark:bg-zinc-800/80 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition"
            title={t.settings}
          >
            <Settings className="w-3.5 h-3.5 text-zinc-600 dark:text-zinc-300" />
          </button>
        </div>
      </div>
    </aside>
    </>
  );
}
