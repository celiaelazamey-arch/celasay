import { checkTransfer } from '@/lib/quranCharter';
import {
  contentTypeForPath,
  driveKey,
  stripDriveNumber,
  syncProjectFiles,
} from '@/lib/driveProjectSync';
import {
  indexDriveFiles,
  resolveDriveIndexEnv,
  searchDriveIndex,
  type DriveIndexSourceFile,
} from '@/lib/driveIndex';
import { buildHeaders } from '@/app/api/supabase/route';
import { sanitizeWorkspacePath } from '@/lib/workspace';
import { NextRequest, NextResponse } from 'next/server';
import { withApiGuard } from '@/lib/apiGuard';
import type { VerifiedAuthUser } from '@/lib/supabaseAuth';
import { recordConnectorRateLimit } from '@/lib/connectorMetrics';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import { operationalAudit } from '@/lib/operationalAudit';
import { DEFAULT_MAX_BODY_BYTES, GOOGLE_DRIVE_SYNC_MAX_BODY_BYTES, payloadTooLargeResponse, readJsonBodyWithLimit, requestBodyTimeoutResponse } from '@/lib/bodyGuard';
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
import { allowsDriveMetadataRead, driveMetadataRequired } from '@/lib/driveScopePolicy';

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

  // البحث الدلالي في فهرس درايف (Supabase): لا يحتاج توكن درايف — يقرأ
  // الفهرس الذي بنته مزامنات سابقة لهذا المستخدم وحده. غياب الجدول (الترحيل
  // 20261217000000 لم يُطبَّق حيًا بعد) يُعلن indexAvailable:false بصدق.
  const indexQuery = req.nextUrl.searchParams.get('indexSearch');
  if (indexQuery !== null) {
    const result = await searchDriveIndex(resolveDriveIndexEnv(), auth.user.id, indexQuery);
    return finish(
      NextResponse.json(
        {
          ok: true,
          configured: true,
          indexAvailable: result.available,
          matches: result.matches,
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
          requiresReconsent: driveMetadataRequired(record.scope),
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

/**
 * Front guard (identity → same-origin → per-user rate limit → x-request-id) is
 * the shared `withApiGuard`. The 429 path records a closed-enum connector
 * metric through `onRateLimited`; the body contract below is unchanged.
 */
export async function POST(req: NextRequest) {
  return withApiGuard(
    req,
    {
      rateLimitKey: (userId) => `gdrive-write:${userId}`,
      limit: 20,
      windowMs: 60_000,
      onRateLimited: () => recordConnectorRateLimit('google-drive'),
    },
    ({ user, applyCookies }) => handleDrivePost(req, user, applyCookies)
  );
}

async function handleDrivePost(
  req: NextRequest,
  user: VerifiedAuthUser,
  applyCookies: (<T extends Response>(res: T) => T) | undefined
): Promise<NextResponse> {
  const auth = { user, applyCookies };
  const finish = <T extends Response>(res: T): T =>
    auth.applyCookies ? auth.applyCookies(res) : res;

  // The read ceiling accommodates the browser-side multi-file sync (10 MiB);
  // every non-sync action keeps the standard 1 MiB contract, enforced below
  // on actual streamed bytes once the action has been safely identified.
  const bodyRead = await readJsonBodyWithLimit(req, GOOGLE_DRIVE_SYNC_MAX_BODY_BYTES);
  if (!bodyRead.ok) {
    if (bodyRead.reason === 'payload-too-large') {
      return finish(payloadTooLargeResponse(bodyRead.maxBytes));
    }
    if (bodyRead.reason === 'timeout') {
      return finish(requestBodyTimeoutResponse());
    }
    return finish(NextResponse.json({ ok: false, error: 'invalid-json' }, { status: 400 }));
  }
  const parsed = bodyRead.body;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return finish(NextResponse.json({ ok: false, error: 'invalid-json' }, { status: 400 }));
  }
  const body = parsed as { action?: unknown; files?: unknown; sessionId?: unknown };
  if (body.action !== 'sync' && bodyRead.bytesRead > DEFAULT_MAX_BODY_BYTES) {
    return finish(payloadTooLargeResponse(DEFAULT_MAX_BODY_BYTES));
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

      // فهرسة دلالية best-effort لما نجحت مزامنته للتو: المحتوى معروف هنا على
      // الخادم، فيُشتق مقتطف مموّه (piiGuard داخل driveIndex) ويُخزّن في
      // Supabase. فشلها لا يُسقط المزامنة الناجحة — يُعلن indexAvailable فقط.
      const contentByBasename = new Map<string, string>();
      for (const f of files) {
        const clean = sanitizeWorkspacePath(f.path);
        if (clean) contentByBasename.set(driveKey(clean), f.content);
      }
      const projectIndexFiles: DriveIndexSourceFile[] = result.synced.map((s) => {
        const base = stripDriveNumber(s.name) ?? s.name;
        return {
          id: s.id,
          name: base,
          mimeType: contentTypeForPath(base),
          webViewLink: s.webViewLink,
          content: contentByBasename.get(base),
        };
      });
      const projectIndex = await indexDriveFiles(
        resolveDriveIndexEnv(),
        auth.user.id,
        projectIndexFiles,
        'workspace-sync'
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
          indexedCount: projectIndex.indexed,
          indexAvailable: projectIndex.available,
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

  // مسح فهرسة صريح لمجلد عمل التطبيق: يقرأ قائمة ملفات المجلد (البيانات
  // الوصفية عبر drive.metadata.readonly) ويفهرس بياناتها الوصفية فقط.
  // فعل مستخدم مقصود — لا زحف خلفي. المحتوى غير معروف هنا، فالصفوف بلا مقتطف
  // وموسومة بالمصدر الصادق drive-metadata.
  if (body.action === 'index-drive') {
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

      // Fail closed BEFORE any Drive call: metadata indexing requires the
      // stored grant to carry drive.metadata.readonly. drive.file alone is
      // refused with an explicit reconnect instruction, never a silent run.
      if (!allowsDriveMetadataRead(resolved.record.scope)) {
        operationalAudit({
          component: 'google-drive',
          action: 'drive-indexed',
          outcome: 'denied',
        });
        return finish(
          NextResponse.json(
            {
              ok: false,
              connected: true,
              error: 'drive-metadata-scope-required',
              reconnectUrl: '/api/connectors/google-drive/connect',
            },
            { status: 409, headers: { 'Cache-Control': 'private, no-store' } }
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

      const listed = await listDriveWorkspaceFiles(resolved.accessToken, folder.id);
      const index = await indexDriveFiles(
        resolveDriveIndexEnv(),
        auth.user.id,
        listed.map((f) => ({ id: f.id, name: f.name, mimeType: f.mimeType, modifiedTime: f.modifiedTime, webViewLink: f.webViewLink })),
        'drive-metadata'
      );

      operationalAudit({
        component: 'google-drive',
        action: 'drive-indexed',
        outcome: index.available ? 'succeeded' : 'failed',
        count: index.indexed,
      });

      return finish(
        NextResponse.json({
          ok: true,
          connected: true,
          listedCount: listed.length,
          indexedCount: index.indexed,
          skippedCount: index.skipped,
          indexAvailable: index.available,
          folderId: folder.id,
          folderUrl: folder.webViewLink,
        })
      );
    } catch {
      return finish(
        NextResponse.json({ ok: false, error: 'google-drive-index-failed' }, { status: 502 })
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

    // فهرسة دلالية best-effort لما زُامن للتو (المحتوى معروف على الخادم):
    // مقتطف مموّه فقط، وفشلها لا يُسقط المزامنة — يُعلن في القيمتين الجديدتين.
    const contentByPath = new Map(validFiles.map((f) => [f.path, f.content]));
    const syncIndex = await indexDriveFiles(
      resolveDriveIndexEnv(),
      auth.user.id,
      synced.map((s) => ({
        id: s.id,
        name: s.name,
        mimeType: s.mimeType,
        modifiedTime: s.modifiedTime,
        webViewLink: s.webViewLink,
        content: contentByPath.get(s.name),
      })),
      'workspace-sync'
    );

    return finish(
      NextResponse.json({
        ok: true,
        connected: true,
        syncedCount: synced.length,
        indexedCount: syncIndex.indexed,
        indexAvailable: syncIndex.available,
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
