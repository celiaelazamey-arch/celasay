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
  /** Files whose number changed. Should stay empty: see `assignNumbers`. */
  renumbered: { path: string; from: string; to: string }[];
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
 * The key a document is recognised by inside the folder.
 *
 * The backup folder is **flat** — every file sits at one level — and the name
 * Drive holds is the document's basename: `20 · DATA-RETENTION.md`. Using the
 * full path as the key (`docs · DATA-RETENTION.md`) does not match anything
 * that exists, so every sync would look "not found" and upload again. Scope is
 * `docs/*.md`, one directory, so basenames are unique.
 */
export function driveKey(path: string): string {
  const base = path.slice(path.lastIndexOf('/') + 1);
  return base;
}

/** Turn a Drive key into the file name Drive accepts: no path separators. */
export function flattenPath(path: string): string {
  return driveKey(path).replace(/\//g, ' · ');
}

/**
 * The name a file took the first time it was backed up, independent of order.
 *
 * `"20 · DATA-RETENTION.md"` → `"DATA-RETENTION.md"`. Anything not matching the
 * numbered shape (the index file, a hand-renamed file) returns null and is left
 * alone — a name we did not create is not ours to re-number.
 */
export function stripDriveNumber(name: string): string | null {
  const match = /^\d{2,4} · (.*)$/.exec(name);
  return match ? match[1] : null;
}

export function numberedName(index: number, path: string, total: number): string {
  const width = Math.max(2, String(total).length);
  const prefix = String(index + 1).padStart(width, '0');
  return `${prefix} · ${flattenPath(path)}`;
}

/**
 * Anchor a number to a *file*, not to a position in a list.
 *
 * The first version numbered by index. It looked idempotent — the same input
 * gave the same output — but the input was an array position, and inserting one
 * document in the middle shifted every later document by one. Since the sync
 * finds files by name, a shifted name is "not found", so the next run uploaded
 * a duplicate and orphaned the original. The owner's folder grew a second copy
 * of every document after the insertion point, and the old copies kept the old
 * numbers forever.
 *
 * The fix: a document that already exists in Drive keeps its name, byte for
 * byte. Only documents without a home get a number, drawn from the first free
 * slot after the highest one in use. Numbers therefore never move, and a new
 * document is inserted at the end of the sequence instead of renumbering the
 * project.
 *
 * Returns the names plus any file that *would* have been renumbered under
 * position-based numbering, so the caller can report a surprise instead of
 * silently doing it.
 */
export function assignNumbers(
  paths: string[],
  existingNames: Iterable<string>
): { names: Map<string, string>; renumbered: { path: string; from: string; to: string }[] } {
  const existing = [...existingNames];
  const byFlat = new Map<string, string>(); // flattened path -> existing name
  let highest = 0;

  for (const name of existing) {
    const flat = stripDriveNumber(name);
    if (flat === null) continue;
    byFlat.set(flat, name);
    const n = Number.parseInt(name, 10);
    if (Number.isFinite(n) && n > highest) highest = n;
  }

  const width = Math.max(2, String(Math.max(highest + paths.length, existing.length + 1)).length);
  const names = new Map<string, string>();
  const renumbered: { path: string; from: string; to: string }[] = [];
  let next = highest;

  for (const path of paths) {
    const flat = flattenPath(path);
    const anchored = byFlat.get(flat);
    if (anchored) {
      // Already in Drive. Keep the exact name: this is the idempotence that the
      // position-based version only claimed to have.
      names.set(path, anchored);
      continue;
    }
    next += 1;
    const name = `${String(next).padStart(width, '0')} · ${flat}`;
    // A collision means the manifest and the folder disagree; surface it rather
    // than overwriting a file that belongs to a different document.
    if (existing.includes(name)) {
      renumbered.push({ path, from: name, to: name });
      continue;
    }
    names.set(path, name);
  }

  return { names, renumbered };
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

  const { names, renumbered } = assignNumbers(
    accepted.map((f) => f.path),
    existing.keys()
  );

  const synced: DriveSyncedFile[] = [];
  const failed: { path: string; status: number }[] = [];

  for (let start = 0; start < accepted.length; start += UPLOAD_CONCURRENCY) {
    const batch = accepted.slice(start, start + UPLOAD_CONCURRENCY);
    const results = await Promise.all(
      batch.map((file) => {
        const name = names.get(file.path) ?? flattenPath(file.path);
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

  return { synced, skipped, failed, renumbered };
}
