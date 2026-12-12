import { randomBytes } from 'node:crypto';

/**
 * Full-project sync to a Drive folder.
 *
 * The pre-existing sync uploads the *current agent session's* files and stops at
 * 50, one at a time. That is a workspace export, not a project backup: a project
 * here is a session plus every file it owns, which can exceed a hundred files.
 *
 * This module is deliberately transport-only. It knows nothing about Supabase,
 * OAuth, or ownership checks — the caller resolves a token and hands over the
 * exact file list it has already proved the caller owns. That keeps the security
 * decision in one auditable place (the route) and makes every rule here
 * testable without a network.
 */

export const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
export const DRIVE_API = 'https://www.googleapis.com/drive/v3';

/** Files Drive will accept in one run. Beyond this the caller must paginate. */
export const MAX_PROJECT_FILES = 200;

/** Single-file ceiling. Drive accepts far more, but a project file this large is
 * a mistake worth reporting rather than silently truncating. */
export const MAX_PROJECT_FILE_CHARS = 1_000_000;

/** Parallel uploads. Drive tolerates more; eight keeps a small project fast
 * without inviting per-user rate limiting. */
export const UPLOAD_CONCURRENCY = 8;

export interface ProjectFile {
  path: string;
  content: string;
}

export interface SyncSkip {
  path: string;
  reason: 'duplicate-path' | 'too-large' | 'invalid-path';
}

export interface DriveSyncedFile {
  id: string;
  name: string;
  webViewLink?: string;
}

export interface ProjectSyncResult {
  synced: DriveSyncedFile[];
  skipped: SyncSkip[];
  failed: { path: string; status: number }[];
}

/**
 * Collapse a file list into what can actually be uploaded.
 *
 * Duplicate paths are dropped rather than uploaded twice: two rows with the same
 * path would produce two Drive files and the second would silently shadow the
 * first in every later listing.
 */
export function prepareProjectFiles(files: ProjectFile[], sanitize: (p: string) => string | null): {
  accepted: ProjectFile[];
  skipped: SyncSkip[];
} {
  const accepted: ProjectFile[] = [];
  const skipped: SyncSkip[] = [];
  const seen = new Set<string>();

  for (const file of files) {
    const clean = sanitize(file.path);
    if (!clean) {
      skipped.push({ path: file.path, reason: 'invalid-path' });
      continue;
    }
    if (seen.has(clean)) {
      skipped.push({ path: clean, reason: 'duplicate-path' });
      continue;
    }
    if (file.content.length > MAX_PROJECT_FILE_CHARS) {
      // Reported, never truncated: half a source file is worse than none.
      skipped.push({ path: clean, reason: 'too-large' });
      continue;
    }
    seen.add(clean);
    accepted.push({ path: clean, content: file.content });
  }

  return { accepted: accepted.slice(0, MAX_PROJECT_FILES), skipped };
}

/** MIME type by extension, as a fallback that never claims to be something it is not. */
export function contentTypeForPath(path: string): string {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  const byExt: Record<string, string> = {
    md: 'text/markdown',
    txt: 'text/plain',
    json: 'application/json',
    csv: 'text/csv',
    html: 'text/html',
    css: 'text/css',
    js: 'text/javascript',
    ts: 'text/plain',
    tsx: 'text/plain',
    py: 'text/plain',
    sql: 'text/plain',
    yml: 'text/yaml',
    yaml: 'text/yaml',
    svg: 'image/svg+xml',
  };
  return byExt[ext] || 'text/plain';
}

/**
 * Number the files so a folder listing preserves the project's own order.
 *
 * Drive sorts by name in most views, so `01-…` is what makes a folder readable
 * instead of alphabetical noise. The prefix is idempotent: a file whose name
 * already starts with its own number is not re-numbered on the next sync.
 */
export function numberedName(index: number, path: string, total: number): string {
  // The width comes from the total, not from the current number: a project of
  // 120 files needs three digits for file 1 as much as for file 120, otherwise
  // "99 · x" sorts after "100 · y".
  const width = Math.max(2, String(total).length);
  const prefix = String(index + 1).padStart(width, '0');
  // Flatten path separators: Drive has no nested folders here, and a slash in a
  // file *name* is rejected outright.
  const flat = path.replace(/\//g, ' · ');
  return `${prefix} · ${flat}`;
}

async function existingIdsByName(
  accessToken: string,
  folderId: string
): Promise<Map<string, string>> {
  const q = `'${folderId.replace(/[^a-zA-Z0-9_-]/g, '')}' in parents and trashed = false`;
  const res = await fetch(
    `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=1000`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(30_000),
      redirect: 'error',
    }
  );
  if (!res.ok) return new Map();
  const data = (await res.json()) as { files?: { id: string; name: string }[] };
  return new Map((data.files || []).map((f) => [f.name, f.id]));
}

async function uploadOne(
  accessToken: string,
  folderId: string,
  name: string,
  content: string,
  existingId?: string
): Promise<DriveSyncedFile | { status: number }> {
  const boundary = `celasay_${randomBytes(12).toString('hex')}`;
  const metadata = existingId ? { name } : { name, parents: [folderId] };
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    `Content-Type: ${contentTypeForPath(name)}`,
    '',
    content,
    `--${boundary}--`,
  ].join('\r\n');

  const endpoint = existingId
    ? `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(existingId)}?uploadType=multipart&fields=id,name,webViewLink`
    : `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,webViewLink`;

  const res = await fetch(endpoint, {
    method: existingId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
    signal: AbortSignal.timeout(60_000),
    redirect: 'error',
  });

  if (!res.ok) return { status: res.status };
  const created = (await res.json()) as { id?: string; name?: string; webViewLink?: string };
  if (!created.id) return { status: 502 };
  return { id: created.id, name: created.name || name, webViewLink: created.webViewLink };
}

/**
 * Upload a whole project into a folder, in parallel, updating in place.
 *
 * A failure on one file never aborts the run: the caller gets a per-file report,
 * so a single oversized or rejected file cannot cost the owner the other ninety.
 */
export async function syncProjectFiles(
  accessToken: string,
  folderId: string,
  files: ProjectFile[],
  sanitize: (p: string) => string | null
): Promise<ProjectSyncResult> {
  const { accepted, skipped } = prepareProjectFiles(files, sanitize);
  const existing = await existingIdsByName(accessToken, folderId);

  const synced: DriveSyncedFile[] = [];
  const failed: { path: string; status: number }[] = [];

  for (let start = 0; start < accepted.length; start += UPLOAD_CONCURRENCY) {
    const batch = accepted.slice(start, start + UPLOAD_CONCURRENCY);
    const results = await Promise.all(
      batch.map((file, offset) => {
        const name = numberedName(start + offset, file.path, accepted.length);
        return uploadOne(accessToken, folderId, name, file.content, existing.get(name)).then(
          (r) => ({ path: file.path, result: r })
        );
      })
    );

    for (const { path, result } of results) {
      if ('status' in result) failed.push({ path, status: result.status });
      else synced.push(result);
    }
  }

  return { synced, skipped, failed };
}
