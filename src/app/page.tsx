'use client';

import React, { useEffect, useState } from 'react';
import Sidebar from '@/components/Sidebar';
import AgentChatPanel from '@/components/AgentChatPanel';
import WorkspaceStudio from '@/components/WorkspaceStudio';
import LeaderboardView from '@/components/LeaderboardView';
import ConnectorsModal from '@/components/ConnectorsModal';
import SettingsModal from '@/components/SettingsModal';
import {
  AgentMode,
  ApiSettings,
  ChatMessage,
  ChatSession,
  ConnectorApp,
  Language,
  NavSection,
  WorkspaceFile,
  WorkspaceTab,
} from '@/types/arena';
import {
  createInitialWorkspaceFiles,
  DEFAULT_BRANCH,
  DEFAULT_REPO,
  INITIAL_CONNECTORS,
} from '@/data/arenaData';

const STORAGE_KEY = 'celasay_arena_state_v1';

function createFreshSession(lang: Language = 'ar'): ChatSession {
  const now = new Date().toISOString();
  return {
    id: `sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: lang === 'ar' ? 'مساحة عمل جديدة' : 'New Agent Session',
    mode: 'agent',
    modelId: 'auto',
    repo: DEFAULT_REPO,
    branch: DEFAULT_BRANCH,
    createdAt: now,
    updatedAt: now,
    messages: [],
    files: createInitialWorkspaceFiles(),
    terminalLogs: [
      `✓ Connected to repository ${DEFAULT_REPO} (${DEFAULT_BRANCH})`,
      '✓ 12 MCP Connectors active (GitHub, Vercel, Supabase, Google, Linear, Notion, Dropbox)',
    ],
  };
}

export default function ArenaAgentApp() {
  const [hydrated, setHydrated] = useState(false);
  const [lang, setLang] = useState<Language>('ar');
  const [darkMode, setDarkMode] = useState(true);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeNav, setActiveNav] = useState<NavSection>('chat');

  const [sessions, setSessions] = useState<ChatSession[]>(() => [
    createFreshSession('ar'),
  ]);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [connectors, setConnectors] = useState<ConnectorApp[]>(INITIAL_CONNECTORS);
  const [connectorsModalOpen, setConnectorsModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [apiSettings, setApiSettings] = useState<ApiSettings>({
    provider: 'builtin',
    apiKey: '',
    baseUrl: '',
    customModel: '',
  });

  const [workspaceOpen, setWorkspaceOpen] = useState(true);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('preview');
  const [selectedFilePath, setSelectedFilePath] = useState('index.html');
  const [isRunning, setIsRunning] = useState(false);

  // Hydrate from localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.lang) setLang(parsed.lang);
        if (typeof parsed.darkMode === 'boolean') setDarkMode(parsed.darkMode);
        if (Array.isArray(parsed.sessions) && parsed.sessions.length > 0) {
          setSessions(parsed.sessions);
          setActiveSessionId(parsed.activeSessionId || parsed.sessions[0].id);
        } else {
          const initial = createFreshSession('ar');
          setSessions([initial]);
          setActiveSessionId(initial.id);
        }
        if (Array.isArray(parsed.connectors)) {
          const enabledMap = new Map(
            parsed.connectors.map((c: ConnectorApp) => [c.slug, c.enabled])
          );
          setConnectors(
            INITIAL_CONNECTORS.map((c) => ({
              ...c,
              enabled: enabledMap.has(c.slug)
                ? Boolean(enabledMap.get(c.slug))
                : c.enabled,
            }))
          );
        }
        if (parsed.apiSettings) setApiSettings(parsed.apiSettings);
      } else {
        setActiveSessionId((prev) => prev || sessions[0].id);
      }
    } catch {
      setActiveSessionId((prev) => prev || sessions[0].id);
    }
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Save to localStorage
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          lang,
          darkMode,
          sessions,
          activeSessionId,
          connectors,
          apiSettings,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [hydrated, lang, darkMode, sessions, activeSessionId, connectors, apiSettings]);

  // Sync HTML root class & dir
  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = lang === 'ar' ? 'rtl' : 'ltr';
    root.classList.toggle('dark', darkMode);
  }, [lang, darkMode]);

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) || sessions[0];

  // Debounced cloud persistence to Supabase PostgreSQL
  useEffect(() => {
    if (!hydrated || !activeSession) return;
    if (activeSession.messages.length === 0) return;
    const timer = setTimeout(() => {
      fetch('/api/supabase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session: activeSession }),
      }).catch(() => null);
    }, 1500);
    return () => clearTimeout(timer);
  }, [hydrated, activeSession]);

  const updateActiveSession = (updater: (sess: ChatSession) => ChatSession) => {
    if (!activeSession) return;
    setSessions((prev) =>
      prev.map((s) => (s.id === activeSession.id ? updater(s) : s))
    );
  };

  const handleNewSession = () => {
    const next = createFreshSession(lang);
    setSessions((prev) => [next, ...prev]);
    setActiveSessionId(next.id);
    setSelectedFilePath('index.html');
  };

  const handleDeleteSession = (id: string) => {
    setSessions((prev) => {
      const remaining = prev.filter((s) => s.id !== id);
      if (remaining.length === 0) {
        const fresh = createFreshSession(lang);
        setActiveSessionId(fresh.id);
        return [fresh];
      }
      if (id === activeSessionId) {
        setActiveSessionId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleSendPrompt = async (
    prompt: string,
    attachedFiles?: { name: string; content: string }[]
  ) => {
    if (!activeSession || isRunning) return;

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      role: 'user',
      content: prompt,
      timestamp: new Date().toISOString(),
      attachments: attachedFiles?.map((f) => ({
        name: f.name,
        size: f.content.length,
      })),
    };

    // Merge attached files into workspace if provided
    let workingFiles = [...activeSession.files];
    if (attachedFiles && attachedFiles.length > 0) {
      for (const att of attachedFiles) {
        const ext = att.name.split('.').pop()?.toLowerCase();
        const fileLang: WorkspaceFile['language'] =
          ext === 'css'
            ? 'css'
            : ext === 'js'
            ? 'javascript'
            : ext === 'ts' || ext === 'tsx'
            ? 'typescript'
            : ext === 'json'
            ? 'json'
            : ext === 'sql'
            ? 'sql'
            : ext === 'html'
            ? 'html'
            : 'markdown';

        const existingIdx = workingFiles.findIndex((f) => f.path === att.name);
        if (existingIdx >= 0) {
          workingFiles[existingIdx] = {
            ...workingFiles[existingIdx],
            content: att.content,
            updatedAt: new Date().toISOString(),
          };
        } else {
          workingFiles.push({
            path: att.name,
            content: att.content,
            originalContent: '',
            language: fileLang,
            updatedAt: new Date().toISOString(),
          });
        }
      }
    }

    const updatedTitle =
      activeSession.messages.length === 0 ? prompt.slice(0, 42) : activeSession.title;

    updateActiveSession((s) => ({
      ...s,
      title: updatedTitle,
      updatedAt: new Date().toISOString(),
      files: workingFiles,
      messages: [...s.messages, userMsg],
    }));

    setIsRunning(true);

    try {
      const res = await fetch('/api/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          lang,
          mode: activeSession.mode,
          modelId: activeSession.modelId,
          enabledConnectors: connectors.filter((c) => c.enabled).map((c) => c.slug),
          files: workingFiles,
          apiSettings,
        }),
      });

      const data = await res.json();

      let nextFiles = [...workingFiles];
      if (Array.isArray(data.updatedFiles) && data.updatedFiles.length > 0) {
        for (const uf of data.updatedFiles) {
          const idx = nextFiles.findIndex((f) => f.path === uf.path);
          if (idx >= 0) {
            nextFiles[idx] = {
              ...nextFiles[idx],
              content: uf.content,
              updatedAt: new Date().toISOString(),
            };
          } else {
            nextFiles.push({
              path: uf.path,
              content: uf.content,
              originalContent: '',
              language: uf.language || 'html',
              updatedAt: new Date().toISOString(),
            });
          }
        }
        setWorkspaceOpen(true);
        setWorkspaceTab('preview');
      }

      const assistantMsg: ChatMessage = {
        id: `msg-${Date.now() + 1}`,
        role: 'assistant',
        content: data.content || 'Done.',
        timestamp: new Date().toISOString(),
        thinking: data.thinking,
        thinkingDurationMs: data.thinkingDurationMs,
        toolCalls: data.toolCalls,
        modelLabel: data.modelLabel,
        suggestions: data.suggestions,
        battleCandidates: data.battleCandidates,
        battleVote: null,
      };

      updateActiveSession((s) => ({
        ...s,
        updatedAt: new Date().toISOString(),
        files: nextFiles,
        messages: [...s.messages, assistantMsg],
        terminalLogs: [
          ...s.terminalLogs,
          ...(Array.isArray(data.terminalOutput) ? data.terminalOutput : []),
        ],
      }));
    } catch {
      const errMsg: ChatMessage = {
        id: `msg-${Date.now() + 1}`,
        role: 'assistant',
        content:
          lang === 'ar'
            ? 'حدث خطأ أثناء تنفيذ الطلب. يرجى المحاولة مرة أخرى.'
            : 'An error occurred while executing the agent turn.',
        timestamp: new Date().toISOString(),
      };
      updateActiveSession((s) => ({
        ...s,
        messages: [...s.messages, errMsg],
      }));
    } finally {
      setIsRunning(false);
    }
  };

  const handleVoteBattle = (messageId: string, vote: 'A' | 'B' | 'tie') => {
    updateActiveSession((s) => ({
      ...s,
      messages: s.messages.map((m) =>
        m.id === messageId ? { ...m, battleVote: vote } : m
      ),
    }));
  };

  const handleRunTerminalCommand = (cmd: string) => {
    if (!activeSession) return;
    const trimmed = cmd.trim();
    if (trimmed === 'clear') {
      updateActiveSession((s) => ({ ...s, terminalLogs: [] }));
      return;
    }

    let output = '';
    if (trimmed === 'help') {
      output =
        'Available commands: ls, cat <file>, git status, git log, npm run build, vercel --version, clear';
    } else if (trimmed === 'ls') {
      output = activeSession.files.map((f) => f.path).join('   ');
    } else if (trimmed.startsWith('cat ')) {
      const target = trimmed.slice(4).trim();
      const found = activeSession.files.find((f) => f.path === target);
      output = found
        ? found.content.slice(0, 600)
        : `cat: ${target}: No such file in workspace`;
    } else if (trimmed === 'git status') {
      const modified = activeSession.files.filter(
        (f) => f.content !== f.originalContent
      );
      output =
        modified.length === 0
          ? `On branch ${activeSession.branch}\nnothing to commit, working tree clean`
          : `On branch ${activeSession.branch}\nChanges not staged for commit:\n` +
            modified.map((m) => `  modified:   ${m.path}`).join('\n');
    } else if (trimmed === 'git log') {
      output = `commit 03298d6 (origin/main)\nAuthor: celiaelazamey-arch\n    Initial commit — synced with Arena Agent`;
    } else if (trimmed === 'npm run build') {
      output = `✓ Creating an optimized production build...\n✓ Compiled successfully (0 errors)\n✓ Ready for Vercel deployment`;
    } else if (trimmed.startsWith('vercel')) {
      output = `Vercel CLI 39.2.0 — Linked to ${DEFAULT_REPO}`;
    } else {
      output = `✓ Executed: ${trimmed}`;
    }

    updateActiveSession((s) => ({
      ...s,
      terminalLogs: [...s.terminalLogs, `$ ${trimmed}`, output],
    }));
  };

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="h-screen w-screen flex overflow-hidden bg-zinc-50 dark:bg-[#0c0e13]"
    >
      {/* Left Navigation Sidebar */}
      <Sidebar
        lang={lang}
        onToggleLang={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        activeNav={activeNav}
        onSelectNav={setActiveNav}
        sessions={sessions}
        activeSessionId={activeSession?.id || ''}
        onSelectSession={setActiveSessionId}
        onNewSession={handleNewSession}
        onDeleteSession={handleDeleteSession}
        enabledConnectorsCount={connectors.filter((c) => c.enabled).length}
        onOpenConnectors={() => setConnectorsModalOpen(true)}
        onOpenSettings={() => setSettingsModalOpen(true)}
        repoName={DEFAULT_REPO}
      />

      {/* Main Content Area */}
      {activeNav === 'leaderboard' ? (
        <LeaderboardView
          lang={lang}
          onBackToChat={() => setActiveNav('chat')}
          onSelectModelForChat={() => {
            setActiveNav('chat');
          }}
        />
      ) : (
        <div className="flex-1 flex min-w-0 overflow-hidden">
          <AgentChatPanel
            lang={lang}
            mode={activeSession?.mode || 'agent'}
            onChangeMode={(mode: AgentMode) =>
              updateActiveSession((s) => ({ ...s, mode }))
            }
            selectedModelId={activeSession?.modelId || 'auto'}
            onChangeModel={(modelId: string) =>
              updateActiveSession((s) => ({ ...s, modelId }))
            }
            messages={activeSession?.messages || []}
            isRunning={isRunning}
            onSendPrompt={handleSendPrompt}
            onVoteBattle={handleVoteBattle}
            connectors={connectors}
            onOpenConnectors={() => setConnectorsModalOpen(true)}
            workspaceOpen={workspaceOpen}
            onToggleWorkspace={() => setWorkspaceOpen((o) => !o)}
            onFocusFileInStudio={(filePath: string) => {
              setSelectedFilePath(filePath);
              setWorkspaceOpen(true);
              setWorkspaceTab('code');
            }}
            repoName={activeSession?.repo || DEFAULT_REPO}
            branchName={activeSession?.branch || DEFAULT_BRANCH}
          />

          {workspaceOpen && activeSession && (
            <WorkspaceStudio
              lang={lang}
              activeTab={workspaceTab}
              onSelectTab={setWorkspaceTab}
              files={activeSession.files}
              selectedFilePath={selectedFilePath}
              onSelectFile={setSelectedFilePath}
              onUpdateFileContent={(path, content) => {
                updateActiveSession((s) => ({
                  ...s,
                  files: s.files.map((f) =>
                    f.path === path
                      ? { ...f, content, updatedAt: new Date().toISOString() }
                      : f
                  ),
                }));
              }}
              onCreateFile={(path) => {
                const ext = path.split('.').pop()?.toLowerCase();
                const fileLang: WorkspaceFile['language'] =
                  ext === 'css'
                    ? 'css'
                    : ext === 'js'
                    ? 'javascript'
                    : ext === 'html'
                    ? 'html'
                    : 'markdown';
                updateActiveSession((s) => ({
                  ...s,
                  files: [
                    ...s.files,
                    {
                      path,
                      content: `/* ${path} */\n`,
                      originalContent: '',
                      language: fileLang,
                      updatedAt: new Date().toISOString(),
                    },
                  ],
                }));
                setSelectedFilePath(path);
              }}
              onCommitSnapshot={(message) => {
                updateActiveSession((s) => ({
                  ...s,
                  files: s.files.map((f) => ({ ...f, originalContent: f.content })),
                  terminalLogs: [
                    ...s.terminalLogs,
                    `$ git commit -am "${message}"`,
                    `✓ [${s.branch}] ${message}`,
                  ],
                }));
              }}
              terminalLogs={activeSession.terminalLogs}
              onRunTerminalCommand={handleRunTerminalCommand}
              repoName={activeSession.repo}
            />
          )}
        </div>
      )}

      {/* Modals */}
      <ConnectorsModal
        open={connectorsModalOpen}
        lang={lang}
        connectors={connectors}
        activeSession={activeSession}
        onClose={() => setConnectorsModalOpen(false)}
        onToggleConnector={(slug) =>
          setConnectors((prev) =>
            prev.map((c) => (c.slug === slug ? { ...c, enabled: !c.enabled } : c))
          )
        }
      />

      <SettingsModal
        open={settingsModalOpen}
        lang={lang}
        settings={apiSettings}
        onSave={setApiSettings}
        onClose={() => setSettingsModalOpen(false)}
      />
    </div>
  );
}
