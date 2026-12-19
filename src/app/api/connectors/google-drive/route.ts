import { checkTransfer } from '@/lib/quranCharter';
import { syncProjectFiles } from '@/lib/driveProjectSync';
import { buildHeaders } from '@/app/api/supabase/route';
import { sanitizeWorkspacePath } from '@/lib/workspace';
import { NextRequest, NextResponse } from 'next/server';
import { checkCookieSameOrigin } from '@/lib/csrfGuard';
import { recordConnectorRateLimit } from '@/lib/connectorMetrics';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import { operationalAudit } from '@/lib/operationalAudit';
import {
  readJsonRequestBody,
  DEFAULT_MAX_BODY_BYTES,
  GOOGLE_DRIVE_SYNC_MAX_BODY_BYTES,
} from '@/lib/bodyGuard';
import {
  GOOGLE_DRIVE_SCOPE,
  deleteDriveConnectorRecord,
  ensureWorkspaceFolder,
  getDriveConnectorRecord,
  getGoogleDriveConfig,
  listDriveWorkspaceFiles,
  resolveValidDriveAccessToken,
  syncWorkspaceFilesToDrive,
  updateDriveFolderCache,
} from '@/lib/googleDriveConnector';

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const limit = await enforceRateLimit(`gdrive-read:${auth.user.id}`, 60, 60_000);
  if (!limit.ok) {
    recordConnectorRateLimit('google-drive');
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const finish = <T extends Response>(res: T): T =>
    auth.applyCookies ? auth.applyCookies(res) : res;

  const cfg = getGoogleDriveConfig();
  if (!cfg.configured) {
    return finish(
      NextResponse.json(
        {
          ok: true,
          configured: false,
          connected: false,
          scope: GOOGLE_DRIVE_SCOPE,
          files: [],
        },
        { headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  }

  try {
    const record = await getDriveConnectorRecord(auth.user.id);
    if (!record) {
      return finish(
        NextResponse.json(
          {
            ok: true,
            configured: true,
            connected: false,
            scope: GOOGLE_DRIVE_SCOPE,
            files: [],
          },
          { headers: { 'Cache-Control': 'private, no-store' } }
        )
      );
    }

    const listFiles = req.nextUrl.searchParams.get('listFiles') === '1';
    let files = [] as Awaited<ReturnType<typeof listDriveWorkspaceFiles>>;
    let folderUrl = record.drive_folder_id
      ? `https://drive.google.com/drive/folders/${encodeURIComponent(record.drive_folder_id)}`
      : undefined;

    if (listFiles) {
      const resolved = await resolveValidDriveAccessToken(auth.user.id);
      if (resolved) {
        const folder = await ensureWorkspaceFolder(
          resolved.accessToken,
          resolved.record.drive_folder_id, auth.user.id
        );
        if (folder.id !== resolved.record.drive_folder_id) {
          await updateDriveFolderCache(auth.user.id, folder.id);
        }
        folderUrl = folder.webViewLink;
        files = await listDriveWorkspaceFiles(resolved.accessToken, folder.id);
      }
    }

    return finish(
      NextResponse.json(
        {
          ok: true,
          configured: true,
          connected: true,
          accountEmail: record.account_email || undefined,
          scope: record.scope || GOOGLE_DRIVE_SCOPE,
          updatedAt: record.updated_at,
          folderId: record.drive_folder_id || undefined,
          folderUrl,
          files,
        },
        { headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  } catch {
    return finish(
      NextResponse.json(
        {
          ok: false,
          configured: true,
          connected: false,
          error: 'google-drive-status-failed',
          files: [],
        },
        { status: 502 }
      )
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const finish = <T extends Response>(res: T): T =>
    auth.applyCookies ? auth.applyCookies(res) : res;

  const csrf = checkCookieSameOrigin(req);
  if (!csrf.ok) {
    return finish(
      NextResponse.json({ ok: false, error: `csrf-${csrf.reason}` }, { status: 403 })
    );
  }

  const limit = await enforceRateLimit(`gdrive-write:${auth.user.id}`, 20, 60_000);
  if (!limit.ok) {
    recordConnectorRateLimit('google-drive');
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  // The shared endpoint limit accommodates the browser-side multi-file sync.
  // Non-sync actions retain the standard 1 MiB contract below, after the action
  // has been safely identified from the bounded JSON body.
  const parsedBody = await readJsonRequestBody(req, GOOGLE_DRIVE_SYNC_MAX_BODY_BYTES);
  if (!parsedBody.ok) return finish(parsedBody.response);
  const parsed: unknown = parsedBody.value;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return finish(NextResponse.json({ ok: false, error: 'invalid-json' }, { status: 400 }));
  }
  const body = parsed as { action?: unknown; files?: unknown; sessionId?: unknown };
  if (body.action !== 'sync' && parsedBody.bytesRead > DEFAULT_MAX_BODY_BYTES) {
    return finish(
      NextResponse.json(
        { ok: false, error: 'payload-too-large', maxBytes: DEFAULT_MAX_BODY_BYTES },
        { status: 413, headers: { 'Retry-After': '5', 'Cache-Control': 'private, no-store' } }
      )
    );
  }

  const cfg = getGoogleDriveConfig();
  if (!cfg.configured) {
    return finish(
      NextResponse.json(
        { ok: false, configured: false, error: 'google-drive-not-configured' },
        { status: 503 }
      )
    );
  }

  if (body.action === 'disconnect') {
    try {
      await deleteDriveConnectorRecord(auth.user.id);
      operationalAudit({
        component: 'google-drive',
        action: 'disconnected',
        outcome: 'succeeded',
      });
      return finish(NextResponse.json({ ok: true, connected: false }));
    } catch {
      operationalAudit({ component: 'google-drive', action: 'disconnected', outcome: 'failed' });
      return finish(
        NextResponse.json({ ok: false, error: 'disconnect-failed' }, { status: 502 })
      );
    }
  }

  // Full-project sync: the files are read server-side from the owner's own
  // session, so the browser never has to ship a project through the request body.
  if (body.action === 'sync-project') {
    const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim().slice(0, 100) : '';
    if (!sessionId) {
      return finish(NextResponse.json({ ok: false, error: 'session-id-required' }, { status: 400 }));
    }

    try {
      // Ownership is proven before a single byte is uploaded: the session row is
      // filtered by the verified user id, so another user's id simply returns
      // nothing.
      const cfgForDb = getGoogleDriveConfig();
      if (!cfgForDb.serviceKey) {
        return finish(
          NextResponse.json({ ok: false, error: 'google-drive-not-configured' }, { status: 503 })
        );
      }
      const dbHeaders = buildHeaders(cfgForDb.serviceKey);
      const ownerFilter = `id=eq.${encodeURIComponent(sessionId)}&user_id=eq.${encodeURIComponent(auth.user.id)}`;

      const sessRes = await fetch(
        `${cfgForDb.supabaseUrl}/rest/v1/agent_sessions?select=id,title&${ownerFilter}&limit=1`,
        {
          headers: dbHeaders,
          cache: 'no-store',
          redirect: 'error',
          signal: AbortSignal.timeout(15_000),
        }
      );
      if (!sessRes.ok) {
        return finish(
          NextResponse.json({ ok: false, error: 'project-read-failed' }, { status: 502 })
        );
      }
      const sessions = (await sessRes.json()) as { id: string; title?: string }[];
      if (!Array.isArray(sessions) || sessions.length === 0) {
        // Same answer for "does not exist" and "not yours": no ownership oracle.
        return finish(NextResponse.json({ ok: false, error: 'project-not-found' }, { status: 404 }));
      }

      const filesRes = await fetch(
        `${cfgForDb.supabaseUrl}/rest/v1/workspace_files?select=path,content&session_id=eq.${encodeURIComponent(
          sessionId
        )}&order=path.asc&limit=500`,
        {
          headers: dbHeaders,
          cache: 'no-store',
          redirect: 'error',
          signal: AbortSignal.timeout(20_000),
        }
      );
      if (!filesRes.ok) {
        return finish(
          NextResponse.json({ ok: false, error: 'project-read-failed' }, { status: 502 })
        );
      }
      const rows = (await filesRes.json()) as { path?: unknown; content?: unknown }[];
      const files = (Array.isArray(rows) ? rows : [])
        .filter(
          (r): r is { path: string; content: string } =>
            typeof r.path === 'string' && typeof r.content === 'string'
        )
        .map((r) => ({ path: r.path, content: r.content }));

      if (checkTransfer(files)) {
        return finish(NextResponse.json({ ok: false, error: 'charter-private-file' }, { status: 403 }));
      }
      if (files.length === 0) {
        return finish(
          NextResponse.json({ ok: false, error: 'project-has-no-files' }, { status: 400 })
        );
      }

      const resolved = await resolveValidDriveAccessToken(auth.user.id);
      if (!resolved) {
        return finish(
          NextResponse.json(
            { ok: false, connected: false, error: 'google-drive-not-connected' },
            { status: 404 }
          )
        );
      }

      const folder = await ensureWorkspaceFolder(
        resolved.accessToken,
        resolved.record.drive_folder_id, auth.user.id
      );
      if (folder.id !== resolved.record.drive_folder_id) {
        await updateDriveFolderCache(auth.user.id, folder.id);
      }

      const result = await syncProjectFiles(
        resolved.accessToken,
        folder.id,
        files,
        sanitizeWorkspacePath
      );

      operationalAudit({
        component: 'google-drive',
        action: 'project-synced',
        outcome: result.failed.length === 0 ? 'succeeded' : 'failed',
        count: result.synced.length,
      });

      return finish(
        NextResponse.json({
          ok: result.failed.length === 0,
          connected: true,
          projectTitle: sessions[0].title || '',
          syncedCount: result.synced.length,
          skippedCount: result.skipped.length,
          skipped: result.skipped.slice(0, 20),
          failed: result.failed.slice(0, 20),
          // Numbers are anchored to files, so this should always be empty.
          // If it is not, the folder and the manifest disagree and the owner
          // must see it rather than discover a silent rename later.
          renumbered: result.renumbered.slice(0, 20),
          folderId: folder.id,
          folderUrl: folder.webViewLink,
        })
      );
    } catch {
      return finish(
        NextResponse.json({ ok: false, error: 'google-drive-sync-failed' }, { status: 502 })
      );
    }
  }

  if (body.action !== 'sync') {
    return finish(NextResponse.json({ ok: false, error: 'unsupported-action' }, { status: 400 }));
  }

  const rawFiles = Array.isArray(body.files) ? body.files : [];
  const validFiles = rawFiles
    .filter(
      (f): f is { path: string; content: string } =>
        Boolean(f) &&
        typeof f === 'object' &&
        typeof (f as { path?: unknown }).path === 'string' &&
        typeof (f as { content?: unknown }).content === 'string'
    )
    .slice(0, 50);

  if (checkTransfer(validFiles)) {
    return finish(NextResponse.json({ ok: false, error: 'charter-private-file' }, { status: 403 }));
  }
  if (validFiles.length === 0) {
    return finish(
      NextResponse.json({ ok: false, error: 'no-files-to-sync' }, { status: 400 })
    );
  }

  try {
    const resolved = await resolveValidDriveAccessToken(auth.user.id);
    if (!resolved) {
      return finish(
        NextResponse.json(
          { ok: false, connected: false, error: 'google-drive-not-connected' },
          { status: 404 }
        )
      );
    }

    const folder = await ensureWorkspaceFolder(
      resolved.accessToken,
      resolved.record.drive_folder_id, auth.user.id
    );
    if (folder.id !== resolved.record.drive_folder_id) {
      await updateDriveFolderCache(auth.user.id, folder.id);
    }

    const synced = await syncWorkspaceFilesToDrive(
      resolved.accessToken,
      folder.id,
      validFiles
    );

    return finish(
      NextResponse.json({
        ok: true,
        connected: true,
        syncedCount: synced.length,
        folderId: folder.id,
        folderUrl: folder.webViewLink,
        files: synced,
      })
    );
  } catch {
    return finish(
      NextResponse.json({ ok: false, error: 'google-drive-sync-failed' }, { status: 502 })
    );
  }
}
