'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  Blocks,
  ChevronDown,
  CircleUser,
  Cloud,
  Compass,
  FileDiff,
  FileText,
  FolderKanban,
  FolderOpen,
  Globe,
  GraduationCap,
  Layers,
  LayoutTemplate,
  LogIn,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  SearchCheck,
  Server,
  Settings,
  ShieldCheck,
  Sun,
  Trash2,
  Trophy,
  Workflow,
  X,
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
  onOpenWorkspace: () => void;
  onStartTemplate: (prompt: string) => void;
  onOpenSettings: () => void;
  accountLabel: string | null;
  onOpenAuth: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  cloudSyncedIds?: Set<string>;
}

const exploreItems = {
  ar: [
    { label: 'بناء تطبيق أو موقع', icon: LayoutTemplate, prompt: 'ساعدني في بناء تطبيق أو موقع متكامل. ابدأ بسؤالي عن الهدف والجمهور والمحتوى.' },
    { label: 'تحليل وبحث', icon: SearchCheck, prompt: 'ساعدني في بحث وتحليل موضوع. اسألني عن الموضوع والقرار الذي أريد الوصول إليه.' },
    { label: 'مسودة بريد أو مستند', icon: FileText, prompt: 'ساعدني في إعداد مسودة بريد أو مستند احترافي. اسألني عن الجمهور والهدف والنبرة.' },
    { label: 'فحص مشروع', icon: ShieldCheck, prompt: 'راجع مشروعي الحالي للجودة والأمان وتجربة المستخدم، ثم رتب التحسينات حسب الأولوية.' },
  ],
  en: [
    { label: 'Build an app or website', icon: LayoutTemplate, prompt: 'Help me build a complete app or website. Start by asking about the goal, audience, and content.' },
    { label: 'Analyze and research', icon: SearchCheck, prompt: 'Help me research and analyze a topic. Ask what topic and decision I need to reach.' },
    { label: 'Draft an email or document', icon: FileText, prompt: 'Help me prepare a professional email or document. Ask about the audience, goal, and tone.' },
    { label: 'Review a project', icon: ShieldCheck, prompt: 'Review my current project for quality, security, and user experience, then prioritize improvements.' },
  ],
};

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
  onOpenWorkspace,
  onStartTemplate,
  onOpenSettings,
  accountLabel,
  onOpenAuth,
  mobileOpen = false,
  onCloseMobile,
  cloudSyncedIds,
}: SidebarProps) {
  const t = UI_STRINGS[lang];
  const expanded = !collapsed || mobileOpen;
  const [searchQuery, setSearchQuery] = useState('');
  const [historyOpen, setHistoryOpen] = useState(true);

  const filteredSessions = useMemo(
    () => sessions.filter((session) => session.title.toLowerCase().includes(searchQuery.toLowerCase())),
    [searchQuery, sessions]
  );
  const activeSession = sessions.find((session) => session.id === activeSessionId) ?? sessions[0];
  const mobileNavRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const closeMobileRef = useRef(onCloseMobile);

  useEffect(() => {
    closeMobileRef.current = onCloseMobile;
  }, [onCloseMobile]);

  useEffect(() => {
    if (!mobileOpen) return;

    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMobileRef.current?.();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = mobileNavRef.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, [mobileOpen]);

  const closeMobile = () => onCloseMobile?.();
  const selectChat = () => {
    onSelectNav('chat');
    closeMobile();
  };

  return (
    <>
      {mobileOpen && (
        <button
          type="button"
          aria-label={lang === 'ar' ? 'إغلاق القائمة' : 'Close navigation'}
          onClick={closeMobile}
          className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px] lg:hidden"
        />
      )}

      <aside
        ref={mobileNavRef}
        data-testid="sidebar"
        role={mobileOpen ? 'dialog' : undefined}
        aria-modal={mobileOpen || undefined}
        aria-label={lang === 'ar' ? 'التنقل الرئيسي' : 'Main navigation'}
        className={`fixed inset-y-0 start-0 z-50 flex w-[18.5rem] shrink-0 select-none flex-col border-e text-zinc-900 transition-transform duration-200 dark:text-zinc-100 lg:static lg:z-auto lg:translate-x-0 lg:transition-[width] rtl:lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0 rtl:translate-x-0' : '-translate-x-full rtl:translate-x-full'
        } ${collapsed ? 'lg:w-[4.5rem]' : 'lg:w-[18.5rem]'} bg-white dark:bg-[#0d0e10] border-zinc-200 dark:border-brand-silver-800/80`}
      >
        <div className="flex h-16 shrink-0 items-center justify-between gap-2 px-3">
          {expanded && (
            <Link
              href="/"
              onClick={() => {
                onSelectNav('chat');
                selectChat();
              }}
              className="flex min-w-0 items-center gap-2.5"
              aria-label={lang === 'ar' ? 'Celasay — الصفحة الرئيسية' : 'Celasay — home'}
            >
              <span className="celasay-logo-frame aspect-[3/2] w-[3.75rem] shrink-0">
                {/* ratio matches the artwork, so nothing is letterboxed */}
                <Image
                  src="/celasay-logo.webp"
                  alt="Celasay"
                  width={180}
                  height={120}
                  sizes="60px"
                  className="h-full w-full object-contain"
                  priority
                />
              </span>
              <span className="min-w-0 border-s border-zinc-200 ps-2.5 dark:border-brand-silver-800">
                <span className="block truncate text-[11px] font-semibold leading-4 tracking-[-0.01em] text-zinc-900 dark:text-zinc-100">
                  AI Workspace
                </span>
                <span className="block truncate text-[10px] leading-4 text-zinc-500 dark:text-brand-silver-500">
                  {t.brandSubtitle}
                </span>
              </span>
            </Link>
          )}
          <button
            ref={closeButtonRef}
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined' && window.innerWidth < 1024) closeMobile();
              else onToggleCollapse();
            }}
            aria-label={mobileOpen
              ? lang === 'ar' ? 'إغلاق القائمة' : 'Close navigation'
              : lang === 'ar' ? 'طي الشريط الجانبي' : 'Toggle sidebar'}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-950 dark:text-brand-silver-500 dark:hover:bg-white/[.06] dark:hover:text-white"
          >
            <span className="hidden lg:inline-flex">
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </span>
            <X className="h-4 w-4 lg:hidden" />
          </button>
        </div>

        <div className="px-3 pb-3">
          <button
            type="button"
            onClick={() => {
              onNewSession();
              selectChat();
            }}
            aria-label={t.newChat}
            className={`celasay-primary-action flex w-full items-center justify-center gap-2 rounded-md font-semibold text-white ${expanded ? 'px-4 py-2.5 text-[13px]' : 'p-2.5'}`}
          >
            <Plus className="h-4 w-4 shrink-0" strokeWidth={2.25} />
            {expanded && <span>{t.newChat}</span>}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-3">
          <nav className="space-y-5">
            <section aria-labelledby="workspace-nav-heading">
              {expanded && (
                <h2 id="workspace-nav-heading" className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[.16em] text-zinc-400 dark:text-brand-silver-600">
                  {lang === 'ar' ? 'مساحتك' : 'Your space'}
                </h2>
              )}
              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    onOpenWorkspace();
                    onSelectNav('library');
                    closeMobile();
                  }}
                  aria-label={lang === 'ar' ? 'المكتبة والملفات' : 'Library and files'}
                  className={`group flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm transition ${
                    activeNav === 'library'
                      ? 'bg-zinc-100 font-semibold text-zinc-950 dark:bg-white/[.06] dark:text-white'
                      : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[.055] dark:hover:text-white'
                  }`}
                >
                  <FolderOpen className={`h-4 w-4 shrink-0 ${activeNav === 'library' ? 'text-brand-red-500' : 'text-zinc-400 group-hover:text-brand-red-500'}`} />
                  {expanded && <span>{lang === 'ar' ? 'المكتبة والملفات' : 'Library & files'}</span>}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenConnectors();
                    onSelectNav('plugins');
                    closeMobile();
                  }}
                  aria-label={lang === 'ar' ? 'الموصلات والمهارات' : 'Connectors and skills'}
                  className={`group flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm transition ${
                    activeNav === 'plugins'
                      ? 'bg-zinc-100 font-semibold text-zinc-950 dark:bg-white/[.06] dark:text-white'
                      : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[.055] dark:hover:text-white'
                  }`}
                >
                  <Blocks className={`h-4 w-4 shrink-0 ${activeNav === 'plugins' ? 'text-brand-red-500' : 'text-zinc-400 group-hover:text-brand-red-500'}`} />
                  {expanded && (
                    <>
                      <span className="flex-1 text-start">{lang === 'ar' ? 'الموصلات والمهارات' : 'Connectors & skills'}</span>
                      <span className="inline-flex items-center gap-1.5 rounded bg-zinc-100 px-2 py-0.5 font-mono text-[10px] font-medium text-zinc-500 dark:bg-white/[.06] dark:text-brand-silver-400">
                        {enabledConnectorsCount > 0 && <span className="live-pulse-dot" />}
                        <span>{enabledConnectorsCount}</span>
                      </span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSelectNav('automations');
                    closeMobile();
                  }}
                  aria-label={lang === 'ar' ? 'الأتمتة والمهام المجدولة' : 'Automations'}
                  className={`group flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm transition ${
                    activeNav === 'automations'
                      ? 'bg-zinc-100 font-semibold text-zinc-950 dark:bg-white/[.06] dark:text-white'
                      : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[.055] dark:hover:text-white'
                  }`}
                >
                  <Workflow className={`h-4 w-4 shrink-0 ${activeNav === 'automations' ? 'text-brand-red-500' : 'text-zinc-400 group-hover:text-brand-red-500'}`} />
                  {expanded && <span>{lang === 'ar' ? 'الأتمتة والمهام المجدولة' : 'Automations'}</span>}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSelectNav('sandboxes');
                    closeMobile();
                  }}
                  aria-label={lang === 'ar' ? 'بيئات التنفيذ المعزولة' : 'Sandboxed computers'}
                  className={`group flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm transition ${
                    activeNav === 'sandboxes'
                      ? 'bg-zinc-100 font-semibold text-zinc-950 dark:bg-white/[.06] dark:text-white'
                      : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[.055] dark:hover:text-white'
                  }`}
                >
                  <Server className={`h-4 w-4 shrink-0 ${activeNav === 'sandboxes' ? 'text-brand-red-500' : 'text-zinc-400 group-hover:text-brand-red-500'}`} />
                  {expanded && (
                    <>
                      <span className="flex-1 text-start">{lang === 'ar' ? 'البيئات المعزولة الآمنة' : 'Sandboxed Computers'}</span>
                      <span className="live-pulse-dot ms-auto" title={lang === 'ar' ? 'الحاوية نشطة ومعزولة' : 'Container active and isolated'} />
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenWorkspace();
                    selectChat();
                  }}
                  aria-label={lang === 'ar' ? 'المشاريع' : 'Projects'}
                  className="group flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[.055] dark:hover:text-white"
                >
                  <FolderKanban className="h-4 w-4 shrink-0 text-zinc-400 group-hover:text-brand-red-500" />
                  {expanded && <span>{lang === 'ar' ? 'المشاريع' : 'Projects'}</span>}
                </button>
                <Link
                  href="/learn"
                  onClick={closeMobile}
                  aria-label={lang === 'ar' ? 'مسارات التعلم' : 'Learning paths'}
                  className="group flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[.055] dark:hover:text-white"
                >
                  <GraduationCap className="h-4 w-4 shrink-0 text-zinc-400 group-hover:text-brand-red-500" />
                  {expanded && <span>{lang === 'ar' ? 'مسارات التعلم' : 'Learning paths'}</span>}
                </Link>
                <Link
                  href="/manus-tour"
                  onClick={closeMobile}
                  aria-label={lang === 'ar' ? 'جولة مانوس' : 'Manus tour'}
                  className="group flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[.055] dark:hover:text-white"
                >
                  <Compass className="h-4 w-4 shrink-0 text-zinc-400 group-hover:text-brand-red-500" />
                  {expanded && <span>{lang === 'ar' ? 'جولة مانوس' : 'Manus tour'}</span>}
                </Link>
              </div>
              {expanded && activeSession && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenWorkspace();
                    selectChat();
                  }}
                  className="mx-2 mt-2 flex w-[calc(100%-1rem)] items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50/80 px-3 py-2 text-start dark:border-white/[.07] dark:bg-white/[.025]"
                >
                  <span className="grid h-7 w-7 place-items-center rounded bg-brand-red-500/10 font-mono text-[11px] font-semibold text-brand-red-500">C</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">{activeSession.repo}</span>
                    <span className="block truncate text-[9px] text-zinc-400">{activeSession.branch}</span>
                  </span>
                </button>
              )}
            </section>

            {expanded && (
              <section aria-labelledby="explore-heading">
                <h2 id="explore-heading" className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[.16em] text-zinc-400 dark:text-brand-silver-600">
                  {lang === 'ar' ? 'استكشاف سريع' : 'Quick explore'}
                </h2>
                <div className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectNav('research');
                      closeMobile();
                    }}
                    aria-label={lang === 'ar' ? 'البحث الواسع المتوازي' : 'Wide parallel research'}
                    className={`group flex w-full items-center gap-3 rounded-md px-3 py-2 text-start text-xs transition ${
                      activeNav === 'research'
                        ? 'bg-zinc-100 font-semibold text-zinc-950 dark:bg-white/[.06] dark:text-white'
                        : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-500 dark:hover:bg-white/[.05] dark:hover:text-zinc-200'
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5 shrink-0 text-brand-red-500" />
                    <span className="flex-1">{lang === 'ar' ? 'البحث الواسع المتوازي' : 'Wide Parallel Research'}</span>
                    <span className="live-pulse-dot" />
                  </button>
                  {exploreItems[lang].map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => {
                          onStartTemplate(item.prompt);
                          selectChat();
                        }}
                        className="group flex w-full items-center gap-3 rounded-md px-3 py-2 text-start text-xs text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950 dark:text-brand-silver-500 dark:hover:bg-white/[.05] dark:hover:text-zinc-200"
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0 group-hover:text-brand-red-500" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            <section aria-labelledby="tasks-heading">
              <button
                type="button"
                onClick={() => setHistoryOpen((open) => !open)}
                aria-expanded={historyOpen}
                className={`flex w-full items-center rounded-md px-3 py-2 text-xs font-medium text-zinc-500 hover:bg-zinc-100 dark:text-zinc-500 dark:hover:bg-white/[.05] ${expanded ? 'justify-between' : 'justify-center'}`}
              >
                <span className="flex items-center gap-2.5">
                  <MessageSquare className="h-3.5 w-3.5" />
                  {expanded && <span id="tasks-heading">{lang === 'ar' ? 'المهام السابقة' : 'Previous tasks'}</span>}
                </span>
                {expanded && <ChevronDown className={`h-3.5 w-3.5 transition ${historyOpen ? '' : '-rotate-90 rtl:rotate-90'}`} />}
              </button>

              {expanded && historyOpen && (
                <div className="mt-1">
                  <label className="relative mb-1.5 block px-1">
                    <Search className="pointer-events-none absolute start-3 top-2.5 h-3.5 w-3.5 text-zinc-400" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      placeholder={t.searchHistory}
                      aria-label={t.searchHistory}
                      className="w-full rounded-md border border-transparent bg-zinc-100 py-2 pe-3 ps-8 text-xs text-zinc-800 outline-none transition focus:border-brand-red-500/50 dark:bg-white/[.04] dark:text-zinc-200"
                    />
                  </label>
                  <div className="space-y-0.5">
                    {filteredSessions.map((session) => {
                      const active = session.id === activeSessionId && activeNav === 'chat';
                      return (
                        <div
                          key={session.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            onSelectSession(session.id);
                            selectChat();
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              onSelectSession(session.id);
                              selectChat();
                            }
                          }}
                          className={`group flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-xs transition ${active ? 'bg-zinc-100 font-semibold text-zinc-950 dark:bg-white/[.06] dark:text-white' : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-500 dark:hover:bg-white/[.045] dark:hover:text-zinc-200'}`}
                        >
                          <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-70" />
                          <span className="min-w-0 flex-1 truncate">{session.title}</span>
                          {cloudSyncedIds?.has(session.id) && <Cloud className="h-3 w-3 shrink-0 text-emerald-500" aria-label={lang === 'ar' ? 'متزامنة سحابياً' : 'Cloud synced'} />}
                          {sessions.length > 1 && (
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                onDeleteSession(session.id);
                              }}
                              aria-label={lang === 'ar' ? ['حذف', session.title].join(' ') : ['Delete', session.title].join(' ')}
                              className="rounded p-1 opacity-100 hover:bg-red-500/10 hover:text-red-500 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          </nav>
        </div>

        <div className="shrink-0 border-t border-zinc-200 p-2 dark:border-brand-silver-800/80">
          <button
            type="button"
            onClick={() => onSelectNav('leaderboard')}
            aria-label={t.leaderboard}
            className={`mb-1 flex w-full items-center gap-3 rounded-md px-3 py-2 text-xs ${activeNav === 'leaderboard' ? 'bg-zinc-100 font-semibold text-zinc-950 dark:bg-white/[.06] dark:text-white' : 'text-zinc-500 hover:bg-zinc-100 dark:text-zinc-500 dark:hover:bg-white/[.05]'}`}
          >
            <Trophy className="h-3.5 w-3.5 shrink-0" />
            {expanded && <span>{t.leaderboard}</span>}
          </button>
          <button
            type="button"
            onClick={onOpenAuth}
            title={accountLabel ? `${t.account}: ${accountLabel}` : t.signIn}
            aria-label={accountLabel ? `${t.account}: ${accountLabel}` : t.signIn}
            className={`mb-2 flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/[.05] ${expanded ? '' : 'justify-center'}`}
          >
            {accountLabel ? <CircleUser className="h-4 w-4 shrink-0 text-emerald-500" /> : <LogIn className="h-4 w-4 shrink-0" />}
            {expanded && <span className="truncate" dir={accountLabel ? 'ltr' : undefined}>{accountLabel || t.signIn}</span>}
          </button>
          <div className={`flex items-center gap-1 ${expanded ? '' : 'flex-col'}`}>
            <button type="button" onClick={onToggleLang} aria-label={lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'} className="grid h-8 min-w-8 flex-1 place-items-center rounded-md bg-zinc-100 text-zinc-500 transition hover:text-zinc-950 dark:bg-white/[.05] dark:text-zinc-400 dark:hover:text-white">
              {expanded ? <span className="flex items-center gap-1.5 text-[10px] font-semibold"><Globe className="h-3.5 w-3.5" />{lang === 'ar' ? 'English' : 'العربية'}</span> : <Globe className="h-3.5 w-3.5" />}
            </button>
            <button type="button" onClick={onToggleDarkMode} aria-label={lang === 'ar' ? 'تبديل المظهر' : 'Toggle theme'} className="grid h-8 w-8 place-items-center rounded-md bg-zinc-100 text-zinc-500 transition hover:text-zinc-950 dark:bg-white/[.05] dark:text-zinc-400 dark:hover:text-white">
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
            <a href="/tools/diff" data-testid="diff-tool-link" aria-label={lang === 'ar' ? 'أداة مقارنة الفروق' : 'Diff checker'} className="grid h-8 w-8 place-items-center rounded-md bg-zinc-100 text-zinc-500 transition hover:text-zinc-950 dark:bg-white/[.05] dark:text-zinc-400 dark:hover:text-white"><FileDiff className="h-3.5 w-3.5" /></a>
            <a href="/system" data-testid="system-link" aria-label={lang === 'ar' ? 'حالة الحراس والأدلة' : 'Guard status and evidence'} className="grid h-8 w-8 place-items-center rounded-md bg-zinc-100 text-emerald-600 transition hover:text-emerald-500 dark:bg-white/[.05] dark:text-emerald-400"><ShieldCheck className="h-3.5 w-3.5" /></a>
            <button type="button" onClick={onOpenSettings} aria-label={t.settings} className="grid h-8 w-8 place-items-center rounded-md bg-zinc-100 text-zinc-500 transition hover:text-zinc-950 dark:bg-white/[.05] dark:text-zinc-400 dark:hover:text-white"><Settings className="h-3.5 w-3.5" /></button>
          </div>
        </div>
      </aside>
    </>
  );
}
