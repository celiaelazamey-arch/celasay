import { describe, expect, it } from 'vitest';
import {
  buildPendingPatch,
  fingerprintContent,
  resolveLocalWorkspaceRef,
  verifyAndApplyPendingPatch,
} from '@/lib/patchProposal';
import type { WorkspaceFile } from '@/types/arena';

function makeFile(
  path: string,
  content: string,
  language: WorkspaceFile['language'] = 'typescript'
): WorkspaceFile {
  return {
    path,
    content,
    originalContent: content,
    language,
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('patchProposal — Al-Jabr & Al-Muqabala deterministic patch gate', () => {
  it('computes deterministic non-colliding fingerprints for distinct content', () => {
    expect(fingerprintContent('const a = 1;')).toBe(fingerprintContent('const a = 1;'));
    expect(fingerprintContent('const a = 1;')).not.toBe(fingerprintContent('const a = 2;'));
  });

  it('resolves local HTML asset references and flags root escapes', () => {
    expect(resolveLocalWorkspaceRef('index.html', './app.js?v=2')).toBe('app.js');
    expect(resolveLocalWorkspaceRef('pages/about.html', '../styles.css#top')).toBe('styles.css');
    expect(resolveLocalWorkspaceRef('pages/about.html', '/main.js')).toBe('main.js');
    expect(resolveLocalWorkspaceRef('index.html', 'https://cdn.example.com/app.js')).toBeNull();
    expect(resolveLocalWorkspaceRef('index.html', 'data:text/javascript,1')).toBeNull();
    expect(resolveLocalWorkspaceRef('index.html', 'javascript:void(0)')).toBeNull();
    expect(resolveLocalWorkspaceRef('index.html', 'vbscript:msgbox(1)')).toBeNull();
    expect(resolveLocalWorkspaceRef('index.html', '../../etc/passwd')).toBe(
      '__invalid__:../../etc/passwd'
    );
  });

  it('eliminates 100% identical file updates via Al-Muqabala without creating false entries', () => {
    const current = [makeFile('index.html', '<h1>Hello</h1>', 'html')];
    const patch = buildPendingPatch(current, [
      { path: 'index.html', content: '<h1>Hello</h1>' },
    ]);
    expect(patch.entries).toHaveLength(0);
    expect(patch.noOpEliminatedPaths).toEqual(['index.html']);
    expect(patch.jabr.ok).toBe(true);
  });

  it('passes Al-Jabr when local HTML references exist in workspace or same patch and applies cleanly', () => {
    const current = [
      makeFile('styles.css', 'body { margin: 0; }', 'css'),
      makeFile('index.html', '<!doctype html><html></html>', 'html'),
    ];
    const patch = buildPendingPatch(current, [
      {
        path: 'index.html',
        content:
          '<!doctype html><html><head><link rel="stylesheet" href="./styles.css"></head><body><script src="app.js"></script></body></html>',
      },
      { path: 'app.js', content: 'console.log("ok");' },
      { path: 'config.json', content: '{"ready":true}' },
    ]);

    expect(patch.jabr.ok).toBe(true);
    expect(patch.entries.map((e) => `${e.status}:${e.path}`)).toEqual([
      'modified:index.html',
      'added:app.js',
      'added:config.json',
    ]);

    const applied = verifyAndApplyPendingPatch(current, patch, '2026-02-01T00:00:00.000Z');
    expect(applied.ok).toBe(true);
    if (applied.ok) {
      expect(applied.files.map((f) => f.path)).toEqual([
        'styles.css',
        'index.html',
        'app.js',
        'config.json',
      ]);
      expect(applied.auditLines.join('\n')).toContain('jabr=pass');
    }
  });

  it('blocks Apply when Al-Jabr detects traversal paths, duplicates, invalid JSON, or missing local refs', () => {
    const patch = buildPendingPatch([], [
      { path: '../escape.js', content: 'x' },
      { path: 'dup.ts', content: 'const a = 1;' },
      { path: 'dup.ts', content: 'const a = 2;' },
      { path: 'broken.json', content: '{bad json' },
      {
        path: 'index.html',
        content:
          '<link href="missing.css" rel="stylesheet"><script src="./ghost.js"></script>',
      },
    ]);

    expect(patch.jabr.ok).toBe(false);
    expect(patch.jabr.rejectedPaths).toEqual(['../escape.js']);
    expect(patch.jabr.duplicatePaths).toEqual(['dup.ts']);
    expect(patch.jabr.invalidJsonFiles).toEqual(['broken.json']);
    expect(patch.jabr.missingLocalRefs).toEqual([
      { fromPath: 'index.html', missingPath: 'ghost.js' },
      { fromPath: 'index.html', missingPath: 'missing.css' },
    ]);

    const outcome = verifyAndApplyPendingPatch([], patch);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.reason).toBe('jabr-integrity-failed');
      expect(outcome.auditLines.join('\n')).toContain('Blocked by Al-Jabr gate');
    }
  });

  it('records non-blocking externalAssetWarnings while keeping jabr.ok true', () => {
    const patch = buildPendingPatch([], [
      {
        path: 'index.html',
        content: '<script src="https://cdn.example.com/lib.js"></script>',
      },
      {
        path: 'theme.css',
        content: 'body { background: url(https://cdn.example.com/bg.png); }',
      },
    ]);

    expect(patch.jabr.ok).toBe(true);
    expect(patch.jabr.externalAssetWarnings).toHaveLength(2);
  });

  it('blocks silent overwrite when the user edits or creates a target file before Apply', () => {
    const snapshot = [makeFile('app.ts', 'export const v = 1;\n')];
    const patch = buildPendingPatch(snapshot, [
      { path: 'app.ts', content: 'export const v = 2;\n' },
      { path: 'newFile.ts', content: 'export const n = 1;\n' },
    ]);
    expect(patch.jabr.ok).toBe(true);

    const editedLive = [
      makeFile('app.ts', 'export const v = 999; // manual edit\n'),
      makeFile('newFile.ts', 'export const userCreatedFirst = true;\n'),
    ];
    const outcome = verifyAndApplyPendingPatch(editedLive, patch);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.reason).toBe('stale-base-conflict');
      expect(outcome.stalePaths).toEqual(['app.ts', 'newFile.ts']);
    }
  });

  it('enforces Al-Muqabala named export matching across relative TS/JS modules while ignoring comments', () => {
    const base = [
      makeFile(
        'utils/math.ts',
        [
          '// export function commentedOutGhost() {}',
          'export function add(a: number, b: number) { return a + b; }',
          'export const PI = 3.14159;',
          'export type Scalar = number;',
        ].join('\n'),
        'typescript'
      ),
    ];

    const brokenImportPatch = buildPendingPatch(base, [
      {
        path: 'feature.ts',
        content: [
          "import { add, subtract, type Scalar } from './utils/math';",
          "import { ghost } from './utils/nonExistent';",
          'export const val: Scalar = add(1, 2);',
        ].join('\n'),
      },
    ]);

    expect(brokenImportPatch.jabr.ok).toBe(false);
    expect(brokenImportPatch.jabr.missingLocalRefs).toEqual([
      { fromPath: 'feature.ts', missingPath: 'utils/nonExistent' },
    ]);
    expect(brokenImportPatch.jabr.missingNamedExports).toEqual([
      {
        fromPath: 'feature.ts',
        targetPath: 'utils/math.ts',
        symbolName: 'subtract',
      },
    ]);

    const blocked = verifyAndApplyPendingPatch(base, brokenImportPatch);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.auditLines.join('\n')).toContain(
        'missing-export=feature.ts->utils/math.ts#subtract'
      );
    }

    const validImportPatch = buildPendingPatch(base, [
      {
        path: 'utils/index.ts',
        content: "export * from './math';\nexport { add as sumAlias } from './math';\n",
      },
      {
        path: 'feature.ts',
        content: [
          "// import { fakeInComment } from './utils';",
          "import { PI, sumAlias, type Scalar } from './utils';",
          'export const total: Scalar = sumAlias(PI, 1);',
        ].join('\n'),
      },
    ]);

    expect(validImportPatch.jabr.ok).toBe(true);
    expect(validImportPatch.jabr.missingLocalRefs).toEqual([]);
    expect(validImportPatch.jabr.missingNamedExports).toEqual([]);
  });
});
