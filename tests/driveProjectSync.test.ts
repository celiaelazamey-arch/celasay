import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_PROJECT_FILES,
  MAX_PROJECT_FILE_CHARS,
  contentTypeForPath,
  numberedName,
  prepareProjectFiles,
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
