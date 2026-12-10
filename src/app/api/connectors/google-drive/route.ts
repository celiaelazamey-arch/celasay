import { NextRequest, NextResponse } from 'next/server';
import { checkCookieSameOrigin } from '@/lib/csrfGuard';
import { recordConnectorRateLimit } from '@/lib/connectorMetrics';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import { operationalAudit } from '@/lib/operationalAudit';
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
          resolved.record.drive_folder_id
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

  let body: { action?: unknown; files?: unknown };
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return finish(NextResponse.json({ ok: false, error: 'invalid-json' }, { status: 400 }));
    }
    body = parsed as { action?: unknown; files?: unknown };
  } catch {
    return finish(NextResponse.json({ ok: false, error: 'invalid-json' }, { status: 400 }));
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
      resolved.record.drive_folder_id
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
