import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_PROJECT_FILES,
  MAX_PROJECT_FILE_CHARS,
  assignNumbers,
  contentTypeForPath,
  numberedName,
  prepareProjectFiles,
  stripDriveNumber,
  syncProjectFiles,
} from '@/lib/driveProjectSync';
import { sanitizeWorkspacePath } from '@/lib/workspace';

describe('prepareProjectFiles — what is allowed to reach Drive', () => {
  it('rejects traversal and absolute paths instead of uploading them', () => {
    const { accepted, skipped } = prepareProjectFiles(
      [
        { path: '../../etc/passwd', content: 'x' },
        { path: '/etc/shadow', content: 'x' },
        { path: 'C:/windows/win.ini', content: 'x' },
        { path: 'docs/ok.md', content: 'ok' },
      ],
      sanitizeWorkspacePath
    );
    expect(accepted.map((f) => f.path)).toEqual(['docs/ok.md']);
    expect(skipped.every((s) => s.reason === 'invalid-path')).toBe(true);
  });

  it('drops duplicate paths so the second cannot silently shadow the first', () => {
    const { accepted, skipped } = prepareProjectFiles(
      [
        { path: 'a.md', content: 'first' },
        { path: 'a.md', content: 'second' },
      ],
      sanitizeWorkspacePath
    );
    expect(accepted).toHaveLength(1);
    expect(accepted[0].content).toBe('first');
    expect(skipped).toEqual([{ path: 'a.md', reason: 'duplicate-path' }]);
  });

  it('reports an oversized file rather than truncating half a source file', () => {
    const huge = 'x'.repeat(MAX_PROJECT_FILE_CHARS + 1);
    const { accepted, skipped } = prepareProjectFiles([{ path: 'big.md', content: huge }], sanitizeWorkspacePath);
    expect(accepted).toHaveLength(0);
    expect(skipped).toEqual([{ path: 'big.md', reason: 'too-large' }]);
  });

  it('caps the run at the documented ceiling', () => {
    const many = Array.from({ length: MAX_PROJECT_FILES + 25 }, (_, i) => ({
      path: `f${i}.md`,
      content: 'x',
    }));
    const { accepted } = prepareProjectFiles(many, sanitizeWorkspacePath);
    expect(accepted).toHaveLength(MAX_PROJECT_FILES);
  });
});

describe('numbering keeps a folder readable in Drive', () => {
  it('zero-pads so 9 sorts before 10', () => {
    expect(numberedName(0, 'a.md', 12)).toBe('01 · a.md');
    expect(numberedName(9, 'b.md', 12)).toBe('10 · b.md');
  });

  it('never emits a slash in a Drive file name', () => {
    expect(numberedName(3, 'docs/deep/file.md', 10)).not.toContain('/');
  });

  it('is stable, so a second sync updates instead of duplicating', () => {
    expect(numberedName(0, 'a.md', 5)).toBe(numberedName(0, 'a.md', 5));
  });
});

/**
 * The bug this replaced: numbering by array position. It looked idempotent —
 * same input, same output — but the input was a position, so inserting one
 * document in the middle shifted every later document. The sync looks files up
 * by name, so a shifted name is "not found": the next run uploaded a duplicate
 * of every document after the insertion point and orphaned the originals.
 */
describe('assignNumbers — a number belongs to a file, not to a position', () => {
  const drive = ['36 · MOTION-STUDIO-AR.md', '37 · ONE-PAGER.md', '38 · OWNER-SETTINGS.md'];

  it('keeps an existing name byte for byte when a new doc lands mid-list', () => {
    const { names, renumbered } = assignNumbers(
      ['docs/MOTION-STUDIO-AR.md', 'docs/NEXUS-MAP-AR.md', 'docs/ONE-PAGER.md', 'docs/OWNER-SETTINGS.md'],
      drive
    );
    // The three that were already backed up did not move.
    expect(names.get('docs/MOTION-STUDIO-AR.md')).toBe('36 · MOTION-STUDIO-AR.md');
    expect(names.get('docs/ONE-PAGER.md')).toBe('37 · ONE-PAGER.md');
    expect(names.get('docs/OWNER-SETTINGS.md')).toBe('38 · OWNER-SETTINGS.md');
    // The new one is appended, not inserted.
    expect(names.get('docs/NEXUS-MAP-AR.md')).toBe('39 · NEXUS-MAP-AR.md');
    expect(renumbered).toEqual([]);
  });

  it('would have duplicated the old way — the regression is real, not theoretical', () => {
    // Under position-based numbering the inserted doc took slot 36, pushing
    // MOTION-STUDIO to 35 … which is not a name in Drive, so it re-uploads.
    const positional = numberedName(35, 'NEXUS-MAP-AR.md', 79);
    expect(positional).toBe('36 · NEXUS-MAP-AR.md');
    expect(drive).not.toContain(positional);
    expect(drive).not.toContain(numberedName(34, 'MOTION-STUDIO-AR.md', 79));
  });

  it('never reuses a number, so two documents cannot share a file', () => {
    const { names } = assignNumbers(
      ['docs/a.md', 'docs/b.md', 'docs/c.md'],
      ['01 · a.md', '02 · b.md']
    );
    const nums = [...names.values()].map((n) => Number.parseInt(n, 10));
    expect(new Set(nums).size).toBe(nums.length);
    expect(nums).toEqual([1, 2, 3]);
  });

  it('leaves a name it did not create alone', () => {
    // The Arabic index file has no number; it must not be adopted or renamed.
    expect(stripDriveNumber('فهرس-محتوى-سيلاسي.md')).toBeNull();
    expect(stripDriveNumber('20 · DATA-RETENTION.md')).toBe('DATA-RETENTION.md');
  });

  it('is idempotent: a second run with the first run as input changes nothing', () => {
    const first = assignNumbers(['docs/a.md', 'docs/b.md'], []);
    const second = assignNumbers(['docs/a.md', 'docs/b.md'], [...first.names.values()]);
    expect([...second.names.entries()]).toEqual([...first.names.entries()]);
  });
});

describe('content types', () => {
  it('maps markdown and code, and never guesses a binary type', () => {
    expect(contentTypeForPath('docs/x.md')).toBe('text/markdown');
    expect(contentTypeForPath('data.json')).toBe('application/json');
    expect(contentTypeForPath('src/app.ts')).toBe('text/plain');
    expect(contentTypeForPath('no-extension')).toBe('text/plain');
  });
});

describe('syncProjectFiles — per-file failure never costs the whole project', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps going when one file is rejected upstream', async () => {
    let uploads = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: { method?: string }) => {
        if (!init?.method) {
          // listing call
          return { ok: true, json: async () => ({ files: [] }) } as Response;
        }
        uploads += 1;
        if (uploads === 2) return { ok: false, status: 403 } as Response;
        return {
          ok: true,
          json: async () => ({ id: `id-${uploads}`, name: 'x' }),
        } as Response;
      })
    );

    const result = await syncProjectFiles('token', 'folder123', [
      { path: 'a.md', content: 'a' },
      { path: 'b.md', content: 'b' },
      { path: 'c.md', content: 'c' },
    ], sanitizeWorkspacePath);

    expect(result.synced).toHaveLength(2);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0].status).toBe(403);
  });

  it('updates an existing file in place rather than creating a duplicate', async () => {
    const calls: { method?: string; url: string }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: { method?: string }) => {
        calls.push({ method: init?.method, url });
        if (!init?.method) {
          return {
            ok: true,
            json: async () => ({ files: [{ id: 'existing-1', name: '01 · a.md' }] }),
          } as Response;
        }
        return { ok: true, json: async () => ({ id: 'existing-1', name: '01 · a.md' }) } as Response;
      })
    );

    await syncProjectFiles('token', 'folder123', [{ path: 'a.md', content: 'new' }], sanitizeWorkspacePath);

    const upload = calls.find((c) => c.method);
    expect(upload?.method).toBe('PATCH');
    expect(upload?.url).toContain('existing-1');
  });
});
