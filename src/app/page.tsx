'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Sidebar from '@/components/Sidebar';
import AgentChatPanel from '@/components/AgentChatPanel';
import WorkspaceStudio from '@/components/WorkspaceStudio';
import LeaderboardView from '@/components/LeaderboardView';
import ConnectorsModal from '@/components/ConnectorsModal';
import SettingsModal from '@/components/SettingsModal';
import AuthModal from '@/components/AuthModal';
import { Loader2 } from 'lucide-react';
import {
  completeAuthFromCallback,
  loadBrowserAuthSession,
  parseAuthCallbackHash,
  refreshBrowserSession,
  saveBrowserAuthSession,
  sessionNeedsRefresh,
  type BrowserAuthSession,
} from '@/lib/supabaseBrowserAuth';
import { syncSessionToCloud } from '@/lib/cloudSync';
import {
  AgentMode,
  ApiSettings,
  ChatMessage,
  ChatSession,
  ConnectorApp,
  Language,
  NavSection,
  WorkspaceTab,
} from '@/types/arena';
import {
  createInitialWorkspaceFiles,
  DEFAULT_BRANCH,
  DEFAULT_REPO,
  INITIAL_CONNECTORS,
} from '@/data/arenaData';
import {
  loadPersistedState,
  savePersistedState,
  getOrCreateOwnerToken,
} from '@/lib/storage';
import {
  applyUpdatedFiles,
  languageForPath,
  mergeAttachments,
  newId,
  UpdatedFileInput,
} from '@/lib/workspace';

function createFreshSession(lang: Language = 'ar'): ChatSession {
  const now = new Date().toISOString();
  return {
    id: newId('sess'),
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
      '✓ Live integrations: GitHub (public API) · Supabase & Vercel (when configured in env)',
      '✓ Demo engine active — simulated tool calls are labeled in chat',
    ],
  };
}

export default function ArenaAgentApp() {
  const [hydrated, setHydrated] = useState(false);
  const [lang, setLang] = useState<Language>('ar');
  const [darkMode, setDarkMode] = useState(true);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeNav, setActiveNav] = useState<NavSection>('chat');
  const [storageWarning, setStorageWarning] = useState<string | null>(null);

  const [sessions, setSessions] = useState<ChatSession[]>(() => [
    createFreshSession('ar'),
  ]);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [connectors, setConnectors] = useState<ConnectorApp[]>(INITIAL_CONNECTORS);
  const [connectorsModalOpen, setConnectorsModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authSession, setAuthSession] = useState<BrowserAuthSession | null>(null);
  // False until the stored / callback session has been looked at, so neither
  // the app nor the sign-in screen flashes before we know who the visitor is.
  const [authChecked, setAuthChecked] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [apiSettings, setApiSettings] = useState<ApiSettings>({
    provider: 'builtin',
    apiKey: '',
    baseUrl: '',
    customModel: '',
  });
  const [ownerToken, setOwnerToken] = useState<string>('');

  const [workspaceOpen, setWorkspaceOpen] = useState(true);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('preview');
  const [selectedFilePath, setSelectedFilePath] = useState('index.html');
  // Per-session running state: one busy session no longer blocks the others.
  const [runningSessionIds, setRunningSessionIds] = useState<string[]>([]);

  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const authSessionRef = useRef(authSession);
  authSessionRef.current = authSession;

  // Single place that changes who is signed in (state + localStorage).
  const applyAuthSession = useCallback((next: BrowserAuthSession | null) => {
    saveBrowserAuthSession(next);
    authSessionRef.current = next;
    setAuthSession(next);
  }, []);

  // Returns a session whose access token is still valid, refreshing it when
  // needed. `null` = anonymous; 'unavailable' = signed in but the token could
  // not be refreshed right now (callers should skip, not fall back to anonymous).
  const getFreshAuthSession = useCallback(async (): Promise<
    BrowserAuthSession | null | 'unavailable'
  > => {
    const current = authSessionRef.current;
    if (!current) return null;
    if (!sessionNeedsRefresh(current)) return current;
    const result = await refreshBrowserSession(current);
    // The user signed out or switched account while the refresh was running.
    if (authSessionRef.current?.user.id !== current.user.id) {
      return authSessionRef.current;
    }
    if (result.status === 'ok') {
      applyAuthSession(result.session);
      return result.session;
    }
    if (result.status === 'invalid') {
      applyAuthSession(null);
      return null;
    }
    return 'unavailable';
  }, [applyAuthSession]);

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    const fresh = await getFreshAuthSession();
    return fresh && fresh !== 'unavailable' ? fresh.access_token : null;
  }, [getFreshAuthSession]);

  // Restore the signed-in user: first from an OAuth / email-confirmation
  // callback in the URL fragment, otherwise from localStorage.
  useEffect(() => {
    const restore = async () => {
      const callback = parseAuthCallbackHash(window.location.hash);
      if (callback) {
        // Drop the tokens from the address bar and history right away.
        window.history.replaceState(
          null,
          '',
          window.location.pathname + window.location.search
        );
        if (callback.kind === 'tokens') {
          const fromCallback = await completeAuthFromCallback(callback.tokens);
          if (fromCallback) {
            applyAuthSession(fromCallback);
            return;
          }
          setAuthError('Sign-in could not be completed. Please try again.');
        } else {
          setAuthError(callback.message);
        }
        setAuthModalOpen(true);
      }

      const stored = loadBrowserAuthSession();
      if (!stored) return;
      authSessionRef.current = stored;
      setAuthSession(stored);
      if (sessionNeedsRefresh(stored)) await getFreshAuthSession();
    };
    void restore()
      .catch(() => null)
      .finally(() => setAuthChecked(true));
  }, [applyAuthSession, getFreshAuthSession]);

  // Hydrate from localStorage (validated field-by-field; malformed data is
  // dropped instead of silently breaking persistence).
  useEffect(() => {
    const token = getOrCreateOwnerToken();
    setOwnerToken(token);

    const stored = loadPersistedState(INITIAL_CONNECTORS);
    if (stored) {
      setLang(stored.lang);
      setDarkMode(stored.darkMode);
      setApiSettings(stored.apiSettings);
      setConnectors(stored.connectors);
      if (stored.sessions.length > 0) {
        setSessions(stored.sessions);
        const activeExists = stored.sessions.some(
          (s) => s.id === stored.activeSessionId
        );
        setActiveSessionId(activeExists ? stored.activeSessionId : stored.sessions[0].id);
      } else {
        const initial = createFreshSession(stored.lang);
        setSessions([initial]);
        setActiveSessionId(initial.id);
      }
    } else {
      setActiveSessionId((prev) => prev || sessionsRef.current[0].id);
    }
    setHydrated(true);
  }, []);

  // Persist to localStorage with honest failure reporting (quota errors are
  // surfaced to the user instead of being silently swallowed).
  useEffect(() => {
    if (!hydrated || !ownerToken) return;
    const result = savePersistedState({
      lang,
      darkMode,
      sessions,
      activeSessionId,
      connectors,
      apiSettings,
      ownerToken,
    });
    if (!result.ok) {
      setStorageWarning(
        lang === 'ar'
          ? 'تعذّر حفظ الجلسة محلياً (قد تكون مساحة التخزين ممتلئة). البيانات الأحدث قد لا تُستعاد بعد إعادة التحميل.'
          : 'Could not persist the session locally (storage may be full). Newer changes may not survive a reload.'
      );
    } else {
      setStorageWarning(null);
    }
  }, [hydrated, ownerToken, lang, darkMode, sessions, activeSessionId, connectors, apiSettings]);

  // Sync HTML root class & dir
  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = lang === 'ar' ? 'rtl' : 'ltr';
    root.classList.toggle('dark', darkMode);
  }, [lang, darkMode]);

  const activeSession = sessions.find((s) => s.id === activeSessionId) || sessions[0];
  const activeSessionRunning = !!activeSession && runningSessionIds.includes(activeSession.id);

  // Debounced cloud persistence to Supabase (server gateway). Rows belong to
  // the signed-in account; a session saved anonymously by this browser before
  // sign-in became mandatory is claimed on its first sync.
  const authUserId = authSession?.user.id ?? null;
  useEffect(() => {
    if (!hydrated || !activeSession || !ownerToken || !authUserId) return;
    if (activeSession.messages.length === 0) return;
    const sessionId = activeSession.id;
    const timer = setTimeout(() => {
      void (async () => {
        const current = sessionsRef.current.find((s) => s.id === sessionId);
        if (!current) return;
        const auth = await getFreshAuthSession();
        if (!auth || auth === 'unavailable') return;
        await syncSessionToCloud({
          session: { ...current },
          ownerToken,
          accessToken: auth.access_token,
        }).catch(() => null);
      })();
    }, 1500);
    return () => clearTimeout(timer);
  }, [hydrated, ownerToken, activeSession, authUserId, getFreshAuthSession]);

  const updateSessionById = (
    sessionId: string,
    updater: (sess: ChatSession) => ChatSession
  ) => {
    setSessions((prev) =>
      prev.map((s) => (s.id === sessionId ? updater(s) : s))
    );
  };

  const handleNewSession = () => {
    const next = createFreshSession(lang);
    setSessions((prev) => [next, ...prev]);
    setActiveSessionId(next.id);
    setSelectedFilePath('index.html');
  };

  // No side effects inside state updaters (StrictMode-safe).
  const handleDeleteSession = (id: string) => {
    const remaining = sessions.filter((s) => s.id !== id);
    const next =
      remaining.length > 0 ? remaining : [createFreshSession(lang)];
    setSessions(next);
    setRunningSessionIds((prev) => prev.filter((sid) => sid !== id));
    if (id === activeSessionId || remaining.length === 0) {
      setActiveSessionId(next[0].id);
    }
  };

  const handleSendPrompt = async (
    prompt: string,
    attachedFiles?: { name: string; content: string }[]
  ) => {
    if (!activeSession) return;
    const sessionId = activeSession.id;
    if (runningSessionIds.includes(sessionId)) return;

    const userMsg: ChatMessage = {
      id: newId('msg'),
      role: 'user',
      content: prompt,
      timestamp: new Date().toISOString(),
      attachments: attachedFiles?.map((f) => ({
        name: f.name,
        size: f.content.length,
      })),
    };

    // All workspace/message mutations go through functional updaters so edits
    // made while the agent runs are never overwritten by a stale snapshot.
    updateSessionById(sessionId, (s) => ({
      ...s,
      title: s.messages.length === 0 ? prompt.slice(0, 42) : s.title,
      updatedAt: new Date().toISOString(),
      files: mergeAttachments(s.files, attachedFiles),
      messages: [...s.messages, userMsg],
    }));

    setRunningSessionIds((prev) => [...prev, sessionId]);

    try {
      const shouldStream = activeSession.mode !== 'battle';
      const accessToken = await getAccessToken();
      if (!accessToken) {
        throw new Error(
          lang === 'ar'
            ? 'تعذّر التحقق من جلسة الدخول. تحقق من الاتصال ثم أعد المحاولة.'
            : 'Could not verify your sign-in session. Check your connection and try again.'
        );
      }
      const res = await fetch('/api/agent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          prompt,
          lang,
          mode: activeSession.mode,
          modelId: activeSession.modelId,
          enabledConnectors: connectors
            .filter((c) => c.enabled)
            .map((c) => c.slug),
          files: mergeAttachments(activeSession.files, attachedFiles),
          apiSettings,
          stream: shouldStream,
        }),
      });

      if (res.status === 401) {
        // The server rejected the token: back to the sign-in screen.
        applyAuthSession(null);
        throw new Error(
          lang === 'ar'
            ? 'انتهت جلسة الدخول. سجّل الدخول من جديد.'
            : 'Your session has expired. Please sign in again.'
        );
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        const retryAfter = errData?.retryAfterSec;
        throw new Error(
          res.status === 429
            ? lang === 'ar'
              ? `عدد كبير من الطلبات — حاول مجدداً بعد ${retryAfter || 30} ثانية.`
              : `Too many requests — retry in ${retryAfter || 30}s.`
            : `HTTP ${res.status}`
        );
      }

      let data: Record<string, unknown> = {};
      const contentType = res.headers.get('content-type') || '';

      if (contentType.includes('text/event-stream') && res.body) {
        const streamMsgId = newId('msg');
        updateSessionById(sessionId, (s) => ({
          ...s,
          messages: [
            ...s.messages,
            {
              id: streamMsgId,
              role: 'assistant',
              content: '',
              timestamp: new Date().toISOString(),
              simulated: true,
            },
          ],
        }));

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let sseBuffer = '';
        let streamedText = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
          const frames = sseBuffer.split('\n\n');
          sseBuffer = frames.pop() || '';

          for (const frame of frames) {
            const eventLine = frame.split('\n').find((l) => l.startsWith('event: '));
            const dataLine = frame.split('\n').find((l) => l.startsWith('data: '));
            if (!dataLine) continue;
            const payload = JSON.parse(dataLine.slice(6));
            if (eventLine === 'event: chunk' && typeof payload.delta === 'string') {
              streamedText += payload.delta;
              updateSessionById(sessionId, (s) => ({
                ...s,
                messages: s.messages.map((m) =>
                  m.id === streamMsgId ? { ...m, content: streamedText } : m
                ),
              }));
            } else if (eventLine === 'event: done') {
              data = payload;
            }
          }
        }

        const updatedFiles: UpdatedFileInput[] = Array.isArray(data.updatedFiles)
          ? (data.updatedFiles as UpdatedFileInput[])
          : [];

        updateSessionById(sessionId, (s) => ({
          ...s,
          updatedAt: new Date().toISOString(),
          files: applyUpdatedFiles(s.files, updatedFiles),
          messages: s.messages.map((m) =>
            m.id === streamMsgId
              ? {
                  ...m,
                  content: (data.content as string) || streamedText || 'Done.',
                  thinking: data.thinking as string | undefined,
                  thinkingDurationMs: data.thinkingDurationMs as number | undefined,
                  toolCalls: data.toolCalls as ChatMessage['toolCalls'],
                  modelLabel: data.modelLabel as string | undefined,
                  simulated: data.simulated !== false,
                  suggestions: data.suggestions as string[] | undefined,
                }
              : m
          ),
        }));

        if (updatedFiles.length > 0) {
          setWorkspaceOpen(true);
          setWorkspaceTab('preview');
        }
        return;
      }

      data = await res.json();
      const updatedFiles: UpdatedFileInput[] = Array.isArray(data.updatedFiles)
        ? (data.updatedFiles as UpdatedFileInput[])
        : [];

      const assistantMsg: ChatMessage = {
        id: newId('msg'),
        role: 'assistant',
        content: (data.content as string) || 'Done.',
        timestamp: new Date().toISOString(),
        thinking: data.thinking as string | undefined,
        thinkingDurationMs: data.thinkingDurationMs as number | undefined,
        toolCalls: data.toolCalls as ChatMessage['toolCalls'],
        modelLabel: data.modelLabel as string | undefined,
        simulated: data.simulated !== false,
        suggestions: data.suggestions as string[] | undefined,
        battleCandidates: data.battleCandidates as ChatMessage['battleCandidates'],
        battleVote: null,
      };

      updateSessionById(sessionId, (s) => ({
        ...s,
        updatedAt: new Date().toISOString(),
        files: applyUpdatedFiles(s.files, updatedFiles),
        messages: [...s.messages, assistantMsg],
        terminalLogs: [
          ...s.terminalLogs,
          ...(Array.isArray(data.terminalOutput) ? data.terminalOutput : []),
        ],
      }));

      if (updatedFiles.length > 0) {
        setWorkspaceOpen(true);
        setWorkspaceTab('preview');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      const isRateLimit = /429|Too many|عدد كبير/.test(message);
      const errMsg: ChatMessage = {
        id: newId('msg'),
        role: 'assistant',
        content: isRateLimit
          ? message
          : lang === 'ar'
          ? `حدث خطأ أثناء تنفيذ الطلب${message ? `: ${message}` : '. يرجى المحاولة مرة أخرى.'}`
          : message || 'An error occurred while executing the agent turn.',
        timestamp: new Date().toISOString(),
        simulated: true,
      };
      updateSessionById(sessionId, (s) => ({
        ...s,
        messages: [...s.messages, errMsg],
      }));
    } finally {
      setRunningSessionIds((prev) => prev.filter((id) => id !== sessionId));
    }
  };

  const handleVoteBattle = (messageId: string, vote: 'A' | 'B' | 'tie') => {
    if (!activeSession) return;
    const sessionId = activeSession.id;
    updateSessionById(sessionId, (s) => ({
      ...s,
      messages: s.messages.map((m) =>
        m.id === messageId ? { ...m, battleVote: vote } : m
      ),
    }));
  };

  // NOTE: The sandbox terminal is a demo: commands are mocked locally and
  // never execute real processes. The help output says so explicitly.
  const handleRunTerminalCommand = (cmd: string) => {
    if (!activeSession) return;
    const sessionId = activeSession.id;
    const trimmed = cmd.trim();
    if (trimmed === 'clear') {
      updateSessionById(sessionId, (s) => ({ ...s, terminalLogs: [] }));
      return;
    }

    let output = '';
    if (trimmed === 'help') {
      output =
        'Simulated terminal (commands are mocked, nothing executes).\nAvailable: ls, cat <file>, git status, git log, npm run build, vercel --version, clear';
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
      output = `commit 03298d6 (origin/main)\nAuthor: celiaelazamey-arch\n    Initial commit — simulated history`;
    } else if (trimmed === 'npm run build') {
      output = `✓ Creating an optimized production build...\n✓ Compiled successfully (0 errors)\n✓ Ready for Vercel deployment`;
    } else if (trimmed.startsWith('vercel')) {
      output = `Vercel CLI 39.2.0 — Linked to ${DEFAULT_REPO} (simulated)`;
    } else {
      output = `✓ Executed (simulated): ${trimmed}`;
    }

    updateSessionById(sessionId, (s) => ({
      ...s,
      terminalLogs: [...s.terminalLogs, `$ ${trimmed}`, output],
    }));
  };

  // ---- Mandatory sign-in gate -------------------------------------------
  // Nothing of the app is rendered for a visitor who is not signed in. The
  // API routes enforce the same rule on the server (src/lib/requireAuth.ts).
  if (!hydrated || !authChecked) {
    return (
      <div
        role="status"
        aria-busy="true"
        className="h-screen w-screen flex items-center justify-center bg-zinc-50 dark:bg-[#0c0e13]"
      >
        <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
      </div>
    );
  }

  if (!authSession) {
    return (
      <div
        dir={lang === 'ar' ? 'rtl' : 'ltr'}
        className="h-screen w-screen bg-zinc-50 dark:bg-[#0c0e13]"
      >
        <AuthModal
          open
          variant="page"
          lang={lang}
          session={null}
          externalError={authError}
          onToggleLang={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
          onClose={() => setAuthError(null)}
          onAuthChange={(next) => {
            setAuthError(null);
            setAuthModalOpen(false);
            applyAuthSession(next);
          }}
        />
      </div>
    );
  }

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
        accountLabel={
          authSession ? authSession.user.email || authSession.user.id : null
        }
        onOpenAuth={() => setAuthModalOpen(true)}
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
        <div className="flex-1 flex min-w-0 overflow-hidden relative">
          {storageWarning && (
            <div
              role="alert"
              className="absolute top-2 start-1/2 -translate-x-1/2 rtl:translate-x-1/2 z-40 max-w-lg px-4 py-2 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-600 dark:text-amber-300 text-xs font-medium shadow-lg"
            >
              ⚠ {storageWarning}
              <button
                type="button"
                onClick={() => setStorageWarning(null)}
                className="ms-2 font-bold"
                aria-label="dismiss"
              >
                ×
              </button>
            </div>
          )}

          <AgentChatPanel
            lang={lang}
            mode={activeSession?.mode || 'agent'}
            onChangeMode={(mode: AgentMode) => {
              if (!activeSession) return;
              const sessionId = activeSession.id;
              updateSessionById(sessionId, (s) => ({ ...s, mode }));
            }}
            selectedModelId={activeSession?.modelId || 'auto'}
            onChangeModel={(modelId: string) => {
              if (!activeSession) return;
              const sessionId = activeSession.id;
              updateSessionById(sessionId, (s) => ({ ...s, modelId }));
            }}
            messages={activeSession?.messages || []}
            isRunning={activeSessionRunning}
            onSendPrompt={handleSendPrompt}
            onVoteBattle={handleVoteBattle}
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
              getAccessToken={getAccessToken}
              activeTab={workspaceTab}
              onSelectTab={setWorkspaceTab}
              files={activeSession.files}
              selectedFilePath={selectedFilePath}
              onSelectFile={setSelectedFilePath}
              onUpdateFileContent={(path, content) => {
                const sessionId = activeSession.id;
                updateSessionById(sessionId, (s) => ({
                  ...s,
                  files: s.files.map((f) =>
                    f.path === path
                      ? { ...f, content, updatedAt: new Date().toISOString() }
                      : f
                  ),
                }));
              }}
              onCreateFile={(path) => {
                const sessionId = activeSession.id;
                updateSessionById(sessionId, (s) => ({
                  ...s,
                  files: [
                    ...s.files,
                    {
                      path,
                      content: `/* ${path} */\n`,
                      originalContent: '',
                      language: languageForPath(path),
                      updatedAt: new Date().toISOString(),
                    },
                  ],
                }));
                setSelectedFilePath(path);
              }}
              onCommitSnapshot={(message) => {
                const sessionId = activeSession.id;
                updateSessionById(sessionId, (s) => ({
                  ...s,
                  files: s.files.map((f) => ({ ...f, originalContent: f.content })),
                  terminalLogs: [
                    ...s.terminalLogs,
                    `$ git commit -am "${message}"`,
                    `✓ [${s.branch}] ${message} (simulated snapshot)`,
                  ],
                }));
              }}
              terminalLogs={activeSession.terminalLogs}
              onRunTerminalCommand={handleRunTerminalCommand}
              repoName={activeSession.repo}
              branchName={activeSession.branch}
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
        ownerToken={ownerToken}
        authUserId={authUserId}
        getAccessToken={getAccessToken}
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

      <AuthModal
        open={authModalOpen}
        lang={lang}
        session={authSession}
        externalError={authError}
        onClose={() => {
          setAuthModalOpen(false);
          setAuthError(null);
        }}
        onAuthChange={(next) => {
          setAuthError(null);
          applyAuthSession(next);
        }}
      />
    </div>
  );
}

