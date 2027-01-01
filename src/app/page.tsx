'use client';

import { checkTransfer, checkTurn, charterNotice } from '@/lib/quranCharter';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import Sidebar from '@/components/Sidebar';
import AgentChatPanel from '@/components/AgentChatPanel';
import { guardLinesFrom } from '@/components/LoopGuardBadges';
import {
  approvePlan,
  approvalMatchesPlan,
  planFingerprint,
  sanitizePlanSteps,
  type PlanApproval,
  type PlanStep,
} from '@/lib/planVerifier';
import { buildTaskStateRecord, deriveTaskStatus, pendingPlanFromTaskState } from '@/lib/taskState';
import WorkspaceStudio from '@/components/WorkspaceStudio';
import AuthModal from '@/components/AuthModal';
import dynamic from 'next/dynamic';

// Secondary views and modals are code-split: they only render behind a nav
// selection or an explicit open below, so their chunks stay out of the first
// bundle. `ssr: false` is safe here (this page is a client component) and
// correct for these browser-only surfaces — none of them is crawlable
// content. AuthModal and WorkspaceStudio stay static: the sign-in gate is
// the first paint for signed-out visitors, and the studio IS the chat view.
function ViewLoading() {
  return (
    <div role="status" aria-live="polite" className="flex-1 flex items-center justify-center p-8 text-sm text-zinc-500">
      جارٍ التحميل…
    </div>
  );
}

const LeaderboardView = dynamic(() => import('@/components/LeaderboardView'), { ssr: false, loading: ViewLoading });
const PluginsView = dynamic(() => import('@/components/PluginsView'), { ssr: false, loading: ViewLoading });
const AutomationsView = dynamic(() => import('@/components/AutomationsView'), { ssr: false, loading: ViewLoading });
const LibraryView = dynamic(() => import('@/components/LibraryView'), { ssr: false, loading: ViewLoading });
const SandboxesView = dynamic(() => import('@/components/SandboxesView'), { ssr: false, loading: ViewLoading });
const WideResearchView = dynamic(() => import('@/components/WideResearchView'), { ssr: false, loading: ViewLoading });
const ConnectorsModal = dynamic(() => import('@/components/ConnectorsModal'), { ssr: false });
const SettingsModal = dynamic(() => import('@/components/SettingsModal'), { ssr: false });
import { parseUrlAuthError } from '@/lib/authMessages';
import { connectorErrorMessage } from '@/lib/connectorMessages';
import { Loader2, MessageSquare, Eye, Search, X } from 'lucide-react';
import { buildCommandDeckActions, formatHealthLogLine } from '@/lib/commandDeck';
import { buildTraceTimeline } from '@/lib/traceTimeline';
import { trapDialogFocus } from '@/lib/focusTrap';
import {
  fetchCookieAuthSession,
  scrubLegacyAuthStorage,
  type BrowserAuthUser,
} from '@/lib/supabaseBrowserAuth';
import { syncSessionToCloud } from '@/lib/cloudSync';
import {
  advancePurgeGenerationAfterVerified,
  capturePurgeGeneration,
  isPurgeGenerationCurrent,
  type PurgeGeneration,
} from '@/lib/purgeGeneration';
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
  MAX_STORED_COUNCIL_DECISIONS,
  type StoredCouncilDecision,
} from '@/lib/storage';
import {
  applyUpdatedFiles,
  languageForPath,
  starterContentForPath,
  mergeAttachments,
  newId,
  UpdatedFileInput,
} from '@/lib/workspace';
import {
  buildPendingPatch,
  verifyAndApplyPendingPatch,
  type PendingWorkspacePatch,
} from '@/lib/patchProposal';
import { normalizeModelId } from '@/lib/models';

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
      '✓ Read-only diagnostics console active — no arbitrary shell execution',
    ],
  };
}

type SessionStatus = Awaited<ReturnType<typeof fetchCookieAuthSession>>;
const SESSION_NOTICE = 'celasay:v2:session-change';

// A change hint only. Never restore an identity from browser storage.
function notifyAccount(user: BrowserAuthUser | null) {
  try {
    localStorage.setItem(SESSION_NOTICE, user ? `user:${user.id}` : 'guest');
  } catch { /* Session checks on focus still work without storage. */ }
}

export default function ArenaAgentApp() {
  const [status, setStatus] = useState<SessionStatus>();
  const revision = useRef(0);
  const applyAuthUser = useCallback((user: BrowserAuthUser | null) => {
    revision.current++;
    if (!user) scrubLegacyAuthStorage();
    setStatus({ user });
    // Invalidation only: a notification can never authenticate another tab.
    notifyAccount(user);
  }, []);

  useEffect(() => {
    let disposed = false;
    const verify = async () => {
      const ticket = ++revision.current;
      const result = await fetchCookieAuthSession().catch(() => ({ user: null, unavailable: true }));
      if (disposed || ticket !== revision.current) return;
      setStatus(result);
      // Also invalidate older tabs after an OAuth redirect (no form callback).
      if (!result.unavailable) notifyAccount(result.user);
    };
    const invalidate = () => {
      setStatus(undefined);
      void verify();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === SESSION_NOTICE || event.key === null) invalidate();
    };
    const onShow = (event: PageTransitionEvent) => { if (event.persisted) invalidate(); };
    // The cookie may have changed while this tab was out of focus. Do not
    // leave the previous account's workspace mounted during revalidation.
    const onFocus = invalidate;
    scrubLegacyAuthStorage();
    void verify();
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', onShow);
    window.addEventListener('focus', onFocus);
    return () => {
      disposed = true;
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', onShow);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  // React discards the entire workspace, including drafts, pending patches and
  // model context, rather than copying state across identity transitions.
  if (!status) {
    return (
      <div role="status" aria-busy="true" aria-label="جارٍ التحقق من الجلسة"
        className="grid h-dvh place-items-center bg-zinc-50 dark:bg-[#0c0e13]">
        <Loader2 aria-hidden="true" className="animate-spin text-zinc-500" />
      </div>
    );
  }
  return <AccountWorkspace key={status.user ? `user:${status.user.id}` : 'guest'} status={status} applyAuthUser={applyAuthUser} />;
}

function AccountWorkspace({ status, applyAuthUser }: {
  status: SessionStatus;
  applyAuthUser: (user: BrowserAuthUser | null) => void;
}) {
  const authUser = status.user;
  const authUserId = authUser?.id;
  const authUnavailable = Boolean(status.unavailable);
  const authNotConfigured = Boolean(status.notConfigured);
  const [hydrated, setHydrated] = useState(false);
  const [lang, setLang] = useState<Language>('ar');
  // The URL-restore effect must run once, on mount. Reading `lang` directly
  // there would either re-run the effect on every language toggle or trip the
  // exhaustive-deps lint; a ref gives the current value without re-subscribing.
  const langRef = useRef<Language>('ar');
  useEffect(() => {
    langRef.current = lang;
  }, [lang]);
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
  const [connectorNotice, setConnectorNotice] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);
  // Only ever a code, never free text: this value originates in a URL, so the
  // dialog must not be able to display a sentence chosen by the link sender.
  const [authError, setAuthError] = useState<string | null>(null);
  // قرارات المجلس السابقة — تُغذّي سياق المجلس التالي. لا آراء ولا اعتراضات.
  const [councilDecisions, setCouncilDecisions] = useState<StoredCouncilDecision[]>([]);
  const [apiSettings, setApiSettings] = useState<ApiSettings>({
    provider: 'auto',
    apiKey: '',
    baseUrl: '',
    customModel: '',
  });
  const [ownerToken, setOwnerToken] = useState<string>('');

  // Keep files, preview, and terminal out of the beginner launcher until the
  // user asks for them or a build actually returns updated files.
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('preview');
  const [selectedFilePath, setSelectedFilePath] = useState('index.html');
  const [pendingPatches, setPendingPatches] = useState<
    Record<string, PendingWorkspacePatch>
  >({});
  const [patchConflictErrors, setPatchConflictErrors] = useState<
    Record<string, string>
  >({});
  // Per-session running state: one busy session no longer blocks the others.
  const [runningSessionIds, setRunningSessionIds] = useState<string[]>([]);
  // المرحلة 2 (§10) — بطاقة الخطة: تُفعَّل فقط إذا أعلن الخادم العلم عبر
  // /api/health؛ مطفأة ⟵ صفر تغيير في كل مسارات الإرسال أدناه.
  const [planCardAvailable, setPlanCardAvailable] = useState(false);
  const [planProposing, setPlanProposing] = useState(false);
  const [pendingPlan, setPendingPlan] = useState<{
    sessionId: string;
    prompt: string;
    steps: PlanStep[];
    approval?: PlanApproval;
  } | null>(null);
  const [dismissedPlanKey, setDismissedPlanKey] = useState<string | null>(null);
  // D3 — قياس حقيقي جداري لزمن آخر دورة (من الإرسال حتى وصول الرد).
  const [lastTurnMs, setLastTurnMs] = useState<number | null>(null);
  // D3 — حقائق من /api/health العامة: أسماء المزوّدين ومصدر المقاييس فقط.
  const [healthTelemetry, setHealthTelemetry] = useState<{
    providers: string[];
    metricsSource: 'redis' | 'memory' | null;
  }>({ providers: [], metricsSource: null });
  useEffect(() => {
    let alive = true;
    fetch('/api/health', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const body = data as {
          checks?: { planCardEnabled?: boolean; liveLlmProviders?: unknown };
          subsystems?: { metrics?: unknown };
        } | null;
        if (alive && body?.checks?.planCardEnabled === true) {
          setPlanCardAvailable(true);
        }
        if (alive) {
          setHealthTelemetry({
            providers: Array.isArray(body?.checks?.liveLlmProviders)
              ? body.checks.liveLlmProviders.filter((name): name is string => typeof name === 'string')
              : [],
            metricsSource:
              body?.subsystems?.metrics === 'redis' || body?.subsystems?.metrics === 'memory'
                ? body.subsystems.metrics
                : null,
          });
        }
      })
      .catch(() => {
        // غياب المعلومة = مطفأ (السلوك القديم) — فشل صامت آمن.
      });
    return () => {
      alive = false;
    };
  }, []);

  const [cloudSyncedIds, setCloudSyncedIds] = useState<Set<string>>(new Set());
  const [setup, setSetup] = useState<'idle' | 'preparing' | 'drive' | 'failed'>('idle');
  const [cloudRestoreNotice, setCloudRestoreNotice] = useState<string | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [mobileView, setMobileView] = useState<'chat' | 'studio'>('chat');
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');

  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const streamMsgIdsRef = useRef<Map<string, string>>(new Map());
  const restoredUserRef = useRef<string | null>(null);
  const latestPersistRef = useRef<Parameters<typeof savePersistedState>[0] | null>(null);
  const purgeGenerationRef = useRef<PurgeGeneration | null>(null);
  const commandPaletteRef = useRef<HTMLElement>(null);
  const commandInputRef = useRef<HTMLInputElement>(null);
  const commandReturnFocusRef = useRef<HTMLElement | null>(null);

  const sessionsRef = useRef(sessions);
  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  useEffect(() => {
    const controllers = abortControllersRef.current;
    return () => {
      for (const controller of controllers.values()) controller.abort();
      controllers.clear();
    };
  }, []);

  const handleVerifiedPurge = useCallback(() => {
    if (!authUserId) return;
    const result = advancePurgeGenerationAfterVerified(authUserId);
    setStorageWarning(
      result.ok
        ? lang === 'ar'
          ? 'اكتمل المحو المتحقق. أصبح هذا التبويب قديمًا ولن يكتب بياناته؛ أعد تحميل الصفحة للبدء بحالة جديدة.'
          : 'Verified erasure completed. This tab is now stale and will not write its data; reload to start from a fresh state.'
        : lang === 'ar'
          ? 'تحقق الخادم من المحو، لكن تعذّر تسجيل حارس التبويبات محليًا. أغلق التبويبات القديمة وأعد تحميل الصفحة.'
          : 'The server verified erasure, but the browser tab guard could not be recorded. Close old tabs and reload.'
    );
  }, [lang, authUserId]);

  // Read OAuth callback errors only after identity resolution.
  useEffect(() => {
    const restore = () => {
      const params = new URLSearchParams(window.location.search);
      const authErrorParam = params.get('auth_error');
      if (authErrorParam) {
        params.delete('auth_error');
        const nextQs = params.toString();
        window.history.replaceState(
          null,
          '',
          window.location.pathname + (nextQs ? `?${nextQs}` : '') + window.location.hash
        );
        // Allowlisted codes only. A forged `?auth_error=` sentence collapses to
        // a fixed generic message instead of being rendered verbatim.
        setAuthError(parseUrlAuthError(authErrorParam));
        setAuthModalOpen(true);
      }

      const connectorConnected = params.get('connector_connected');
      const connectorError = params.get('connector_error');
      if (connectorConnected || connectorError) {
        params.delete('connector_connected');
        params.delete('connector_error');
        const nextQs = params.toString();
        window.history.replaceState(
          null,
          '',
          window.location.pathname + (nextQs ? `?${nextQs}` : '') + window.location.hash
        );
        if (connectorConnected === 'google_drive') {
          setConnectorNotice({
            kind: 'success',
            message: 'Google Drive connected (drive.file + metadata.readonly scope).',
          });
          setConnectorsModalOpen(true);
        } else if (connectorError) {
          // Allowlisted: a crafted ?connector_error= link must not be able to
          // write its own sentence inside the dialog.
          setConnectorNotice({
            kind: 'error',
            message: connectorErrorMessage(connectorError, langRef.current),
          });
          setConnectorsModalOpen(true);
        }
      }

      if (window.location.hash && /access_token=|error=/.test(window.location.hash)) {
        window.history.replaceState(
          null,
          '',
          window.location.pathname + window.location.search
        );
      }

    };
    restore();
  }, []);

  // Hydrate from localStorage (validated field-by-field; malformed data is
  // dropped instead of silently breaking persistence).
  useEffect(() => {
    if (!authUserId) return;
    // Capture exactly once for this document. A verified purge advances the
    // shared browser generation but never refreshes this ref, making every
    // already-open document stale by construction.
    const generation = capturePurgeGeneration(authUserId);
    purgeGenerationRef.current = generation;
    const token = getOrCreateOwnerToken(generation, authUserId);
    // One-time SSR → browser localStorage hydration on mount (external store read).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOwnerToken(token);

    const stored = loadPersistedState(INITIAL_CONNECTORS, generation, authUserId);
    if (stored) {
      setCouncilDecisions(stored.councilDecisions ?? []);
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
  }, [authUserId]);

  // Debounced localStorage persistence (400ms) so streaming tokens do not
  // serialize & write megabytes on every animation frame. Flushes on pagehide.
  useEffect(() => {
    if (!hydrated || !ownerToken || !authUserId) return;
    latestPersistRef.current = {
      lang,
      darkMode,
      sessions,
      activeSessionId,
      connectors,
      apiSettings,
      ownerToken,
      councilDecisions,
    };
    const flush = () => {
      if (!latestPersistRef.current || purgeGenerationRef.current === null) return;
      const result = savePersistedState(
        latestPersistRef.current,
        purgeGenerationRef.current,
        authUserId
      );
      if (!result.ok) {
        setStorageWarning(
          result.error === 'stale-purge-generation'
            ? lang === 'ar'
              ? 'أصبح هذا التبويب قديمًا بعد محو متحقق. أعد تحميل الصفحة قبل متابعة العمل؛ لم تُكتب بياناته محليًا.'
              : 'This tab became stale after a verified erasure. Reload before continuing; its data was not written locally.'
            : lang === 'ar'
              ? 'تعذّر حفظ الجلسة محلياً (قد تكون مساحة التخزين ممتلئة). البيانات الأحدث قد لا تُستعاد بعد إعادة التحميل.'
              : 'Could not persist the session locally (storage may be full). Newer changes may not survive a reload.'
        );
      } else {
        setStorageWarning(null);
      }
    };
    const timer = setTimeout(flush, 400);
    window.addEventListener('pagehide', flush);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pagehide', flush);
    };
  }, [
    hydrated,
    authUserId,
    ownerToken,
    lang,
    darkMode,
    sessions,
    activeSessionId,
    connectors,
    apiSettings,
    councilDecisions,
  ]);

  // Sync HTML root class & dir
  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = lang === 'ar' ? 'rtl' : 'ltr';
    root.classList.toggle('dark', darkMode);
  }, [lang, darkMode]);

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (!commandOpen) {
          commandReturnFocusRef.current = document.activeElement as HTMLElement | null;
          setCommandQuery('');
        }
        setCommandOpen(!commandOpen);
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [commandOpen]);

  useEffect(() => {
    if (!commandOpen) return;
    const onKey = (event: KeyboardEvent) => {
      trapDialogFocus(commandPaletteRef.current, event, () => setCommandOpen(false));
    };
    commandInputRef.current?.focus();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      commandReturnFocusRef.current?.focus?.();
      commandReturnFocusRef.current = null;
    };
  }, [commandOpen]);

  const activeSession = sessions.find((s) => s.id === activeSessionId) || sessions[0];
  // المرحلة 3 (§10): خطة معلّقة مخزنة تُعرض عند تفعيل جلستها (استئناف بعد
  // إعادة التحميل) ما دامت لم تُرفض في هذا التصيير؛ الخطة الطازجة أولى.
  const restoredPlan = activeSession ? pendingPlanFromTaskState(activeSession) : null;
  const restoredPlanKey = restoredPlan
    ? `${restoredPlan.sessionId}:${planFingerprint(restoredPlan.steps)}`
    : null;
  const shownPendingPlan =
    pendingPlan && activeSession && pendingPlan.sessionId === activeSession.id
      ? pendingPlan
      : restoredPlan && restoredPlanKey !== dismissedPlanKey
        ? restoredPlan
        : null;
  const privateFiles = React.useMemo(() => checkTransfer(activeSession?.files ?? []), [activeSession?.files]);
  const activeSessionRunning = !!activeSession && runningSessionIds.includes(activeSession.id);

  // Debounced cloud persistence to Supabase (server gateway). Rows belong to
  // the signed-in account. Unowned legacy storage is never auto-imported.
  useEffect(() => {
    const generation = purgeGenerationRef.current;
    if (!hydrated || !activeSession || !ownerToken || !authUserId || generation === null) return;
    if (activeSession.messages.length === 0) return;
    const sessionId = activeSession.id;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void (async () => {
        const current = sessionsRef.current.find((s) => s.id === sessionId);
        if (!current || !isPurgeGenerationCurrent(generation, authUserId) || checkTransfer(current.files)) return;
        const res = await syncSessionToCloud({
          session: { ...current },
          ownerToken,
          signedIn: true,
          account: authUserId,
          signal: controller.signal,
          generation,
        }).catch(() => null);
        if (res?.ok) {
          setCloudSyncedIds((prev) => {
            if (prev.has(sessionId)) return prev;
            const next = new Set(prev);
            next.add(sessionId);
            return next;
          });
        }
      })();
    }, 1500);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [hydrated, ownerToken, activeSession, authUserId]);

  // Cloud restore on sign-in: pull sessions saved on other devices that are
  // not yet present in this browser's localStorage (newest-wins on conflict).
  useEffect(() => {
    const generation = purgeGenerationRef.current;
    if (!hydrated || !authUserId || generation === null) return;
    if (restoredUserRef.current === authUserId) return;
    // A stale tab is rejected before the first cloud read. Do not mark this
    // user restored: a future full reload at the current generation may retry.
    if (!isPurgeGenerationCurrent(generation, authUserId)) return;
    restoredUserRef.current = authUserId;
    let cancelled = false;
    const controller = new AbortController();
    const options: RequestInit = {
      cache: 'no-store', signal: controller.signal, headers: { 'x-expected-user': authUserId },
    };

    void (async () => {
      try {
        if (cancelled || !isPurgeGenerationCurrent(generation, authUserId)) return;
        const listRes = await fetch('/api/supabase', options);
        if (!listRes.ok || !isPurgeGenerationCurrent(generation, authUserId)) return;
        const listData = (await listRes.json()) as {
          liveReachable?: boolean;
          provisioning?: boolean;
          sessions?: { id: string; updated_at?: string }[];
        };
        if (
          cancelled ||
          !isPurgeGenerationCurrent(generation, authUserId) ||
          !Array.isArray(listData.sessions)
        ) return;

        if (listData.provisioning === true && listData.sessions.length === 0) {
          setSetup('preparing');
          const draft = sessionsRef.current.length === 1 ? sessionsRef.current[0] : null;
          const ready = await fetch('/api/supabase', {
            ...options, method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-expected-user': authUserId },
            body: JSON.stringify({ action: 'provision', lang }),
          }).then(r => r.ok ? r.json() : null).catch(() => null);
          if (cancelled || !isPurgeGenerationCurrent(generation, authUserId)) return;
          if (!ready?.ok || typeof ready.id !== 'string') { setSetup('failed'); return; }
          setSetup('idle');
          // A delayed first-login result must never overwrite work typed meanwhile.
          if (ready.created && draft && draft.messages.length === 0 && draft.createdAt === draft.updatedAt &&
              sessionsRef.current.length === 1 && sessionsRef.current[0] === draft) {
            setSessions(prev => prev.map(item => item === draft ? { ...item, id: ready.id } : item));
            setActiveSessionId(id => id === draft.id ? ready.id : id);
          } else {
            listData.sessions.push({ id: ready.id });
          }
          if (ready.created) {
            const drive = await fetch('/api/connectors/google-drive/status', options)
              .then(r => r.ok ? r.json() : null).catch(() => null);
            if (cancelled || !isPurgeGenerationCurrent(generation, authUserId)) return;
            if (drive?.configured === true && drive.connected === false) setSetup('drive');
          }
        }

        setCloudSyncedIds((prev) => {
          const next = new Set(prev);
          for (const row of listData.sessions || []) if (row?.id) next.add(row.id);
          return next;
        });

        const localById = new Map(sessionsRef.current.map((s) => [s.id, s]));
        const missing = listData.sessions
          .filter((row) => {
            if (!row?.id) return false;
            const local = localById.get(row.id);
            if (!local) return true;
            return (
              row.updated_at &&
              new Date(row.updated_at).getTime() > new Date(local.updatedAt).getTime() + 2000
            );
          })
          .slice(0, 15);

        if (missing.length === 0) return;
        const restored: ChatSession[] = [];
        for (const row of missing) {
          if (cancelled || !isPurgeGenerationCurrent(generation, authUserId)) return;
          const fullRes = await fetch(
            `/api/supabase?sessionId=${encodeURIComponent(row.id)}`,
            options
          ).catch(() => null);
          if (
            !fullRes?.ok ||
            cancelled ||
            !isPurgeGenerationCurrent(generation, authUserId)
          ) continue;
          const fullData = (await fullRes.json().catch(() => null)) as {
            session?: ChatSession;
          } | null;
          if (cancelled || !isPurgeGenerationCurrent(generation, authUserId)) return;
          const cs = fullData?.session;
          if (
            cs &&
            typeof cs.id === 'string' &&
            Array.isArray(cs.messages) &&
            Array.isArray(cs.files)
          ) {
            restored.push({
              ...cs,
              modelId: normalizeModelId(cs.modelId),
              terminalLogs: Array.isArray(cs.terminalLogs) ? cs.terminalLogs : [],
            });
          }
        }
        if (
          cancelled ||
          !isPurgeGenerationCurrent(generation, authUserId) ||
          restored.length === 0
        ) return;
        setSessions((prev) => {
          const merged = new Map(prev.map((s) => [s.id, s]));
          for (const r of restored) {
            const existing = merged.get(r.id);
            if (
              !existing ||
              new Date(r.updatedAt).getTime() > new Date(existing.updatedAt).getTime()
            ) {
              merged.set(r.id, r);
            }
          }
          return Array.from(merged.values()).sort(
            (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
          );
        });
        setCloudRestoreNotice(
          lang === 'ar'
            ? `✓ تم استعادة ${restored.length} جلسة من Supabase السحابية`
            : `✓ Restored ${restored.length} session(s) from Supabase cloud`
        );
        setTimeout(() => setCloudRestoreNotice(null), 5000);
      } catch {
        // Offline / unconfigured Supabase: local workspace continues normally.
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      restoredUserRef.current = null;
    };
  }, [hydrated, authUserId, lang]);

  const updateSessionById = useCallback(
    (sessionId: string, updater: (sess: ChatSession) => ChatSession) => {
      setSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? updater(s) : s))
      );
    },
    []
  );

  const wasRunningRef = useRef(new Map<string, boolean>());
  // المرحلة 3 (§10): اشتقاق الحالة النهائية من أدلة آخر رسالة عند توقف
  // الجلسة عن العمل — evidence-based، لا يخترع نجاحًا ولا يمس الطابور.
  useEffect(() => {
    for (const s of sessions) {
      const wasRunning = wasRunningRef.current.get(s.id) ?? false;
      const isRunningNow = runningSessionIds.includes(s.id);
      wasRunningRef.current.set(s.id, isRunningNow);
      if (!wasRunning || isRunningNow || s.taskState?.status !== 'running') continue;
      const last = [...s.messages].reverse().find((m) => m.role === 'assistant');
      const record = buildTaskStateRecord({
        ...s.taskState,
        status: deriveTaskStatus({ toolCalls: last?.toolCalls }),
        verificationVerdict: last?.verification
          ? last.verification.passed
            ? 'passed'
            : 'failed'
          : undefined,
      });
      updateSessionById(s.id, (x) =>
        x.taskState?.status === 'running'
          ? {
              ...x,
              taskState: record,
              messages: last
                ? x.messages.map((m) => (m.id === last.id ? { ...m, taskState: record } : m))
                : x.messages,
            }
          : x
      );
    }
  }, [runningSessionIds, sessions, updateSessionById]);

  const handleNewSession = () => {
    const next = createFreshSession(lang);
    setSessions((prev) => [next, ...prev]);
    setActiveSessionId(next.id);
    setSelectedFilePath('index.html');
  };

  // No side effects inside state updaters (StrictMode-safe).
  const handleDeleteSession = (id: string) => {
    abortControllersRef.current.get(id)?.abort();
    abortControllersRef.current.delete(id);
    const remaining = sessions.filter((s) => s.id !== id);
    const next =
      remaining.length > 0 ? remaining : [createFreshSession(lang)];
    setSessions(next);
    setRunningSessionIds((prev) => prev.filter((sid) => sid !== id));
    setPendingPatches((prev) => {
      if (!(id in prev)) return prev;
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
    setPatchConflictErrors((prev) => {
      if (!(id in prev)) return prev;
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
    if (id === activeSessionId || remaining.length === 0) {
      setActiveSessionId(next[0].id);
    }
  };

  const handleApplyPendingPatch = (sessionId: string) => {
    const patch = pendingPatches[sessionId];
    const target = sessionsRef.current.find((s) => s.id === sessionId);
    if (!patch || !target) return;

    const outcome = verifyAndApplyPendingPatch(target.files, patch);
    if (!outcome.ok) {
      const conflictMsg =
        outcome.reason === 'stale-base-conflict'
          ? lang === 'ar'
            ? `تغيّر محتوى الملف يدوياً بعد اقتراح الرقعة (${outcome.stalePaths.join(', ')}). مُنعت الكتابة الصامتة لحماية تعديلاتك.`
            : `Target file(s) changed after this patch was proposed (${outcome.stalePaths.join(', ')}). Silent overwrite blocked.`
          : lang === 'ar'
            ? 'رفضت بوابة الجبر تطبيق الرقعة لوجود خلل بنيوي.'
            : 'Al-Jabr gate blocked patch application due to structural issues.';
      setPatchConflictErrors((prev) => ({ ...prev, [sessionId]: conflictMsg }));
      updateSessionById(sessionId, (s) => ({
        ...s,
        terminalLogs: [...s.terminalLogs, ...outcome.auditLines],
      }));
      return;
    }

    updateSessionById(sessionId, (s) => {
      const verified = verifyAndApplyPendingPatch(s.files, patch);
      if (!verified.ok) {
        return {
          ...s,
          terminalLogs: [...s.terminalLogs, ...verified.auditLines],
        };
      }
      return {
        ...s,
        updatedAt: new Date().toISOString(),
        files: verified.files,
        terminalLogs: [...s.terminalLogs, ...verified.auditLines],
        // مُطبَّق بلا تشغيل اختبارات — تسمية applied-unverified الصادقة.
        appliedPatches: [
          ...(s.appliedPatches ?? []),
          { at: new Date().toISOString(), files: patch.entries.length },
        ],
      };
    });
    setPendingPatches((prev) => {
      const copy = { ...prev };
      delete copy[sessionId];
      return copy;
    });
    setPatchConflictErrors((prev) => {
      const copy = { ...prev };
      delete copy[sessionId];
      return copy;
    });
    if (patch.entries[0]?.path) {
      setSelectedFilePath(patch.entries[0].path);
    }
    setWorkspaceTab('preview');
  };

  const handleRejectPendingPatch = (sessionId: string) => {
    const patch = pendingPatches[sessionId];
    if (!patch) return;
    setPendingPatches((prev) => {
      const copy = { ...prev };
      delete copy[sessionId];
      return copy;
    });
    setPatchConflictErrors((prev) => {
      const copy = { ...prev };
      delete copy[sessionId];
      return copy;
    });
    updateSessionById(sessionId, (s) => ({
      ...s,
      terminalLogs: [
        ...s.terminalLogs,
        `$ patch reject ${patch.patchFingerprint}`,
        '✓ Rejected proposed patch — workspace files unchanged',
      ],
    }));
  };

  const handleStopSession = (sessionId: string) => {
    abortControllersRef.current.get(sessionId)?.abort();
  };

  const handleSendPrompt = async (
    prompt: string,
    attachedFiles?: { name: string; content: string }[],
    preferAlternativeProvider = false,
    opts?: { planSteps?: PlanStep[]; planApproval?: PlanApproval; skipUserAppend?: boolean }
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

    const turnBaseFiles = mergeAttachments(activeSession.files, attachedFiles);

    // Keep rejected prompts and attachments out of subsequent turns and cloud history.
    const stop = checkTurn(prompt, turnBaseFiles);
    if (stop) {
      const notice: ChatMessage = {
        id: newId('msg'), role: 'assistant', timestamp: new Date().toISOString(),
        content: charterNotice(stop, lang).message, modelLabel: lang === 'ar' ? 'ميثاق النظام' : 'Workspace charter',
      };
      updateSessionById(sessionId, s => ({ ...s, messages: [...s.messages, notice] }));
      return;
    }

    // All workspace/message mutations go through functional updaters so edits
    // made while the agent runs are never overwritten by a stale snapshot.
    if (!opts?.skipUserAppend) {
      updateSessionById(sessionId, (s) => ({
        ...s,
        title: s.messages.length === 0 ? prompt.slice(0, 42) : s.title,
        updatedAt: new Date().toISOString(),
        files: mergeAttachments(s.files, attachedFiles),
        messages: [...s.messages, userMsg],
        ...(activeSession.mode === 'agent'
          ? { taskState: buildTaskStateRecord({ status: 'running', goal: prompt }) }
          : {}),
      }));
    }

    const stageProposedUpdates = (
      rawUpdates: UpdatedFileInput[]
    ): { proposal: PendingWorkspacePatch | null; auditLines: string[] } => {
      if (rawUpdates.length === 0) {
        return { proposal: null, auditLines: [] };
      }
      const proposal = buildPendingPatch(turnBaseFiles, rawUpdates);
      if (proposal.entries.length === 0 && proposal.jabr.ok) {
        return {
          proposal: null,
          auditLines: [
            '✓ [muqabala] 0 line changes after compacting identical file output',
          ],
        };
      }
      return {
        proposal,
        auditLines: [
          `$ patch staged #${proposal.patchFingerprint.slice(0, 10)} (${proposal.entries.length} file(s), jabr=${proposal.jabr.ok ? 'pass' : 'blocked'}) — awaiting Apply / Reject`,
        ],
      };
    };

    setRunningSessionIds((prev) => [...prev, sessionId]);
    const controller = new AbortController();
    abortControllersRef.current.set(sessionId, controller);
    let historyMessages = activeSession.messages;
    if (
      preferAlternativeProvider &&
      historyMessages.at(-1)?.role === 'assistant' &&
      historyMessages.at(-1)?.liveFallback &&
      historyMessages.at(-2)?.role === 'user' &&
      historyMessages.at(-2)?.content === prompt
    ) {
      // Do not feed the built-in preview (or a duplicate copy of this prompt)
      // into the live provider selected by the explicit retry action.
      historyMessages = historyMessages.slice(0, -2);
    }
    const priorHistory = historyMessages.slice(-16).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    try {
    // المرحلة 2 (§10): وضع agent مع العلم المفعّل يمر ببطاقة خطة قبل أي
    // تنفيذ — يُطلب اقتراح فقط ويُعرض؛ الاعتماد ينفّذ لاحقًا عبر opts.
    // أي تعذر في الاقتراح ⟵ المسار القديم حرفيًا بلا كسر (تراجع آمن).
    if (
      planCardAvailable &&
      activeSession.mode === 'agent' &&
      !opts?.planApproval &&
      !preferAlternativeProvider &&
      !planProposing
    ) {
      setPlanProposing(true);
      try {
        const planRes = await fetch('/api/agent', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-expected-user': authUserId ?? '',
          },
          body: JSON.stringify({
            prompt,
            lang,
            mode: 'agent',
            modelId: activeSession.modelId,
            history: priorHistory,
            enabledConnectors: connectors.filter((c) => c.enabled).map((c) => c.slug),
            files: turnBaseFiles,
            apiSettings,
            stream: false,
            planOnly: true,
          }),
        });
        if (planRes.ok) {
          const planData = (await planRes.json().catch(() => null)) as {
            plan?: { steps?: PlanStep[] };
          } | null;
          // تعقيم صارم قبل أي عرض/بصمة: خطوات الشبكة غير الموثقة الشكل
          // تُرفض كلها وتسقط للمسار القديم (G3) — لا بطاقة مشوهة أبدًا.
          const steps = sanitizePlanSteps(planData?.plan?.steps);
          if (steps && steps.length > 0) {
            setPendingPlan({ sessionId, prompt, steps });
            updateSessionById(sessionId, (x) => ({
              ...x,
              taskState: buildTaskStateRecord({
                status: 'awaiting-approval',
                goal: prompt,
                planFingerprint: planFingerprint(steps),
                planSteps: steps,
                approvalState: 'pending',
              }),
            }));
            return;
          }
        }
      } catch {
        // الاقتراح اختياري: أي فشل يسقط للمسار القديم أدناه.
      } finally {
        setPlanProposing(false);
      }
    }

      const shouldStream = activeSession.mode !== 'battle';
      if (!authUserId) return;
      const turnStartedAt = Date.now();
      const res = await fetch('/api/agent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-expected-user': authUserId,
        },
        body: JSON.stringify({
          prompt,
          lang,
          mode: activeSession.mode,
          modelId: activeSession.modelId,
          history: priorHistory,
          enabledConnectors: connectors
            .filter((c) => c.enabled)
            .map((c) => c.slug),
          files: turnBaseFiles,
          apiSettings,
          stream: shouldStream,
          ...(preferAlternativeProvider ? { preferAlternativeProvider: true } : {}),
          ...(opts?.planApproval
            ? { planSteps: opts.planSteps ?? [], planApproval: opts.planApproval }
            : {}),
          // السياق فقط: القرارات السابقة، لا نصوص الآراء.
          ...(activeSession.mode === 'council' && councilDecisions.length > 0
            ? { priorDecisions: councilDecisions }
            : {}),
        }),
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;
      if (res.status === 401) {
        // The server rejected the HttpOnly session cookie: back to sign-in.
        applyAuthUser(null);
        throw new Error(
          lang === 'ar'
            ? 'انتهت جلسة الدخول. سجّل الدخول من جديد.'
            : 'Your session has expired. Please sign in again.'
        );
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        if (errData?.error === 'charter-review' || errData?.error === 'charter-block') {
          throw new Error(errData.message);
        }
        if (errData?.error === 'agent-allowance-exhausted') {
          throw new Error(lang === 'ar' ? 'انتهت حصة الاستخدام لهذه الفترة.' : 'Usage limit reached for this period.');
        }
        if (errData?.error === 'quota_exceeded') {
          throw new Error(lang === 'ar' ? 'سقف الاستخدام التراكمي ممتلئ.' : 'Cumulative usage quota exhausted.');
        }
        if (errData?.error === 'agent-paused' || errData?.error === 'agent-allowance-unavailable') {
          throw new Error(lang === 'ar' ? 'تنفيذ الوكيل متوقف مؤقتًا.' : 'Agent execution is temporarily paused.');
        }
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
        streamMsgIdsRef.current.set(sessionId, streamMsgId);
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
        let streamSimulated: boolean | undefined;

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
            if (eventLine === 'event: status') {
              if (typeof payload.simulated === 'boolean') {
                streamSimulated = payload.simulated;
              }
              if (payload.phase === 'reset') {
                streamedText = '';
                updateSessionById(sessionId, (s) => ({
                  ...s,
                  messages: s.messages.map((m) =>
                    m.id === streamMsgId ? { ...m, content: '' } : m
                  ),
                }));
              }
            } else if (eventLine === 'event: chunk' && typeof payload.delta === 'string') {
              streamedText += payload.delta;
              updateSessionById(sessionId, (s) => ({
                ...s,
                messages: s.messages.map((m) =>
                  m.id === streamMsgId ? { ...m, content: streamedText } : m
                ),
              }));
            } else if (eventLine === 'event: done') {
              data = payload;
            } else if (eventLine === 'event: error') {
              throw new Error('stream-error');
            }
          }
        }

        const updatedFiles: UpdatedFileInput[] = Array.isArray(data.updatedFiles)
          ? (data.updatedFiles as UpdatedFileInput[])
          : [];
        const resolvedSimulated =
          typeof data.simulated === 'boolean'
            ? data.simulated
            : (streamSimulated ?? true);

        const staged = stageProposedUpdates(updatedFiles);

        updateSessionById(sessionId, (s) => ({
          ...s,
          updatedAt: new Date().toISOString(),
          terminalLogs: [
            ...s.terminalLogs,
            ...(Array.isArray(data.terminalOutput) ? data.terminalOutput : []),
            ...staged.auditLines,
          ],
          messages: s.messages.map((m) =>
            m.id === streamMsgId
              ? {
                  ...m,
                  content: ((data.content as string) || streamedText || 'Done.') as string,
                  thinking: data.thinking as string | undefined,
                  thinkingDurationMs: data.thinkingDurationMs as number | undefined,
                  toolCalls: data.toolCalls as ChatMessage['toolCalls'],
                  modelLabel: data.modelLabel as string | undefined,
                  simulated: resolvedSimulated,
                  liveFallback:
                    typeof data.fallbackReason === 'string' &&
                    data.fallbackReason !== 'no-api-key-configured',
                  // فحص المخرجات يمرّ إلى الواجهة: يُحسب في المحرك ثم كان يُهمَل.
                  verification: data.verification as ChatMessage['verification'],
                  planShadowChecks: data.planShadowChecks as number | undefined,
                  intentAlignment: data.intentAlignment as ChatMessage['intentAlignment'],
                  evidenceDecision: data.evidenceDecision as ChatMessage['evidenceDecision'],
                  taskLifecycle: data.taskLifecycle as ChatMessage['taskLifecycle'],
                  guardLines: guardLinesFrom(data.terminalOutput),
                  suggestions: data.suggestions as string[] | undefined,
                }
              : m
          ),
        }));

        streamMsgIdsRef.current.delete(sessionId);
        if (staged.proposal) {
          setPendingPatches((prev) => ({
            ...prev,
            [sessionId]: staged.proposal!,
          }));
          setPatchConflictErrors((prev) => {
            if (!(sessionId in prev)) return prev;
            const copy = { ...prev };
            delete copy[sessionId];
            return copy;
          });
          setWorkspaceOpen(true);
          setWorkspaceTab('diff');
          if (window.innerWidth < 1024) setMobileView('studio');
        }
        return;
      }

      data = await res.json();
      setLastTurnMs(Date.now() - turnStartedAt);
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
        traceId: typeof data.traceId === 'string' ? data.traceId : undefined,
        simulated: data.source === 'sunnah-register' ? undefined : data.simulated !== false,
        liveFallback:
          typeof data.fallbackReason === 'string' &&
          data.fallbackReason !== 'no-api-key-configured',
        suggestions: data.suggestions as string[] | undefined,
        // نفس السبب: نتيجة الفحص دليل، لا زينة تُترك في الخادم.
        verification: data.verification as ChatMessage['verification'],
        planShadowChecks: data.planShadowChecks as number | undefined,
        intentAlignment: data.intentAlignment as ChatMessage['intentAlignment'],
        evidenceDecision: data.evidenceDecision as ChatMessage['evidenceDecision'],
        taskLifecycle: data.taskLifecycle as ChatMessage['taskLifecycle'],
        guardLines: guardLinesFrom(data.terminalOutput),
        council: data.council as ChatMessage['council'],
        battleCandidates: data.battleCandidates as ChatMessage['battleCandidates'],
        battleVote: null,
      };

      // سجّل القرار فقط — الآراء تبقى في الرسالة ولا تدخل الذاكرة.
      const councilRecord = assistantMsg.council;
      if (councilRecord) {
        setCouncilDecisions((prev) =>
          [
            {
              decision: councilRecord.decision,
              rationale: councilRecord.rationale.slice(0, 240),
              prompt: prompt.slice(0, 120),
              decidedAt: new Date().toISOString(),
            },
            ...prev,
          ].slice(0, MAX_STORED_COUNCIL_DECISIONS)
        );
      }

      const staged = stageProposedUpdates(updatedFiles);

      updateSessionById(sessionId, (s) => ({
        ...s,
        updatedAt: new Date().toISOString(),
        messages: [...s.messages, assistantMsg],
        terminalLogs: [
          ...s.terminalLogs,
          ...(Array.isArray(data.terminalOutput) ? data.terminalOutput : []),
          ...staged.auditLines,
        ],
      }));

      if (staged.proposal) {
        setPendingPatches((prev) => ({
          ...prev,
          [sessionId]: staged.proposal!,
        }));
        setPatchConflictErrors((prev) => {
          if (!(sessionId in prev)) return prev;
          const copy = { ...prev };
          delete copy[sessionId];
          return copy;
        });
        setWorkspaceOpen(true);
        setWorkspaceTab('diff');
        if (window.innerWidth < 1024) setMobileView('studio');
      }
    } catch (err) {
      if (controller.signal.aborted) {
        const stoppedNote = lang === 'ar' ? '\n\n_⏹ أُوقف التوليد بواسطة المستخدم._' : '\n\n_⏹ Stopped by user._';
        const activeStreamId = streamMsgIdsRef.current.get(sessionId);
        updateSessionById(sessionId, (s) => ({
          ...s,
          messages: activeStreamId
            ? s.messages.map((m) =>
                m.id === activeStreamId
                  ? {
                      ...m,
                      content:
                        (m.content ||
                          (lang === 'ar' ? 'تم إيقاف الطلب قبل وصول أول رد.' : 'Stopped before the first token arrived.')) +
                        stoppedNote,
                    }
                  : m
              )
            : [
                ...s.messages,
                {
                  id: newId('msg'),
                  role: 'assistant',
                  content: lang === 'ar' ? '⏹ تم إيقاف الطلب.' : '⏹ Request stopped.',
                  timestamp: new Date().toISOString(),
                  simulated: true,
                },
              ],
        }));
        return;
      }
      const message = err instanceof Error ? err.message : '';
      const isRateLimit = /429|Too many|عدد كبير|سقف الاستخدام التراكمي|Cumulative usage quota/.test(message);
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
      streamMsgIdsRef.current.delete(sessionId);
      if (abortControllersRef.current.get(sessionId) === controller) {
        abortControllersRef.current.delete(sessionId);
      }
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

  // Read-only diagnostics console. It has no shell and no free-form execution:
  // local workspace commands inspect the actual browser state; network commands
  // call authenticated, rate-limited read-only endpoints.
  const handleRunTerminalCommand = async (cmd: string) => {
    if (!activeSession) return;
    const session = activeSession;
    const sessionId = session.id;
    const trimmed = cmd.trim();
    if (trimmed === 'clear') {
      updateSessionById(sessionId, (s) => ({ ...s, terminalLogs: [] }));
      return;
    }

    updateSessionById(sessionId, (s) => ({
      ...s,
      terminalLogs: [...s.terminalLogs, `$ ${trimmed}`],
    }));

    let output = '';
    try {
      if (trimmed === 'help') {
        output =
          'Live read-only diagnostics console (no shell execution).\nAllowed: ls, cat <workspace-file>, git status, git log, checks, health, clear';
      } else if (trimmed === 'ls') {
        output = session.files.length ? session.files.map((file) => file.path).join('\n') : '(empty workspace)';
      } else if (trimmed.startsWith('cat ')) {
        const target = trimmed.slice(4).trim();
        const found = session.files.find((file) => file.path === target);
        output = found
          ? found.content.slice(0, 4000) + (found.content.length > 4000 ? '\n… [truncated]' : '')
          : `cat: ${target}: No such workspace file`;
      } else if (trimmed === 'git status') {
        const modified = session.files.filter((file) => file.content !== file.originalContent);
        output =
          modified.length === 0
            ? `Workspace branch ${session.branch}\nlocal workspace snapshot clean`
            : `Workspace branch ${session.branch}\nLocal workspace changes:\n${modified
                .map((file) => `  modified:   ${file.path}`)
                .join('\n')}`;
      } else if (trimmed === 'git log') {
        const res = await fetch(`/api/github?repo=${encodeURIComponent(session.repo)}`, {
          cache: 'no-store',
        });
        const data = (await res.json()) as {
          synced?: boolean;
          error?: string;
          commits?: { sha?: string; message?: string; author?: string; date?: string }[];
        };
        if (!res.ok || data.synced !== true) throw new Error(data.error || `http-${res.status}`);
        output = (data.commits || [])
          .map(
            (commit) =>
              `${commit.sha || 'unknown'}  ${String(commit.message || '').split('\n')[0]}\n` +
              `  ${commit.author || 'unknown'} · ${commit.date || 'unknown date'}`
          )
          .join('\n');
        if (!output) output = '(no commits returned by GitHub)';
      } else if (trimmed === 'checks') {
        const params = new URLSearchParams({ repo: session.repo, branch: session.branch });
        const res = await fetch(`/api/diagnostics?${params}`, { cache: 'no-store' });
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          commitSha?: string;
          combinedStatus?: string;
          statuses?: { context?: string; state?: string; description?: string }[];
          workflows?: { name?: string; status?: string; conclusion?: string | null }[];
        };
        if (!res.ok || data.ok !== true) throw new Error(data.error || `http-${res.status}`);
        const lines = [
          `commit: ${data.commitSha || 'unknown'}`,
          `combined status: ${data.combinedStatus || 'unknown'}`,
          ...(data.statuses || []).map(
            (status) => `status  ${status.context || 'check'}: ${status.state || 'unknown'}${status.description ? ` — ${status.description}` : ''}`
          ),
          ...(data.workflows || []).map(
            (workflow) => `workflow  ${workflow.name || 'workflow'}: ${workflow.conclusion || workflow.status || 'unknown'}`
          ),
        ];
        output = lines.join('\n');
      } else if (trimmed === 'health') {
        const res = await fetch('/api/health', { cache: 'no-store' });
        const data = (await res.json()) as {
          ok?: boolean;
          status?: string;
          commitSha?: string | null;
          checks?: { liveLlmProviders?: string[]; distributedRateLimit?: boolean };
        };
        if (!res.ok || data.ok !== true) throw new Error(`http-${res.status}`);
        output = [
          `status: ${data.status || 'unknown'}`,
          `commit: ${data.commitSha || 'unknown'}`,
          `LLM providers: ${(data.checks?.liveLlmProviders || []).join(', ') || 'none'}`,
          `distributed rate limit: ${data.checks?.distributedRateLimit ? 'configured' : 'local fallback'}`,
        ].join('\n');
      } else {
        output = `Rejected: command is outside the read-only allowlist. Type "help".`;
      }
    } catch (cause) {
      output = `Diagnostic failed: ${cause instanceof Error ? cause.message : 'request-failed'}`;
    }

    updateSessionById(sessionId, (s) => ({
      ...s,
      terminalLogs: [...s.terminalLogs, output],
    }));
  };

  // فحص الصحة من الـ palette: استجابة حقيقية تُضاف كسطر سجلّ في الطرفية.
  const runHealthCheckFromPalette = async () => {
    setWorkspaceOpen(true);
    setWorkspaceTab('terminal');
    if (window.innerWidth < 1024) setMobileView('studio');
    let line: string;
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      line = formatHealthLogLine(res.ok ? await res.json() : null);
      if (!res.ok) line = `✗ health: HTTP ${res.status}`;
    } catch {
      line = '✗ health: تعذّر الوصول / unreachable';
    }
    if (activeSession) {
      updateSessionById(activeSession.id, (sess) => ({
        ...sess,
        terminalLogs: [...sess.terminalLogs, line],
      }));
    }
  };

  const commandActions = buildCommandDeckActions({
    lang,
    onNewSession: () => { handleNewSession(); setActiveNav('chat'); },
    onOpenLeaderboard: () => setActiveNav('leaderboard'),
    onOpenConnectors: () => setConnectorsModalOpen(true),
    onOpenSettings: () => setSettingsModalOpen(true),
    onToggleLanguage: () => setLang((value) => value === 'ar' ? 'en' : 'ar'),
    onOpenDiagnosticsConsole: () => {
      setWorkspaceOpen(true);
      setWorkspaceTab('terminal');
      if (window.innerWidth < 1024) setMobileView('studio');
    },
    onRunHealthCheck: () => { void runHealthCheckFromPalette(); },
  });
  const matchingCommands = commandActions.filter((item) =>
    item.label.toLocaleLowerCase().includes(commandQuery.toLocaleLowerCase())
  );

  // ---- Mandatory sign-in gate -------------------------------------------
  // Nothing of the app is rendered for a visitor who is not signed in. The
  // API routes enforce the same rule on the server (src/lib/requireAuth.ts).
  if (authUser && !hydrated) {
    return (
      <div
        role="status"
        aria-busy="true"
        className="h-dvh w-screen flex items-center justify-center bg-zinc-50 dark:bg-[#0c0e13]"
      >
        <Loader2 className="w-6 h-6 animate-spin text-zinc-500" />
      </div>
    );
  }

  // An AAL1 cookie session with an enrolled factor is NOT a signed-in
  // workspace: the server answers mfa-required on every protected API, so
  // mounting the workspace here would strand the user in front of 403s with
  // no way to enter the code. This is the state after an OAuth return or a
  // reload with a live AAL1 cookie — hold the mandatory page on the MFA
  // challenge (the same AuthModal the email sign-in flow uses inline) until
  // verify promotes the session to AAL2.
  if (status.mfaRequired && status.mfaFactorId) {
    return (
      <div
        dir={lang === 'ar' ? 'rtl' : 'ltr'}
        className="h-dvh w-screen bg-zinc-50 dark:bg-[#0c0e13]"
      >
        <AuthModal
          open
          variant="page"
          lang={lang}
          user={null}
          externalError={authError}
          unavailable={authUnavailable}
          notConfigured={authNotConfigured}
          mfaRequiredFactorId={status.mfaFactorId}
          mfaPendingUser={status.user}
          onToggleLang={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
          onClose={() => setAuthError(null)}
          onAuthChange={(next) => {
            setAuthError(null);
            setAuthModalOpen(false);
            applyAuthUser(next);
          }}
        />
      </div>
    );
  }

  if (!authUser) {
    return (
      <div
        dir={lang === 'ar' ? 'rtl' : 'ltr'}
        className="h-dvh w-screen bg-zinc-50 dark:bg-[#0c0e13]"
      >
        <AuthModal
          open
          variant="page"
          lang={lang}
          user={null}
          externalError={authError}
          unavailable={authUnavailable}
          notConfigured={authNotConfigured}
          onToggleLang={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
          onClose={() => setAuthError(null)}
          onAuthChange={(next) => {
            setAuthError(null);
            setAuthModalOpen(false);
            applyAuthUser(next);
          }}
        />
      </div>
    );
  }

  return (
    <div
      lang={lang}
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="celasay-app h-dvh w-screen flex overflow-hidden bg-zinc-50 dark:bg-[#0c0e13]"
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
        onOpenWorkspace={() => setWorkspaceOpen(true)}
        onStartTemplate={(prompt) => {
          void handleSendPrompt(prompt);
        }}
        onOpenSettings={() => setSettingsModalOpen(true)}
        accountLabel={
          authUser ? authUser.email || authUser.id : null
        }
        onOpenAuth={() => setAuthModalOpen(true)}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        cloudSyncedIds={cloudSyncedIds}
      />

      {/* Main Content Area */}
      {activeNav === 'leaderboard' ? (
        <LeaderboardView
          lang={lang}
          onBackToChat={() => setActiveNav('chat')}
          onSelectModelForChat={(modelId) => {
            if (activeSession) {
              const sessionId = activeSession.id;
              updateSessionById(sessionId, (session) => ({ ...session, modelId }));
            }
            setActiveNav('chat');
          }}
        />
      ) : activeNav === 'plugins' ? (
        <PluginsView
          lang={lang}
          connectors={connectors}
          onOpenConnectorsModal={() => setConnectorsModalOpen(true)}
          onBackToChat={() => setActiveNav('chat')}
        />
      ) : activeNav === 'automations' ? (
        <AutomationsView
          lang={lang}
          onBackToChat={() => setActiveNav('chat')}
          onRunAutomationInChat={(prompt) => {
            setActiveNav('chat');
            handleSendPrompt(prompt);
          }}
        />
      ) : activeNav === 'library' ? (
        <LibraryView
          lang={lang}
          files={activeSession?.files ?? []}
          onOpenFileInStudio={(path) => {
            setActiveNav('chat');
            setWorkspaceOpen(true);
            setSelectedFilePath(path);
          }}
          onBackToChat={() => setActiveNav('chat')}
        />
      ) : activeNav === 'sandboxes' ? (
        <SandboxesView
          lang={lang}
          onBackToChat={() => setActiveNav('chat')}
        />
      ) : activeNav === 'research' ? (
        <WideResearchView
          lang={lang}
          onBackToChat={() => setActiveNav('chat')}
          onSaveArtifactToLibrary={(file) => {
            if (activeSession) {
              const updated = applyUpdatedFiles(activeSession.files, [
                { path: file.path, content: file.content },
              ]);
              updateSessionById(activeSession.id, (sess) => ({
                ...sess,
                files: updated,
              }));
            }
          }}
        />
      ) : (
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
          {setup !== 'idle' && (
            <section aria-live="polite" className="mx-3 mt-3 rounded-xl border border-zinc-300 bg-white p-4 text-sm dark:border-white/15 dark:bg-zinc-900">
              {setup === 'preparing' && (lang === 'ar' ? 'جارٍ تجهيز مساحة عملك…' : 'Preparing your workspace…')}
              {setup === 'failed' && (lang === 'ar' ? 'لم يكتمل التجهيز السحابي. يمكنك العمل محليًا وإعادة التحميل للمحاولة.' : 'Cloud setup failed. Continue locally or reload to retry.')}
              {setup === 'drive' && (
                <>
                  <h2 className="font-semibold">{lang === 'ar' ? 'مساحتك جاهزة. هل تريد ربط Google Drive؟' : 'Your workspace is ready. Connect Google Drive?'}</h2>
                  <p className="mt-1 text-xs leading-5">{lang === 'ar' ? 'اختياري. ستوافق في Google على مشاركة عنوان بريدك وإدارة الملفات التي تنشئها أو تفتحها بهذا التطبيق فقط. يمكنك الفصل من الموصلات.' : 'Optional. Approve your email address and access to files you create or open with this app in Google. Disconnect anytime in Connectors.'}</p>
                  <a href="/api/connectors/google-drive/connect" className="mt-3 inline-block rounded-lg bg-red-600 px-4 py-2 font-medium text-white">{lang === 'ar' ? 'المتابعة إلى Google' : 'Continue to Google'}</a>
                </>
              )}
              {setup !== 'preparing' && <button type="button" onClick={() => setSetup('idle')} className="ms-3 px-2 py-2 underline">{lang === 'ar' ? 'المتابعة دون ربط' : 'Continue without connecting'}</button>}
            </section>
          )}
          {privateFiles && (
            <div role="status" className="bg-amber-100 text-amber-950 px-4 py-2 text-sm">
              {lang === 'ar' ? 'توقّفت المزامنة السحابية. ' : 'Cloud sync paused. '}
              {charterNotice(privateFiles, lang).message}
            </div>
          )}
          {cloudRestoreNotice && (
            <div role="status" className="absolute top-2 inset-x-4 lg:inset-x-auto lg:end-4 z-40 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-600 dark:text-emerald-300 text-xs font-semibold shadow-lg">
              {cloudRestoreNotice}
            </div>
          )}
          {workspaceOpen && (
            <div className="lg:hidden shrink-0 h-11 px-3 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#101217] flex items-center justify-between gap-2">
              <div
                role="group"
                aria-label={lang === 'ar' ? 'تبديل عرض المحادثة والاستوديو' : 'Switch between chat and studio'}
                className="inline-flex rounded-xl bg-zinc-100 dark:bg-zinc-800/90 p-0.5 text-xs w-full"
              >
                <button
                  type="button"
                  onClick={() => setMobileView('chat')}
                  aria-pressed={mobileView === 'chat'}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition ${mobileView === 'chat' ? 'bg-white dark:bg-zinc-950 text-brand-red-600 dark:text-brand-red-400 shadow-sm' : 'text-zinc-500'}`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'المحادثة' : 'Chat'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMobileView('studio')}
                  aria-pressed={mobileView === 'studio'}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition ${mobileView === 'studio' ? 'bg-white dark:bg-zinc-950 text-brand-red-600 dark:text-brand-red-400 shadow-sm' : 'text-zinc-500'}`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'المعاينة والملفات' : 'Studio'}</span>
                </button>
              </div>
            </div>
          )}
          <div className="flex-1 flex min-h-0 min-w-0 overflow-hidden relative">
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
                aria-label={lang === 'ar' ? 'إغلاق التنبيه' : 'Dismiss warning'}
              >
                ×
              </button>
            </div>
          )}

          <div className={`${workspaceOpen && mobileView === 'studio' ? 'hidden lg:flex' : 'flex'} flex-1 min-w-0 min-h-0 flex-col`}>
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
            isRunning={activeSessionRunning || planProposing}
            onStop={() => activeSession && handleStopSession(activeSession.id)}
            onOpenMobileMenu={() => setMobileSidebarOpen(true)}
            onOpenCommandPalette={() => {
              commandReturnFocusRef.current = document.activeElement as HTMLElement | null;
              setCommandQuery('');
              setCommandOpen(true);
            }}
            onNewSession={handleNewSession}
            connectors={connectors}
            onOpenConnectors={() => setConnectorsModalOpen(true)}
            onSendPrompt={handleSendPrompt}
            onVoteBattle={handleVoteBattle}
            workspaceOpen={workspaceOpen}
            onToggleWorkspace={() => setWorkspaceOpen((o) => !o)}
            onFocusFileInStudio={(filePath: string) => {
              setSelectedFilePath(filePath);
              setWorkspaceOpen(true);
              setWorkspaceTab('code');
              if (window.innerWidth < 1024) setMobileView('studio');
            }}
            onSelectNav={setActiveNav}
            repoName={activeSession?.repo || DEFAULT_REPO}
            branchName={activeSession?.branch || DEFAULT_BRANCH}
            telemetry={{ lastTurnMs, providers: healthTelemetry.providers, metricsSource: healthTelemetry.metricsSource }}
            planCard={
              shownPendingPlan
                ? {
                    lang,
                    steps: shownPendingPlan.steps,
                    fingerprint: planFingerprint(shownPendingPlan.steps),
                    state: !shownPendingPlan.approval
                      ? 'pending'
                      : approvalMatchesPlan(shownPendingPlan.approval, shownPendingPlan.steps)
                        ? 'approved'
                        : 'stale',
                    onApprove: () => {
                      const current = shownPendingPlan;
                      if (!current || current.steps.length === 0) {
                        setPendingPlan(null);
                        return;
                      }
                      const approval = approvePlan(current.steps);
                      setPendingPlan(null);
                      updateSessionById(current.sessionId, (x) => ({
                        ...x,
                        taskState: buildTaskStateRecord({
                          status: 'running',
                          goal: current.prompt,
                          planFingerprint: planFingerprint(current.steps),
                          planSteps: current.steps,
                          approvalState: 'approved',
                          approvalFingerprint: approval.fingerprint,
                        }),
                      }));
                      void handleSendPrompt(current.prompt, undefined, false, {
                        planSteps: current.steps,
                        planApproval: approval,
                        skipUserAppend: true,
                      });
                    },
                    onCancel: () => {
                      if (shownPendingPlan) {
                        updateSessionById(shownPendingPlan.sessionId, (x) => ({
                          ...x,
                          taskState: buildTaskStateRecord({
                            status: deriveTaskStatus({ cancelled: true }),
                            goal: shownPendingPlan.prompt,
                            approvalState: 'cancelled',
                          }),
                        }));
                        setDismissedPlanKey(
                          `${shownPendingPlan.sessionId}:${planFingerprint(shownPendingPlan.steps)}`
                        );
                      }
                      setPendingPlan(null);
                    },
                    onRemoveStep: (stepId: string) => {
                      const current = shownPendingPlan;
                      if (!current) return;
                      const steps = current.steps.filter((s) => s.stepId !== stepId);
                      setPendingPlan({ ...current, steps });
                      updateSessionById(current.sessionId, (x) => {
                        const priorApproval = x.taskState?.approvalFingerprint;
                        return {
                          ...x,
                          taskState: buildTaskStateRecord({
                            status: 'awaiting-approval',
                            goal: current.prompt,
                            planFingerprint: planFingerprint(steps),
                            planSteps: steps,
                            approvalFingerprint: priorApproval,
                            approvalState: !priorApproval
                              ? 'pending'
                              : approvalMatchesPlan({ fingerprint: priorApproval }, steps)
                                ? 'approved'
                                : 'stale',
                          }),
                        };
                      });
                    },
                  }
                : null
            }
          />
          </div>

          {workspaceOpen && activeSession && (
            <div className={`${mobileView === 'chat' ? 'hidden lg:flex' : 'flex'} w-full lg:w-[48%] xl:w-[50%] min-h-0 min-w-0 flex-col`}>
            <WorkspaceStudio
              lang={lang}
              activeTab={workspaceTab}
              timeline={buildTraceTimeline(activeSession)}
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
                updateSessionById(sessionId, (s) => {
                  if (s.files.some((f) => f.path === path)) return s;
                  return {
                    ...s,
                    files: [
                      ...s.files,
                      {
                        path,
                        content: starterContentForPath(path),
                        originalContent: '',
                        language: languageForPath(path),
                        updatedAt: new Date().toISOString(),
                      },
                    ],
                  };
                });
                setSelectedFilePath(path);
              }}
              onCommitSnapshot={(message) => {
                const sessionId = activeSession.id;
                updateSessionById(sessionId, (s) => ({
                  ...s,
                  files: s.files.map((f) => ({ ...f, originalContent: f.content })),
                  terminalLogs: [
                    ...s.terminalLogs,
                    `$ workspace snapshot "${message}"`,
                    `✓ [${s.branch}] ${message} (local workspace snapshot; not pushed)`,
                  ],
                }));
              }}
              terminalLogs={activeSession.terminalLogs}
              onRunTerminalCommand={handleRunTerminalCommand}
              repoName={activeSession.repo}
              branchName={activeSession.branch}
              pendingPatch={pendingPatches[activeSession.id] ?? null}
              patchConflictError={patchConflictErrors[activeSession.id] ?? null}
              onApplyPendingPatch={() => handleApplyPendingPatch(activeSession.id)}
              onRejectPendingPatch={() => handleRejectPendingPatch(activeSession.id)}
            />
            </div>
          )}
          </div>
        </div>
      )}

      {commandOpen && (
        <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/75 px-4 pt-[12vh]" onMouseDown={(event) => { if (event.target === event.currentTarget) setCommandOpen(false); }}>
          <section
            ref={commandPaletteRef}
            role="dialog"
            aria-modal="true"
            aria-label={lang === 'ar' ? 'لوحة الأوامر' : 'Command palette'}
            tabIndex={-1}
            className="celasay-command w-full max-w-xl overflow-hidden rounded-lg border border-white/10 shadow-2xl focus:outline-none"
          >
            <div className="flex items-center gap-3 border-b border-white/10 px-4 py-4">
              <Search className="h-4 w-4 text-brand-red-300" />
              <input
                ref={commandInputRef}
                autoFocus
                value={commandQuery}
                onChange={(event) => setCommandQuery(event.target.value)}
                aria-label={lang === 'ar' ? 'ابحث في لوحة الأوامر' : 'Search commands'}
                placeholder={lang === 'ar' ? 'ابحث عن أمر أو مساحة عمل…' : 'Search commands and workspace…'}
                className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-500"
              />
              <button type="button" onClick={() => setCommandOpen(false)} aria-label={lang === 'ar' ? 'إغلاق' : 'Close'} className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10"><X className="h-4 w-4" /></button>
            </div>
            <div className="max-h-[55vh] overflow-y-auto p-2">
              {matchingCommands.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => { item.run(); setCommandOpen(false); }}
                    className="group flex w-full items-center gap-3 rounded-xl px-3 py-3 text-start text-sm text-zinc-200 transition hover:bg-white/[.07] hover:text-white"
                  >
                    <span className="grid h-9 w-9 place-items-center rounded-lg border border-white/10 bg-white/[.03] text-brand-red-300 group-hover:border-brand-red-500/30">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="flex-1">{item.label}</span>
                    <kbd className="text-[10px] text-zinc-500">{item.shortcut}</kbd>
                  </button>
                );
              })}
              {matchingCommands.length === 0 && (
                <p className="px-4 py-8 text-center text-sm text-zinc-500">
                  {lang === 'ar' ? 'لا توجد أوامر مطابقة' : 'No matching commands'}
                </p>
              )}
            </div>
            <div className="flex items-center justify-between border-t border-white/10 px-4 py-2.5 text-[10px] text-zinc-500"><span>{lang === 'ar' ? 'تنقّل سريع داخل مساحة عملك' : 'Fast navigation for your workspace'}</span><span>ESC <span className="text-zinc-700">·</span> ⌘ K</span></div>
          </section>
        </div>
      )}

      {/* Modals — mounted only while open: both components already render
          null when closed (SettingsModal remounts its dialog on every open),
          so conditional mounting is behavior-identical and lets the dynamic
          chunks above load on demand instead of at first paint. */}
      {connectorsModalOpen && (
      <ConnectorsModal
        open={connectorsModalOpen}
        lang={lang}
        connectors={connectors}
        activeSession={activeSession}
        ownerToken={ownerToken}
        authUserId={authUserId ?? null}
        connectorNotice={connectorNotice}
        onClearNotice={() => setConnectorNotice(null)}
        onClose={() => setConnectorsModalOpen(false)}
        onToggleConnector={(slug) =>
          setConnectors((prev) =>
            prev.map((c) => (c.slug === slug ? { ...c, enabled: !c.enabled } : c))
          )
        }
      />
      )}

      {settingsModalOpen && (
      <SettingsModal
        account={authUserId}
        open={settingsModalOpen}
        lang={lang}
        settings={apiSettings}
        onSave={setApiSettings}
        onVerifiedPurge={handleVerifiedPurge}
        onClose={() => setSettingsModalOpen(false)}
      />
      )}

      <AuthModal
        open={authModalOpen}
        lang={lang}
        user={authUser}
        externalError={authError}
        unavailable={authUnavailable}
        notConfigured={authNotConfigured}
        onClose={() => {
          setAuthModalOpen(false);
          setAuthError(null);
        }}
        onAuthChange={(next) => {
          setAuthError(null);
          applyAuthUser(next);
        }}
      />
    </div>
  );
}

