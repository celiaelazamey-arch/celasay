'use client';

import React, { useState } from 'react';
import {
  Plus,
  Trophy,
  Search,
  Blocks,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  MessageSquare,
  Trash2,
  GitBranch,
  Globe,
  Sun,
  Moon,
  Sparkles,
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
  repoName: string;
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
  repoName,
}: SidebarProps) {
  const t = UI_STRINGS[lang];
  const [searchQuery, setSearchQuery] = useState('');

  const filteredSessions = sessions.filter((s) =>
    s.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <aside
      className={`flex flex-col border-e transition-all duration-200 select-none shrink-0 ${
        collapsed ? 'w-16' : 'w-72'
      } bg-white dark:bg-[#101217] border-zinc-200 dark:border-zinc-800/80 text-zinc-900 dark:text-zinc-100`}
    >
      {/* Header */}
      <div className="h-14 px-3 flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800/80">
        {!collapsed && (
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-cyan-500 flex items-center justify-center text-white shadow-sm shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="truncate">
              <div className="font-bold text-sm tracking-tight flex items-center gap-1.5">
                <span>Arena</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-indigo-500/15 text-indigo-500 dark:text-indigo-400 font-semibold">
                  AGENT
                </span>
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {t.brandSubtitle}
              </div>
            </div>
          </div>
        )}
        <button
          onClick={onToggleCollapse}
          title="Toggle Sidebar"
          className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800/70 transition mx-auto"
        >
          {collapsed ? (
            <PanelLeftOpen className="w-4 h-4" />
          ) : (
            <PanelLeftClose className="w-4 h-4" />
          )}
        </button>
      </div>

      {/* Primary New Chat Action */}
      <div className="p-3">
        <button
          onClick={() => {
            onNewSession();
            onSelectNav('chat');
          }}
          className={`w-full flex items-center justify-center gap-2 rounded-xl font-medium text-sm transition shadow-sm ${
            collapsed ? 'p-2.5' : 'px-3.5 py-2.5'
          } bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950`}
        >
          <Plus className="w-4 h-4 shrink-0" />
          {!collapsed && <span>{t.newChat}</span>}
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
          {!collapsed && <span>{t.leaderboard}</span>}
        </button>

        <button
          onClick={onOpenConnectors}
          className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/60 transition"
        >
          <span className="flex items-center gap-3">
            <Blocks className="w-4 h-4 shrink-0" />
            {!collapsed && <span>{t.connectedApps}</span>}
          </span>
          {!collapsed && (
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold">
              {enabledConnectorsCount}
            </span>
          )}
        </button>
      </nav>

      {/* Search & Session History */}
      {!collapsed && (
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
        {!collapsed &&
          filteredSessions.map((session) => {
            const isActive = session.id === activeSessionId && activeNav === 'chat';
            return (
              <div
                key={session.id}
                onClick={() => {
                  onSelectSession(session.id);
                  onSelectNav('chat');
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
                </div>
                {sessions.length > 1 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteSession(session.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-red-500/15 hover:text-red-500 transition"
                    title="Delete session"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
      </div>

      {/* Footer Sync & Controls */}
      <div className="p-2.5 border-t border-zinc-200 dark:border-zinc-800/80 space-y-1.5">
        {!collapsed && (
          <a
            href={`https://github.com/${repoName}`}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-900/90 border border-zinc-200 dark:border-zinc-800 hover:border-indigo-500/50 transition text-xs"
          >
            <div className="flex items-center gap-2 truncate">
              <GitBranch className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span className="truncate font-mono text-[11px]">{repoName}</span>
            </div>
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
          </a>
        )}

        <div className={`flex items-center ${collapsed ? 'flex-col gap-1.5' : 'justify-between gap-1'}`}>
          <button
            onClick={onToggleLang}
            className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-100 dark:bg-zinc-800/80 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition"
            title="Switch Language"
          >
            <Globe className="w-3.5 h-3.5 text-indigo-500" />
            {!collapsed && <span>{lang === 'ar' ? 'English' : 'العربية'}</span>}
          </button>

          <button
            onClick={onToggleDarkMode}
            className="p-2 rounded-lg bg-zinc-100 dark:bg-zinc-800/80 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition"
            title="Toggle Theme"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-zinc-600" />}
          </button>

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
  );
}
