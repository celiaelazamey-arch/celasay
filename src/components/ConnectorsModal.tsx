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
  HardDrive,
  UploadCloud,
  Unlink,
  FileText,
  Layers,
  Box,
  Search,
} from 'lucide-react';
import { ChatSession, ConnectorApp, Language } from '@/types/arena';
import { DEFAULT_REPO } from '@/data/arenaData';
import {
  resolveVercelStatus,
  VERCEL_DOMAINS_SETTINGS_URL,
  type VercelStatusResponse,
} from '@/lib/vercelStatus';
import { trapDialogFocus } from '@/lib/focusTrap';
import { syncSessionToCloud } from '@/lib/cloudSync';
import GoogleWorkspaceCard, {
  type GoogleWorkspaceStatus,
} from '@/components/GoogleWorkspaceCard';

interface ConnectorsModalProps {
  open: boolean;
  lang: Language;
  connectors: ConnectorApp[];
  activeSession?: ChatSession;
  ownerToken: string;
  /** Changes when the user signs in/out, so the cloud status is re-read. */
  authUserId: string | null;
  connectorNotice?: { kind: 'success' | 'error'; message: string } | null;
  onClearNotice?: () => void;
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

interface GoogleDriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
}

/** Normalized OAuth status shape returned by every /api/connectors/<name>/status. */
interface OAuthConnectorStatus {
  ok?: boolean;
  configured?: boolean;
  connected?: boolean;
  accountEmail?: string | null;
  updatedAt?: string | null;
}

const CHECKING_STATUS_MESSAGE: Record<Language, string> = {
  ar: 'جارٍ التحقق من الحالة…',
  en: 'Checking status…',
};

const STATUS_FETCH_ERROR_MESSAGE: Record<Language, string> = {
  ar: 'تعذّر جلب حالة الموصّل — تحقق من اتصالك وأعد المحاولة.',
  en: 'Could not fetch the connector status — check your connection and retry.',
};

const DISCONNECT_ERROR_MESSAGE: Record<Language, string> = {
  ar: 'تعذّر الفصل — بقي الموصّل متصلًا. أعد المحاولة.',
  en: 'Disconnect failed — the connector is still connected. Try again.',
};

/**
 * Relative "last updated" rendering for a connector's `updatedAt`. Returns
 * null for missing/invalid timestamps so the card simply omits the line
 * instead of printing a fabricated time.
 */
function formatUpdatedAt(iso: string | null | undefined, lang: Language): string | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return null;
  const diffSec = Math.round((at - Date.now()) / 1000);
  const abs = Math.abs(diffSec);
  const fmt = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
  if (abs >= 86400) return fmt.format(Math.round(diffSec / 86400), 'day');
  if (abs >= 3600) return fmt.format(Math.round(diffSec / 3600), 'hour');
  if (abs >= 60) return fmt.format(Math.round(diffSec / 60), 'minute');
  return fmt.format(diffSec, 'second');
}

/** Visible, announced failures for one card: status-probe or disconnect. */
function ConnectorAlerts({ messages }: { messages: (string | null | undefined)[] }) {
  return (
    <>
      {messages
        .filter((m): m is string => Boolean(m))
        .map((message) => (
          <div key={message} role="alert" className="text-[11px] text-red-400">
            ⚠ {message}
          </div>
        ))}
    </>
  );
}

/** Per-connector status refresh: re-fetches this card's status only. */
function ReCheckButton({
  label,
  refreshing,
  disabled,
  onClick,
}: {
  label: string;
  refreshing: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || refreshing}
      aria-busy={refreshing}
      className="inline-flex items-center gap-1 px-3 py-2 rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-60 text-xs font-semibold transition"
    >
      <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
      <span>{label}</span>
    </button>
  );
}

interface GoogleDriveData {
  ok?: boolean;
  configured?: boolean;
  connected?: boolean;
  accountEmail?: string;
  scope?: string;
  requiresReconsent?: boolean;
  folderUrl?: string;
  error?: string;
  files?: GoogleDriveFile[];
  updatedAt?: string | null;
}

// Lists the cloud sessions of the signed-in account via HttpOnly session cookies.
async function fetchSupabaseStatus(
  ownerToken: string
): Promise<SupabaseData | null> {
  try {
    const res = await fetch('/api/supabase', {
      headers: { 'x-owner-token': ownerToken },
      cache: 'no-store',
    });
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
  connectorNotice,
  onClearNotice,
  onClose,
  onToggleConnector,
}: ConnectorsModalProps) {
  const [selectedSlug, setSelectedSlug] = useState<string | null>('supabase');
  const [ghData, setGhData] = useState<GithubData | null>(null);
  const [vercelData, setVercelData] = useState<VercelStatusResponse | null>(null);
  const [vercelBusy, setVercelBusy] = useState(false);
  const [sbData, setSbData] = useState<SupabaseData | null>(null);
  const [driveData, setDriveData] = useState<GoogleDriveData | null>(null);
  const [googleWorkspaceData, setGoogleWorkspaceData] =
    useState<GoogleWorkspaceStatus | null>(null);
  const [syncingDb, setSyncingDb] = useState(false);
  const [syncSuccess, setSyncSuccess] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncingDrive, setSyncingDrive] = useState(false);
  const [syncingProject, setSyncingProject] = useState(false);
  const [indexingDrive, setIndexingDrive] = useState(false);
  const [driveIndexQuery, setDriveIndexQuery] = useState('');
  const [searchingDriveIndex, setSearchingDriveIndex] = useState(false);
  const [driveIndexMatches, setDriveIndexMatches] = useState<{
    available: boolean;
    matches: { driveFileId: string; name: string; webViewLink: string | null; similarity: number }[];
  } | null>(null);
  const [driveSuccess, setDriveSuccess] = useState<string | null>(null);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [notionData, setNotionData] = useState<{
    ok?: boolean;
    configured?: boolean;
    connected?: boolean;
    accountEmail?: string | null;
    updatedAt?: string | null;
  } | null>(null);
  const [notionBusy, setNotionBusy] = useState(false);
  const [ghOauthData, setGhOauthData] = useState<{
    ok?: boolean;
    configured?: boolean;
    connected?: boolean;
    accountEmail?: string | null;
    updatedAt?: string | null;
  } | null>(null);
  const [ghOauthBusy, setGhOauthBusy] = useState(false);
  const [linearData, setLinearData] = useState<{
    ok?: boolean;
    configured?: boolean;
    connected?: boolean;
    accountEmail?: string | null;
    updatedAt?: string | null;
  } | null>(null);
  const [linearBusy, setLinearBusy] = useState(false);
  const [linearIssues, setLinearIssues] = useState<
    { identifier: string; title: string; url: string; state: string | null }[] | null
  >(null);
  const [linearIssuesStatus, setLinearIssuesStatus] = useState<string | null>(null);
  const [dropboxData, setDropboxData] = useState<{
    ok?: boolean;
    configured?: boolean;
    connected?: boolean;
    accountEmail?: string | null;
    updatedAt?: string | null;
  } | null>(null);
  const [dropboxBusy, setDropboxBusy] = useState(false);
  const [dropboxAccountStatus, setDropboxAccountStatus] = useState<string | null>(null);
  // Honest-status bookkeeping, keyed by connector slug: a failed status probe
  // must surface (not be swallowed), and a refresh re-fetches one connector.
  const [statusErrors, setStatusErrors] = useState<Record<string, string | null>>({});
  const [statusRefreshing, setStatusRefreshing] = useState<Record<string, boolean>>({});
  const [disconnectErrors, setDisconnectErrors] = useState<Record<string, string | null>>({});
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

  /** Fetch one OAuth connector's status; failures surface instead of vanishing. */
  async function loadOAuthStatus(
    key: string,
    url: string,
    setData: (data: OAuthConnectorStatus) => void
  ) {
    setStatusRefreshing((prev) => ({ ...prev, [key]: true }));
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`http-${res.status}`);
      const data = (await res.json()) as OAuthConnectorStatus;
      setData(data);
      setStatusErrors((prev) => ({ ...prev, [key]: null }));
    } catch {
      setStatusErrors((prev) => ({ ...prev, [key]: STATUS_FETCH_ERROR_MESSAGE[lang] }));
    } finally {
      setStatusRefreshing((prev) => ({ ...prev, [key]: false }));
    }
  }

  /**
   * Drive status probe (F8 unified contract), then the legacy file listing
   * merged into one shape. Only the status half gates the card state: a
   * listing failure leaves the status on screen rather than erroring it.
   */
  async function loadDriveStatus() {
    setStatusRefreshing((prev) => ({ ...prev, drive: true }));
    try {
      const res = await fetch('/api/connectors/google-drive/status', { cache: 'no-store' });
      if (!res.ok) throw new Error(`http-${res.status}`);
      const status = (await res.json()) as GoogleDriveData;
      setDriveData((prev) => ({ ...(prev || {}), ...status }));
      setStatusErrors((prev) => ({ ...prev, drive: null }));
      try {
        const filesRes = await fetch('/api/connectors/google-drive?listFiles=1', {
          cache: 'no-store',
        });
        if (filesRes.ok) {
          const files = (await filesRes.json()) as GoogleDriveData;
          setDriveData((prev) => ({ ...(prev || {}), ...files }));
        }
      } catch {
        // Listing is auxiliary; keep the status that already loaded.
      }
    } catch {
      setStatusErrors((prev) => ({ ...prev, drive: STATUS_FETCH_ERROR_MESSAGE[lang] }));
    } finally {
      setStatusRefreshing((prev) => ({ ...prev, drive: false }));
    }
  }

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    fetch(`/api/github?repo=${encodeURIComponent(DEFAULT_REPO)}`)
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) setGhData(d);
      })
      .catch(() => null);

    fetch('/api/vercel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'status' }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) setVercelData(d);
      })
      .catch(() => {
        if (!cancelled) setVercelData({ configured: false, error: 'network-error' });
      });

    if (ownerToken) {
      fetchSupabaseStatus(ownerToken).then((d) => {
        if (d && !cancelled) setSbData(d);
      });
    }

    // Deferred one tick: the loaders set refreshing state, which must not
    // run synchronously inside an effect body (react-hooks/set-state-in-effect).
    const timer = setTimeout(() => {
      void loadDriveStatus();
      void loadOAuthStatus('notion', '/api/connectors/notion/status', setNotionData);
      void loadOAuthStatus('github', '/api/connectors/github/status', setGhOauthData);
      void loadOAuthStatus('linear', '/api/connectors/linear/status', setLinearData);
      void loadOAuthStatus('dropbox', '/api/connectors/dropbox/status', setDropboxData);
    }, 0);

    return () => {
      clearTimeout(timer);
      cancelled = true;
    };
    // Loaders are stable in effect of the setters; re-probing follows the
    // same triggers as before (open / auth identity), not language switches.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ownerToken, authUserId]);

  const refreshVercelStatus = async () => {
    setVercelBusy(true);
    try {
      const r = await fetch('/api/vercel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'status' }),
      });
      const d = (await r.json()) as VercelStatusResponse;
      setVercelData(d);
    } catch {
      setVercelData({ configured: false, error: 'network-error' });
    } finally {
      setVercelBusy(false);
    }
  };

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
        signedIn: Boolean(authUserId),
        account: authUserId ?? undefined,
      });
      const res = { status: result.status };
      const data = result.data as { error?: string } | null;
      if (result.ok) {
        setSyncSuccess(true);
        const refreshed = await fetchSupabaseStatus(ownerToken);
        if (refreshed) setSbData(refreshed);
        setTimeout(() => setSyncSuccess(false), 3000);
      } else if (result.claimedButNotSaved) {
        // Ownership moved but the content write failed: say so instead of
        // letting the success path hide an unsaved session.
        setSyncError(
          lang === 'ar'
            ? 'نُقلت الجلسة إلى حسابك، لكن لم تُحفظ محتوياتها بعد — أعد المحاولة بأمان.'
            : 'The session now belongs to your account, but its content was not saved yet — retry safely.'
        );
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

  // Whole-project backup: the server reads the project from the owner's own
  // session, so even a large project does not travel through this request.
  const handleSyncProjectToDrive = async () => {
    if (!activeSession || syncingProject) return;
    setSyncingProject(true);
    setDriveSuccess(null);
    setDriveError(null);
    try {
      const res = await fetch('/api/connectors/google-drive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-expected-user': authUserId ?? '' },
        body: JSON.stringify({ action: 'sync-project', sessionId: activeSession.id }),
      });
      const data = (await res.json().catch(() => null)) as
        | (GoogleDriveData & {
            syncedCount?: number;
            skippedCount?: number;
            failed?: { path: string; status: number }[];
            projectTitle?: string;
          })
        | null;

      if (res.ok && data?.ok) {
        const skipped = data.skippedCount ? `، تُخطّي ${data.skippedCount}` : '';
        setDriveSuccess(
          lang === 'ar'
            ? `✓ حُفظ المشروع كاملًا: ${data.syncedCount ?? 0} ملف${skipped}`
            : `✓ Project backed up: ${data.syncedCount ?? 0} file(s)${skipped}`
        );
        setDriveData((prev) => ({
          ...prev,
          connected: true,
          folderUrl: data.folderUrl || prev?.folderUrl,
        }));
      } else if (data?.failed?.length) {
        // Partial success is reported as partial, never rounded up to success.
        setDriveError(
          lang === 'ar'
            ? `حُفظ ${data.syncedCount ?? 0} وفشل ${data.failed.length} ملف — أعد المحاولة`
            : `Saved ${data.syncedCount ?? 0}, ${data.failed.length} failed — retry`
        );
      } else {
        setDriveError(
          lang === 'ar'
            ? 'تعذّر نسخ المشروع — تحقق من ربط Drive'
            : 'Project backup failed — check the Drive connection'
        );
      }
    } catch {
      setDriveError(lang === 'ar' ? 'تعذّر نسخ المشروع' : 'Project backup failed');
    } finally {
      setSyncingProject(false);
    }
  };

  const handleSyncToDrive = async () => {
    if (!activeSession || syncingDrive) return;
    setSyncingDrive(true);
    setDriveSuccess(null);
    setDriveError(null);
    try {
      const res = await fetch('/api/connectors/google-drive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-expected-user': authUserId ?? '' },
        body: JSON.stringify({
          action: 'sync',
          files: activeSession.files.map((f) => ({ path: f.path, content: f.content })),
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | (GoogleDriveData & { syncedCount?: number })
        | null;
      if (res.ok && data?.ok) {
        setDriveSuccess(
          lang === 'ar'
            ? `✓ تمت مزامنة ${data.syncedCount ?? 0} ملف إلى Google Drive`
            : `✓ Synced ${data.syncedCount ?? 0} file(s) to Google Drive`
        );
        setDriveData((prev) => ({
          ...prev,
          connected: true,
          folderUrl: data.folderUrl || prev?.folderUrl,
          files: data.files || prev?.files,
        }));
      } else {
        setDriveError(data?.error || `HTTP ${res.status}`);
      }
    } catch {
      setDriveError(
        lang === 'ar' ? 'تعذّر الاتصال بخادم التطبيق' : 'Could not reach the app server'
      );
    } finally {
      setSyncingDrive(false);
    }
  };

  // Semantic index: an explicit user action (never a silent crawl). The
  // server lists the pinned workspace folder and indexes its metadata; the
  // honest `indexAvailable:false` (drive_file_index migration not applied
  // on the server) is surfaced as an error, never dressed up as success.
  const handleIndexDrive = async () => {
    if (indexingDrive) return;
    setIndexingDrive(true);
    setDriveSuccess(null);
    setDriveError(null);
    try {
      const res = await fetch('/api/connectors/google-drive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-expected-user': authUserId ?? '' },
        body: JSON.stringify({ action: 'index-drive' }),
      });
      const data = (await res.json().catch(() => null)) as
        | {
            ok?: boolean;
            listedCount?: number;
            indexedCount?: number;
            skippedCount?: number;
            indexAvailable?: boolean;
            error?: string;
            reconnectUrl?: string;
          }
        | null;
      if (res.ok && data?.ok && data.indexAvailable) {
        const skipped = data.skippedCount ? `، تُخطّي ${data.skippedCount}` : '';
        const skippedEn = data.skippedCount ? `, ${data.skippedCount} skipped` : '';
        setDriveSuccess(
          lang === 'ar'
            ? `✓ فُهرس ${data.indexedCount ?? 0} ملفًا من أصل ${data.listedCount ?? 0} للبحث الدلالي${skipped}`
            : `✓ Indexed ${data.indexedCount ?? 0} of ${data.listedCount ?? 0} file(s) for semantic search${skippedEn}`
        );
      } else if (res.status === 409 && data?.error === 'drive-metadata-scope-required') {
        setDriveData((prev) => (prev ? { ...prev, requiresReconsent: true } : prev));
        setDriveError(
          lang === 'ar'
            ? 'الفهرسة تحتاج نطاق drive.metadata.readonly — أعد ربط Drive مرة واحدة'
            : 'Indexing needs the drive.metadata.readonly scope — reconnect Drive once'
        );
      } else if (res.ok && data?.ok) {
        setDriveError(
          lang === 'ar'
            ? 'فهرس Drive غير متاح على الخادم بعد — طبّق ترحيل drive_file_index في Supabase ثم أعد المحاولة'
            : 'Drive index is not available on the server yet — apply the drive_file_index migration in Supabase, then retry'
        );
      } else {
        setDriveError(
          lang === 'ar'
            ? 'تعذّرت الفهرسة — تحقق من اتصال Drive'
            : 'Indexing failed — check the Drive connection'
        );
      }
    } catch {
      setDriveError(
        lang === 'ar' ? 'تعذّر الاتصال بخادم التطبيق' : 'Could not reach the app server'
      );
    } finally {
      setIndexingDrive(false);
    }
  };

  const handleSearchDriveIndex = async () => {
    const q = driveIndexQuery.trim();
    if (!q || searchingDriveIndex) return;
    setSearchingDriveIndex(true);
    setDriveError(null);
    try {
      const res = await fetch(
        `/api/connectors/google-drive?indexSearch=${encodeURIComponent(q)}`,
        { headers: { 'x-expected-user': authUserId ?? '' } }
      );
      const data = (await res.json().catch(() => null)) as
        | {
            ok?: boolean;
            indexAvailable?: boolean;
            matches?: {
              driveFileId: string;
              name: string;
              webViewLink: string | null;
              similarity: number;
            }[];
          }
        | null;
      if (res.ok && data?.ok) {
        setDriveIndexMatches({
          available: data.indexAvailable === true,
          matches: data.matches ?? [],
        });
      } else {
        setDriveIndexMatches(null);
        setDriveError(
          lang === 'ar'
            ? 'تعذّر البحث في الفهرس — تحقق من اتصال Drive'
            : 'Index search failed — check the Drive connection'
        );
      }
    } catch {
      setDriveIndexMatches(null);
      setDriveError(
        lang === 'ar' ? 'تعذّر الاتصال بخادم التطبيق' : 'Could not reach the app server'
      );
    } finally {
      setSearchingDriveIndex(false);
    }
  };

  const handleDisconnectDrive = async () => {
    setSyncingDrive(true);
    setDriveError(null);
    setDriveSuccess(null);
    try {
      const res = await fetch('/api/connectors/google-drive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-expected-user': authUserId ?? '' },
        body: JSON.stringify({ action: 'disconnect' }),
      });
      if (res.ok) {
        setDriveData((prev) => ({
          ...prev,
          connected: false,
          accountEmail: undefined,
          files: [],
        }));
      } else {
        // Keep the connected state as-is: a failed disconnect did not happen.
        setDriveError(DISCONNECT_ERROR_MESSAGE[lang]);
      }
    } catch {
      setDriveError(DISCONNECT_ERROR_MESSAGE[lang]);
    } finally {
      setSyncingDrive(false);
    }
  };

  const handleDisconnectNotion = async () => {
    setNotionBusy(true);
    setDisconnectErrors((prev) => ({ ...prev, notion: null }));
    try {
      const res = await fetch('/api/connectors/notion/disconnect', { method: 'POST' });
      if (res.ok) {
        setNotionData((prev) => ({ ...prev, connected: false, accountEmail: null }));
      } else {
        setDisconnectErrors((prev) => ({ ...prev, notion: DISCONNECT_ERROR_MESSAGE[lang] }));
      }
    } catch {
      setDisconnectErrors((prev) => ({ ...prev, notion: DISCONNECT_ERROR_MESSAGE[lang] }));
    } finally {
      setNotionBusy(false);
    }
  };

  const handleDisconnectGitHubOAuth = async () => {
    setGhOauthBusy(true);
    setDisconnectErrors((prev) => ({ ...prev, github: null }));
    try {
      const res = await fetch('/api/connectors/github/disconnect', { method: 'POST' });
      if (res.ok) {
        setGhOauthData((prev) => ({ ...prev, connected: false, accountEmail: null }));
      } else {
        setDisconnectErrors((prev) => ({ ...prev, github: DISCONNECT_ERROR_MESSAGE[lang] }));
      }
    } catch {
      setDisconnectErrors((prev) => ({ ...prev, github: DISCONNECT_ERROR_MESSAGE[lang] }));
    } finally {
      setGhOauthBusy(false);
    }
  };

  const handleDisconnectLinear = async () => {
    setLinearBusy(true);
    setDisconnectErrors((prev) => ({ ...prev, linear: null }));
    try {
      const res = await fetch('/api/connectors/linear/disconnect', { method: 'POST' });
      if (res.ok) {
        setLinearData((prev) => ({ ...prev, connected: false, accountEmail: null }));
        setLinearIssues(null);
      } else {
        setDisconnectErrors((prev) => ({ ...prev, linear: DISCONNECT_ERROR_MESSAGE[lang] }));
      }
    } catch {
      setDisconnectErrors((prev) => ({ ...prev, linear: DISCONNECT_ERROR_MESSAGE[lang] }));
    } finally {
      setLinearBusy(false);
    }
  };

  const loadLinearIssues = async () => {
    setLinearIssuesStatus(lang === 'ar' ? 'جارٍ التحميل…' : 'Loading…');
    try {
      const res = await fetch('/api/connectors/linear/issues', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data.ok && Array.isArray(data.issues)) {
        setLinearIssues(data.issues.slice(0, 6));
        setLinearIssuesStatus(null);
      } else {
        setLinearIssuesStatus(
          lang === 'ar' ? `تعذّر الجلب: ${data?.error || res.status}` : `Failed: ${data?.error || res.status}`
        );
      }
    } catch {
      setLinearIssuesStatus(lang === 'ar' ? 'تعذّر الجلب (شبكة)' : 'Failed (network)');
    }
  };

  const handleDisconnectDropbox = async () => {
    setDropboxBusy(true);
    setDisconnectErrors((prev) => ({ ...prev, dropbox: null }));
    try {
      const res = await fetch('/api/connectors/dropbox/disconnect', { method: 'POST' });
      if (res.ok) {
        setDropboxData((prev) => ({ ...prev, connected: false, accountEmail: null }));
        setDropboxAccountStatus(null);
      } else {
        setDisconnectErrors((prev) => ({ ...prev, dropbox: DISCONNECT_ERROR_MESSAGE[lang] }));
      }
    } catch {
      setDisconnectErrors((prev) => ({ ...prev, dropbox: DISCONNECT_ERROR_MESSAGE[lang] }));
    } finally {
      setDropboxBusy(false);
    }
  };

  const refreshDropboxAccount = async () => {
    setDropboxAccountStatus(lang === 'ar' ? 'جارٍ التحديث…' : 'Refreshing…');
    try {
      const res = await fetch('/api/connectors/dropbox/account', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data.ok && data.connected && data.account) {
        setDropboxData((prev) => ({
          ...prev,
          accountEmail: data.account.email || prev?.accountEmail || null,
        }));
        setDropboxAccountStatus(
          lang === 'ar' ? `✓ الحساب: ${data.account.login}` : `✓ Account: ${data.account.login}`
        );
      } else {
        setDropboxAccountStatus(
          lang === 'ar' ? `تعذّر التحديث: ${data?.error || res.status}` : `Failed: ${data?.error || res.status}`
        );
      }
    } catch {
      setDropboxAccountStatus(lang === 'ar' ? 'تعذّر التحديث (شبكة)' : 'Failed (network)');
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

  // Truthful Drive state: a connected grant that lacks the metadata scope needs
  // one reconnect. Absent field (older status mocks) reads as false.
  const driveNeedsReconsent = Boolean(driveData?.connected && driveData?.requiresReconsent);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={
          lang === 'ar' ? 'مركز التكامل السحابي' : 'Cloud Integration Center'
        }
        tabIndex={-1}
        className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-lg border border-zinc-200 bg-white text-zinc-900 shadow-2xl overflow-hidden focus:outline-none dark:border-brand-silver-800 dark:bg-[#111114] dark:text-zinc-100"
      >
        <div className="px-6 py-4 border-b border-zinc-200 dark:border-brand-silver-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded bg-brand-red-500/10 text-brand-red-500 flex items-center justify-center">
              <Blocks className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold">
                {lang === 'ar' ? 'مركز التكامل السحابي الموحّد' : 'Unified Cloud Integration Center'}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {lang === 'ar'
                  ? 'تكاملات حية بعقود حالة صادقة: GitHub وLinear وDropbox وSupabase وVercel وNotion وGoogle Workspace؛ الاتصال الفعلي يتطلب إعداد الخادم وموافقة حسابك'
                  : 'Live integrations with honest status contracts: GitHub, Linear, Dropbox, Supabase, Vercel, Notion, and Google Workspace; an active connection requires server setup and your account consent'}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
            className="p-2 rounded-md hover:bg-zinc-100 dark:hover:bg-white/[.06] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {/* 1. Live Vercel + Speed Insights + Domain Banner */}
          {(() => {
            const vercelStatus = resolveVercelStatus(vercelData, lang);
            return (
          <div className="rounded border border-brand-red-500/35 bg-brand-red-500/[.06] p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div
                className={`flex flex-wrap items-center gap-2 text-xs font-bold ${
                  vercelStatus.isLive ? 'text-emerald-500' : 'text-amber-500'
                }`}
              >
                <GitBranch className="w-3.5 h-3.5" />
                <span>{vercelStatus.label}</span>
                {vercelStatus.isLive && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-brand-red-500/12 text-brand-red-400 text-[10px]">
                    <Gauge className="w-3 h-3" />
                    Speed Insights Enabled
                  </span>
                )}
              </div>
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
                    <span className="font-mono text-brand-red-400">
                      branch: {ghData?.defaultBranch || 'main'}
                    </span>
                  </>
                )}
              </div>
              {vercelStatus.detail && (
                <div className="text-[11px] text-zinc-600 dark:text-zinc-400 max-w-xl leading-relaxed">
                  {vercelStatus.detail}
                </div>
              )}
              {vercelStatus.warning && (
                <div role="status" className="text-[11px] text-amber-600 dark:text-amber-400 max-w-xl leading-relaxed">
                  ⚠ {vercelStatus.warning}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {vercelStatus.isLive && vercelStatus.url && (
                <a
                  href={vercelStatus.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-brand-red-500 hover:bg-brand-red-400 text-white text-xs font-semibold transition shadow-sm"
                >
                  <Rocket className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'فتح الموقع الحي' : 'Open Live App'}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}

              <button
                type="button"
                onClick={refreshVercelStatus}
                disabled={vercelBusy}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-zinc-300 dark:border-zinc-700 bg-white/70 dark:bg-zinc-900/70 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-60 text-xs font-semibold transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${vercelBusy ? 'animate-spin' : ''}`} />
                <span>{lang === 'ar' ? 'إعادة فحص Vercel' : 'Re-check Vercel'}</span>
              </button>

              <a
                href={VERCEL_DOMAINS_SETTINGS_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold transition"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'إدارة النطاق (Domains)' : 'Custom Domains'}</span>
              </a>
            </div>
          </div>
            );
          })()}

          {/* 2. Supabase PostgreSQL Cloud Persistence Card (honest status) */}
          <div className={`rounded border ${supabaseStatus.border} ${supabaseStatus.bg} p-4 flex flex-wrap items-center justify-between gap-4`}>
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
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-brand-red-500 hover:bg-brand-red-400 disabled:opacity-60 text-white text-xs font-semibold transition"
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
                className="inline-flex items-center gap-1 px-3 py-2 rounded-md bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold transition"
              >
                <span>Table Editor</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          {connectorNotice && (
            <div
              role="status"
              className={`rounded border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
                connectorNotice.kind === 'success'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                  : 'border-brand-red-500/40 bg-brand-red-500/10 text-brand-red-400'
              }`}
            >
              <span>{connectorNotice.message}</span>
              {onClearNotice && (
                <button
                  type="button"
                  onClick={onClearNotice}
                  className="text-xs font-bold hover:opacity-80"
                  aria-label={lang === 'ar' ? 'إغلاق الإشعار' : 'Dismiss notification'}
                  title={lang === 'ar' ? 'إغلاق الإشعار' : 'Dismiss notification'}
                >
                  ✕
                </button>
              )}
            </div>
          )}

          {/* 2b. Google Drive Incremental Consent Card (drive.file + metadata.readonly) */}
          <div
            className={`rounded border p-4 space-y-3 ${
              driveData?.connected
                ? 'border-emerald-500/35 bg-emerald-500/[0.05]'
                : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0f1219]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div
                  className={`flex items-center gap-2 text-xs font-bold ${
                    driveData?.connected ? 'text-emerald-400' : 'text-zinc-700 dark:text-zinc-200'
                  }`}
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>
                    {driveData?.connected
                      ? driveNeedsReconsent
                        ? lang === 'ar'
                          ? 'Google Drive — متصل (نطاق وصفي ناقص؛ أعد الربط مرة واحدة)'
                          : 'Google Drive — Connected (metadata scope missing — reconnect once)'
                        : lang === 'ar'
                        ? 'Google Drive — متصل (drive.file + metadata.readonly)'
                        : 'Google Drive — Connected (drive.file + metadata.readonly)'
                      : lang === 'ar'
                      ? 'Google Drive — تكامل بموافقة تدريجية (drive.file)'
                      : 'Google Drive — Incremental Consent (drive.file)'}
                  </span>
                </div>
                <div className="text-xs text-zinc-600 dark:text-zinc-400 font-mono">
                  {driveData?.connected
                    ? `${driveData.accountEmail || 'Google account'} · ${driveData.files?.length ?? 0} file(s) in workspace folder`
                    : statusErrors.drive
                    ? null
                    : !driveData
                    ? CHECKING_STATUS_MESSAGE[lang]
                    : driveData.configured === false
                    ? lang === 'ar'
                      ? 'غير مهيأ على الخادم: أضف GOOGLE_CLIENT_ID وGOOGLE_CLIENT_SECRET وTOKEN_ENCRYPTION_KEY في Vercel'
                      : 'Not configured on server: set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET & TOKEN_ENCRYPTION_KEY'
                    : lang === 'ar'
                    ? 'يطلب drive.file لملفات أنشأها التطبيق وdrive.metadata.readonly لقراءة أسماء ملفات مجلد العمل فقط — بلا قراءة محتوى أي ملف'
                    : 'Requests drive.file for app-created files plus drive.metadata.readonly to list workspace-folder filenames only (never reads file content)'}
                </div>
                {driveData?.connected && formatUpdatedAt(driveData.updatedAt, lang) && (
                  <div className="text-[10px] text-zinc-500 dark:text-zinc-500">
                    {lang === 'ar' ? 'آخر تحديث' : 'Last updated'}: {formatUpdatedAt(driveData.updatedAt, lang)}
                  </div>
                )}
                <ConnectorAlerts messages={[statusErrors.drive]} />
                {driveError && (
                  <div role="alert" className="text-[11px] text-red-400">
                    ⚠ {driveError}
                  </div>
                )}
                {driveSuccess && (
                  <div className="text-[11px] text-emerald-400">{driveSuccess}</div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {driveData?.connected ? (
                  <>
                    <button
                      type="button"
                      data-testid="drive-sync-project"
                      onClick={handleSyncProjectToDrive}
                      disabled={syncingDrive || syncingProject || !activeSession}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-brand-red-500 hover:bg-brand-red-400 disabled:opacity-60 text-white text-xs font-semibold transition"
                    >
                      <UploadCloud className={`w-3.5 h-3.5 ${syncingProject ? 'animate-pulse' : ''}`} />
                      <span>
                        {lang === 'ar' ? 'نسخ المشروع كاملًا إلى Drive' : 'Back Up Whole Project'}
                      </span>
                    </button>
                    {driveNeedsReconsent && (
                      <a
                        href="/api/connectors/google-drive/connect"
                        data-testid="drive-reconnect"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-brand-red-500 hover:bg-brand-red-400 text-white text-xs font-semibold transition"
                      >
                        <HardDrive className="w-3.5 h-3.5" />
                        <span>
                          {lang === 'ar' ? 'إعادة ربط Drive (لتفعيل الفهرسة)' : 'Reconnect Drive (enable indexing)'}
                        </span>
                      </a>
                    )}
                    <button
                      type="button"
                      data-testid="drive-index"
                      onClick={handleIndexDrive}
                      disabled={indexingDrive || syncingDrive || syncingProject}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-60 text-xs font-semibold transition"
                    >
                      <Database className={`w-3.5 h-3.5 ${indexingDrive ? 'animate-pulse' : ''}`} />
                      <span>
                        {lang === 'ar' ? 'فهرسة Drive للبحث الدلالي' : 'Index Drive'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSyncToDrive}
                      disabled={syncingDrive || syncingProject || !activeSession}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-60 text-xs font-semibold transition"
                    >
                      <UploadCloud className={`w-3.5 h-3.5 ${syncingDrive ? 'animate-pulse' : ''}`} />
                      <span>
                        {lang === 'ar' ? 'مزامنة الجلسة الحالية' : 'Sync Current Session'}
                      </span>
                    </button>
                    {driveData.folderUrl && (
                      <a
                        href={driveData.folderUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-md bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold transition"
                      >
                        <span>Drive Folder</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={handleDisconnectDrive}
                      disabled={syncingDrive}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-md border border-brand-red-500/40 text-brand-red-400 hover:bg-brand-red-500/10 text-xs font-semibold transition"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'فصل' : 'Disconnect'}</span>
                    </button>
                  </>
                ) : !driveData && !statusErrors.drive ? (
                  <button
                    type="button"
                    disabled
                    aria-busy="true"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-brand-red-500 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>{CHECKING_STATUS_MESSAGE[lang]}</span>
                  </button>
                ) : statusErrors.drive ? null : driveData?.configured === false ? (
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-brand-red-500 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    <HardDrive className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'ar'
                        ? 'ربط Google Drive (drive.file)'
                        : 'Connect Google Drive (drive.file)'}
                    </span>
                  </button>
                ) : (
                  <a
                    href="/api/connectors/google-drive/connect"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-brand-red-500 hover:bg-brand-red-400 text-white text-xs font-semibold transition"
                  >
                    <HardDrive className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'ar'
                        ? 'ربط Google Drive (drive.file + وصفية)'
                        : 'Connect Google Drive (drive.file + metadata)'}
                    </span>
                  </a>
                )}
                <ReCheckButton
                  label={lang === 'ar' ? 'إعادة فحص Google Drive' : 'Re-check Google Drive'}
                  refreshing={Boolean(statusRefreshing.drive)}
                  disabled={!driveData && !statusErrors.drive}
                  onClick={() => void loadDriveStatus()}
                />
              </div>
            </div>

            {driveData?.connected && (
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={driveIndexQuery}
                    onChange={(e) => setDriveIndexQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleSearchDriveIndex();
                    }}
                    placeholder={
                      lang === 'ar'
                        ? 'ابحث دلاليًا في ملفات Drive المفهرسة…'
                        : 'Semantic search indexed Drive files…'
                    }
                    data-testid="drive-index-search-input"
                    className="flex-1 min-w-[200px] px-3 py-2 rounded-md bg-white dark:bg-[#141824] border border-zinc-300 dark:border-zinc-700 text-xs text-zinc-800 dark:text-zinc-100"
                  />
                  <button
                    type="button"
                    data-testid="drive-index-search"
                    onClick={handleSearchDriveIndex}
                    disabled={!driveIndexQuery.trim() || searchingDriveIndex}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-60 text-xs font-semibold transition"
                  >
                    <Search className={`w-3.5 h-3.5 ${searchingDriveIndex ? 'animate-pulse' : ''}`} />
                    <span>{lang === 'ar' ? 'بحث دلالي' : 'Semantic search'}</span>
                  </button>
                </div>
                {driveIndexMatches && !driveIndexMatches.available && (
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {lang === 'ar'
                      ? 'الفهرس غير متاح على الخادم بعد — شغّل «فهرسة Drive» أولًا (يتطلب تطبيق ترحيل drive_file_index).'
                      : 'Index is not available on the server yet — run Index Drive first (requires the drive_file_index migration).'}
                  </div>
                )}
                {driveIndexMatches?.available && driveIndexMatches.matches.length === 0 && (
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {lang === 'ar'
                      ? 'لا نتائج مطابقة في الفهرس الحالي.'
                      : 'No matching results in the current index.'}
                  </div>
                )}
                {driveIndexMatches?.available && driveIndexMatches.matches.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {driveIndexMatches.matches.map((m) => (
                      <a
                        key={m.driveFileId}
                        href={
                          m.webViewLink ||
                          `https://drive.google.com/file/d/${encodeURIComponent(m.driveFileId)}/view`
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-[#141824] border border-zinc-200 dark:border-zinc-800 text-[11px] font-mono text-zinc-700 dark:text-zinc-300 hover:border-emerald-500/50 transition"
                      >
                        <span className="truncate max-w-[200px]">{m.name}</span>
                        <span className="text-emerald-500">
                          {Math.round(m.similarity * 100)}%
                        </span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}

            {driveData?.connected && driveData.files && driveData.files.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {driveData.files.slice(0, 6).map((file) => (
                  <a
                    key={file.id}
                    href={file.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(file.id)}/view`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-[#141824] border border-zinc-200 dark:border-zinc-800 text-[11px] font-mono text-zinc-700 dark:text-zinc-300 hover:border-emerald-500/50 transition"
                  >
                    <span className="truncate max-w-[160px]">{file.name}</span>
                    <ExternalLink className="w-2.5 h-2.5 shrink-0 text-emerald-400" />
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* 2c. Google Workspace least-privilege upgrade: Gmail drafts + read-only services. */}
          <GoogleWorkspaceCard lang={lang} onStatusChange={setGoogleWorkspaceData} />

          {/* 2d. Notion Connector Card (unified contract: status/connect/disconnect) */}
          <div
            className={`rounded border p-4 space-y-3 ${
              notionData?.connected
                ? 'border-emerald-500/35 bg-emerald-500/[0.05]'
                : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0f1219]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div
                  className={`flex items-center gap-2 text-xs font-bold ${
                    notionData?.connected ? 'text-emerald-400' : 'text-zinc-700 dark:text-zinc-200'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>
                    {notionData?.connected
                      ? lang === 'ar'
                        ? 'Notion — متصل'
                        : 'Notion — Connected'
                      : lang === 'ar'
                      ? 'Notion — غير متصل'
                      : 'Notion — Not connected'}
                  </span>
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {notionData?.connected
                    ? notionData.accountEmail || 'Notion account'
                    : statusErrors.notion
                    ? null
                    : !notionData
                    ? CHECKING_STATUS_MESSAGE[lang]
                    : notionData.configured === false
                    ? lang === 'ar'
                      ? 'غير مهيأ: أضف NOTION_CLIENT_ID وNOTION_CLIENT_SECRET إلى متغيرات Production'
                      : 'Not configured: add NOTION_CLIENT_ID and NOTION_CLIENT_SECRET to the Production environment'
                    : lang === 'ar'
                    ? 'اربط حساب Notion (OAuth + تخزين رموز مشفّر AES-256-GCM)'
                    : 'Connect your Notion account (OAuth + AES-256-GCM token storage)'}
                </div>
                {notionData?.connected && formatUpdatedAt(notionData.updatedAt, lang) && (
                  <div className="text-[10px] text-zinc-500 dark:text-zinc-500">
                    {lang === 'ar' ? 'آخر تحديث' : 'Last updated'}: {formatUpdatedAt(notionData.updatedAt, lang)}
                  </div>
                )}
                <ConnectorAlerts messages={[statusErrors.notion, disconnectErrors.notion]} />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {notionData?.connected ? (
                  <button
                    type="button"
                    onClick={handleDisconnectNotion}
                    disabled={notionBusy}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-md border border-brand-red-500/40 text-brand-red-400 hover:bg-brand-red-500/10 text-xs font-semibold transition"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'فصل' : 'Disconnect'}</span>
                  </button>
                ) : !notionData && !statusErrors.notion ? (
                  <button
                    type="button"
                    disabled
                    aria-busy="true"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-brand-red-500 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>{CHECKING_STATUS_MESSAGE[lang]}</span>
                  </button>
                ) : statusErrors.notion ? null : notionData?.configured === false ? (
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-brand-red-500 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'ربط Notion' : 'Connect Notion'}</span>
                  </button>
                ) : (
                  <a
                    href="/api/connectors/notion/connect"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-brand-red-500 hover:bg-brand-red-400 text-white text-xs font-semibold transition"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'ربط Notion' : 'Connect Notion'}</span>
                  </a>
                )}
                <ReCheckButton
                  label={lang === 'ar' ? 'إعادة فحص Notion' : 'Re-check Notion'}
                  refreshing={Boolean(statusRefreshing.notion)}
                  disabled={!notionData && !statusErrors.notion}
                  onClick={() => void loadOAuthStatus('notion', '/api/connectors/notion/status', setNotionData)}
                />
              </div>
            </div>
          </div>

          {/* 2d. GitHub Account Card (unified contract: status/connect/callback/disconnect) */}
          <div
            className={`rounded border p-4 space-y-3 ${
              ghOauthData?.connected
                ? 'border-emerald-500/35 bg-emerald-500/[0.05]'
                : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0f1219]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div
                  className={`flex items-center gap-2 text-xs font-bold ${
                    ghOauthData?.connected ? 'text-emerald-400' : 'text-zinc-700 dark:text-zinc-200'
                  }`}
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  <span>
                    {ghOauthData?.connected
                      ? lang === 'ar'
                        ? 'حساب GitHub — متصل'
                        : 'GitHub account — Connected'
                      : lang === 'ar'
                      ? 'حساب GitHub — غير متصل'
                      : 'GitHub account — Not connected'}
                  </span>
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {ghOauthData?.connected
                    ? ghOauthData.accountEmail || 'GitHub account'
                    : statusErrors.github
                    ? null
                    : !ghOauthData
                    ? CHECKING_STATUS_MESSAGE[lang]
                    : ghOauthData.configured === false
                    ? lang === 'ar'
                      ? 'غير مهيأ: أضف GITHUB_CLIENT_ID وGITHUB_CLIENT_SECRET إلى متغيرات Production'
                      : 'Not configured: add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET to the Production environment'
                    : lang === 'ar'
                    ? 'اربط حسابك (هوية فقط: read:user + user:email) مع تخزين مشفّر وإبطال عند الفصل'
                    : 'Connect your account (identity only: read:user + user:email) with encrypted storage and revoke-on-disconnect'}
                </div>
                {ghOauthData?.connected && formatUpdatedAt(ghOauthData.updatedAt, lang) && (
                  <div className="text-[10px] text-zinc-500 dark:text-zinc-500">
                    {lang === 'ar' ? 'آخر تحديث' : 'Last updated'}: {formatUpdatedAt(ghOauthData.updatedAt, lang)}
                  </div>
                )}
                <ConnectorAlerts messages={[statusErrors.github, disconnectErrors.github]} />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {ghOauthData?.connected ? (
                  <button
                    type="button"
                    onClick={handleDisconnectGitHubOAuth}
                    disabled={ghOauthBusy}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-md border border-brand-red-500/40 text-brand-red-400 hover:bg-brand-red-500/10 text-xs font-semibold transition"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'فصل' : 'Disconnect'}</span>
                  </button>
                ) : !ghOauthData && !statusErrors.github ? (
                  <button
                    type="button"
                    disabled
                    aria-busy="true"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-zinc-900 dark:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>{CHECKING_STATUS_MESSAGE[lang]}</span>
                  </button>
                ) : statusErrors.github ? null : ghOauthData?.configured === false ? (
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-zinc-900 dark:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    <GitBranch className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'ربط حساب GitHub' : 'Connect GitHub account'}</span>
                  </button>
                ) : (
                  <a
                    href="/api/connectors/github/connect"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold transition"
                  >
                    <GitBranch className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'ربط حساب GitHub' : 'Connect GitHub account'}</span>
                  </a>
                )}
                <ReCheckButton
                  label={lang === 'ar' ? 'إعادة فحص GitHub' : 'Re-check GitHub'}
                  refreshing={Boolean(statusRefreshing.github)}
                  disabled={!ghOauthData && !statusErrors.github}
                  onClick={() => void loadOAuthStatus('github', '/api/connectors/github/status', setGhOauthData)}
                />
              </div>
            </div>
          </div>

          {/* 2e. Linear Card (unified contract + PKCE + rotating refresh pair) */}
          <div
            className={`rounded border p-4 space-y-3 ${
              linearData?.connected
                ? 'border-emerald-500/35 bg-emerald-500/[0.05]'
                : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0f1219]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div
                  className={`flex items-center gap-2 text-xs font-bold ${
                    linearData?.connected ? 'text-emerald-400' : 'text-zinc-700 dark:text-zinc-200'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>
                    {linearData?.connected
                      ? lang === 'ar'
                        ? 'Linear — متصل'
                        : 'Linear — Connected'
                      : lang === 'ar'
                      ? 'Linear — غير متصل'
                      : 'Linear — Not connected'}
                  </span>
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {linearData?.connected
                    ? linearData.accountEmail || 'Linear account'
                    : statusErrors.linear
                    ? null
                    : !linearData
                    ? CHECKING_STATUS_MESSAGE[lang]
                    : linearData.configured === false
                    ? lang === 'ar'
                      ? 'غير مهيأ: أضف LINEAR_CLIENT_ID وLINEAR_CLIENT_SECRET إلى متغيرات Production'
                      : 'Not configured: add LINEAR_CLIENT_ID and LINEAR_CLIENT_SECRET to the Production environment'
                    : lang === 'ar'
                    ? 'اربط مساحة عملك (قراءة فقط: read) مع PKCE وتدوير رمز وصول 24 ساعة'
                    : 'Connect your workspace (read-only scope) with PKCE and 24-hour token rotation'}
                </div>
                {linearData?.connected && formatUpdatedAt(linearData.updatedAt, lang) && (
                  <div className="text-[10px] text-zinc-500 dark:text-zinc-500">
                    {lang === 'ar' ? 'آخر تحديث' : 'Last updated'}: {formatUpdatedAt(linearData.updatedAt, lang)}
                  </div>
                )}
                <ConnectorAlerts messages={[statusErrors.linear, disconnectErrors.linear]} />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {linearData?.connected ? (
                  <button
                    type="button"
                    onClick={handleDisconnectLinear}
                    disabled={linearBusy}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-md border border-brand-red-500/40 text-brand-red-400 hover:bg-brand-red-500/10 text-xs font-semibold transition"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'فصل' : 'Disconnect'}</span>
                  </button>
                ) : !linearData && !statusErrors.linear ? (
                  <button
                    type="button"
                    disabled
                    aria-busy="true"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-zinc-900 dark:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>{CHECKING_STATUS_MESSAGE[lang]}</span>
                  </button>
                ) : statusErrors.linear ? null : linearData?.configured === false ? (
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-zinc-900 dark:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'ربط Linear' : 'Connect Linear'}</span>
                  </button>
                ) : (
                  <a
                    href="/api/connectors/linear/connect"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold transition"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'ربط Linear' : 'Connect Linear'}</span>
                  </a>
                )}
                <ReCheckButton
                  label={lang === 'ar' ? 'إعادة فحص Linear' : 'Re-check Linear'}
                  refreshing={Boolean(statusRefreshing.linear)}
                  disabled={!linearData && !statusErrors.linear}
                  onClick={() => void loadOAuthStatus('linear', '/api/connectors/linear/status', setLinearData)}
                />
              </div>

              {linearData?.connected ? (
                <div className="rounded-md border border-zinc-200 dark:border-zinc-800 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px] font-bold text-zinc-700 dark:text-zinc-200">
                      {lang === 'ar' ? 'مهامك المُسندة (قراءة فقط)' : 'Your assigned issues (read-only)'}
                    </div>
                    <button
                      type="button"
                      onClick={loadLinearIssues}
                      className="text-[11px] px-2.5 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition"
                    >
                      {lang === 'ar' ? 'عرض' : 'View'}
                    </button>
                  </div>
                  {linearIssuesStatus ? (
                    <div className="text-[11px] text-amber-400">{linearIssuesStatus}</div>
                  ) : linearIssues && linearIssues.length === 0 ? (
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {lang === 'ar' ? 'لا توجد مهام مُسندة حالياً.' : 'No assigned issues right now.'}
                    </div>
                  ) : linearIssues ? (
                    <ul className="space-y-1.5">
                      {linearIssues.map((issue) => (
                        <li key={issue.identifier} className="flex items-start gap-2 text-[11px]">
                          <span className="shrink-0 px-1.5 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800 font-mono text-[10px] text-zinc-700 dark:text-zinc-300">
                            {issue.identifier}
                          </span>
                          <a
                            href={issue.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-blue-400 hover:underline truncate"
                          >
                            {issue.title}
                          </a>
                          {issue.state ? (
                            <span className="shrink-0 text-zinc-500 dark:text-zinc-400">{issue.state}</span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <div className="text-[10px] text-zinc-500 dark:text-zinc-500">
                    {lang === 'ar'
                      ? 'يتم جلبها عبر الواجهة الآمنة مع تجديد الرموز تلقائياً. بيانات المهام فقط — لا رموز وصول.'
                      : 'Fetched through the secured route with automatic token renewal. Issue metadata only — no access tokens.'}
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          {/* 2f. Dropbox Card (unified contract + PKCE + offline refresh pair) */}
          <div
            className={`rounded border p-4 space-y-3 ${
              dropboxData?.connected
                ? 'border-emerald-500/35 bg-emerald-500/[0.05]'
                : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0f1219]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div
                  className={`flex items-center gap-2 text-xs font-bold ${
                    dropboxData?.connected ? 'text-emerald-400' : 'text-zinc-700 dark:text-zinc-200'
                  }`}
                >
                  <Box className="w-3.5 h-3.5" />
                  <span>
                    {dropboxData?.connected
                      ? lang === 'ar'
                        ? 'Dropbox — متصل'
                        : 'Dropbox — Connected'
                      : lang === 'ar'
                      ? 'Dropbox — غير متصل'
                      : 'Dropbox — Not connected'}
                  </span>
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {dropboxData?.connected
                    ? dropboxData.accountEmail || 'Dropbox account'
                    : statusErrors.dropbox
                    ? null
                    : !dropboxData
                    ? CHECKING_STATUS_MESSAGE[lang]
                    : dropboxData.configured === false
                    ? lang === 'ar'
                      ? 'غير مهيأ: أضف DROPBOX_CLIENT_ID وDROPBOX_CLIENT_SECRET إلى متغيرات Production'
                      : 'Not configured: add DROPBOX_CLIENT_ID and DROPBOX_CLIENT_SECRET to the Production environment'
                    : lang === 'ar'
                    ? 'اربط حسابك (قراءة الهوية فقط: account_info.read) مع PKCE وتجديد مشفَّر وإبطال فعلي عند الفصل'
                    : 'Connect your account (identity read only: account_info.read) with PKCE, sealed refresh, and revoke-on-disconnect'}
                </div>
                {dropboxData?.connected && formatUpdatedAt(dropboxData.updatedAt, lang) && (
                  <div className="text-[10px] text-zinc-500 dark:text-zinc-500">
                    {lang === 'ar' ? 'آخر تحديث' : 'Last updated'}: {formatUpdatedAt(dropboxData.updatedAt, lang)}
                  </div>
                )}
                <ConnectorAlerts messages={[statusErrors.dropbox, disconnectErrors.dropbox]} />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {dropboxData?.connected ? (
                  <>
                    <button
                      type="button"
                      onClick={handleDisconnectDropbox}
                      disabled={dropboxBusy}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-md border border-brand-red-500/40 text-brand-red-400 hover:bg-brand-red-500/10 text-xs font-semibold transition"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'فصل' : 'Disconnect'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={refreshDropboxAccount}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-semibold transition"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'تحديث الهوية' : 'Refresh identity'}</span>
                    </button>
                  </>
                ) : !dropboxData && !statusErrors.dropbox ? (
                  <button
                    type="button"
                    disabled
                    aria-busy="true"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-zinc-900 dark:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>{CHECKING_STATUS_MESSAGE[lang]}</span>
                  </button>
                ) : statusErrors.dropbox ? null : dropboxData?.configured === false ? (
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-zinc-900 dark:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    <Box className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'ربط Dropbox' : 'Connect Dropbox'}</span>
                  </button>
                ) : (
                  <a
                    href="/api/connectors/dropbox/connect"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold transition"
                  >
                    <Box className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'ربط Dropbox' : 'Connect Dropbox'}</span>
                  </a>
                )}
                <ReCheckButton
                  label={lang === 'ar' ? 'إعادة فحص Dropbox' : 'Re-check Dropbox'}
                  refreshing={Boolean(statusRefreshing.dropbox)}
                  disabled={!dropboxData && !statusErrors.dropbox}
                  onClick={() => void loadOAuthStatus('dropbox', '/api/connectors/dropbox/status', setDropboxData)}
                />
              </div>
              {dropboxAccountStatus ? (
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">{dropboxAccountStatus}</div>
              ) : null}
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
                  : app.slug === 'google_drive'
                  ? Boolean(driveData?.connected)
                  : app.slug === 'notion'
                  ? Boolean(notionData?.connected)
                  : app.slug === 'github'
                  ? app.connected
                  : app.slug === 'linear'
                  ? Boolean(linearData?.connected)
                  : app.slug === 'dropbox'
                  ? Boolean(dropboxData?.connected)
                  : app.slug === 'gmail'
                  ? Boolean(googleWorkspaceData?.services?.gmail)
                  : app.slug === 'google_calendar'
                  ? Boolean(googleWorkspaceData?.services?.calendar)
                  : app.slug === 'google_docs'
                  ? Boolean(googleWorkspaceData?.services?.docs)
                  : app.slug === 'google_sheets'
                  ? Boolean(googleWorkspaceData?.services?.sheets)
                  : app.slug === 'google_slides'
                  ? Boolean(googleWorkspaceData?.services?.slides)
                  : false;
              return (
              <div
                key={app.slug}
                onClick={() =>
                  setSelectedSlug(selectedSlug === app.slug ? null : app.slug)
                }
                className={`rounded border p-4 cursor-pointer transition flex flex-col justify-between ${
                  selectedSlug === app.slug
                    ? 'border-brand-red-500 ring-1 ring-brand-red-500/40 bg-brand-red-500/[0.04] dark:bg-[#181d2b]'
                    : app.enabled && liveConnected
                    ? 'border-emerald-500/40 bg-emerald-500/[0.03] dark:bg-[#161b26]'
                    : app.enabled
                    ? 'border-blue-500/25 bg-blue-500/[0.02] dark:bg-[#121722]'
                    : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0f1219] opacity-70'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="w-8 h-8 rounded-md flex items-center justify-center text-xs font-extrabold text-zinc-950 shrink-0"
                        style={{ backgroundColor: app.badgeColor }}
                      >
                        {app.shortCode}
                      </span>
                      <div>
                        <div className="text-xs font-bold flex items-center gap-1.5">
                          <span>{lang === 'ar' ? app.nameAr : app.name}</span>
                          {app.enabled && !liveConnected && (
                            <span className="text-[9px] px-1.5 py-px rounded-full bg-blue-500/15 text-blue-500 font-semibold uppercase">
                              {lang === 'ar' ? 'جاهز للربط' : 'Ready'}
                            </span>
                          )}
                        </div>
                        <div
                          className={`text-[10px] flex items-center gap-1 ${
                            app.enabled && liveConnected
                              ? 'text-emerald-500'
                              : app.enabled
                              ? 'text-blue-500'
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
                                ? 'متاح · ينتظر الإعداد أو الموافقة'
                                : 'Available · awaiting setup or consent'}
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
                    className="inline-flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-md bg-zinc-100 dark:bg-[#0e1118] hover:bg-brand-red-500/15 border border-zinc-200 dark:border-zinc-800 text-[11px] font-medium text-brand-red-600 dark:text-brand-red-400 transition"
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
            <div className="rounded border border-brand-red-500/30 bg-brand-red-500/5 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-brand-red-400">
                <Wrench className="w-3.5 h-3.5" />
                <span>
                  {lang === 'ar'
                    ? `عقد القدرات لـ \`${inspected.slug}\` — التوفر الفعلي تحكمه حالة الربط أعلاه:`
                    : `Capability contract for \`${inspected.slug}\` — actual availability follows the live connection state above:`}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" dir="ltr">
                {inspected.tools.map((tool) => (
                  <div
                    key={tool.name}
                    className="px-3 py-2 rounded-md bg-white dark:bg-[#0e1118] border border-zinc-200 dark:border-zinc-800 text-xs"
                  >
                    <code className="text-brand-red-500 font-semibold">{tool.name}</code>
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