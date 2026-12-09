import { describe, it, expect } from 'vitest';
import {
  languageForPath,
  starterContentForPath,
  mergeAttachments,
  applyUpdatedFiles,
  newId,
  isValidWorkspaceLanguage,
} from '@/lib/workspace';
import { WorkspaceFile } from '@/types/arena';

function file(path: string, content = 'c'): WorkspaceFile {
  return {
    path,
    content,
    originalContent: '',
    language: languageForPath(path),
    updatedAt: '2025-01-01T00:00:00.000Z',
  };
}

describe('languageForPath', () => {
  it('maps known extensions consistently everywhere', () => {
    expect(languageForPath('index.html')).toBe('html');
    expect(languageForPath('page.HTM')).toBe('html');
    expect(languageForPath('styles.css')).toBe('css');
    expect(languageForPath('app.js')).toBe('javascript');
    expect(languageForPath('utils.mjs')).toBe('javascript');
    expect(languageForPath('component.tsx')).toBe('typescript');
    expect(languageForPath('lib.ts')).toBe('typescript');
    expect(languageForPath('script.py')).toBe('python');
    expect(languageForPath('tool.pyw')).toBe('python');
    expect(languageForPath('data.json')).toBe('json');
    expect(languageForPath('schema.sql')).toBe('sql');
    expect(languageForPath('notes.md')).toBe('markdown');
  });

  it('provides honest starter files for the first language integrations', () => {
    expect(starterContentForPath('main.py')).toContain('runtime not configured');
    expect(starterContentForPath('main.py')).toContain('def main()');
    expect(starterContentForPath('app.ts')).toContain('function greet(name: string)');
    expect(starterContentForPath('query.sql')).toContain('no database execution configured');
    expect(starterContentForPath('app.js')).toContain('web preview runs only');
    expect(starterContentForPath('notes.md')).toBe('/* notes.md */\n');
  });

  it('falls back to markdown for unknown or missing extensions', () => {
    expect(languageForPath('Makefile')).toBe('markdown');
    expect(languageForPath('assets/logo.png')).toBe('markdown');
    expect(languageForPath('weird.xyz')).toBe('markdown');
  });

  it('isValidWorkspaceLanguage accepts only the known union', () => {
    expect(isValidWorkspaceLanguage('css')).toBe(true);
    expect(isValidWorkspaceLanguage('rust')).toBe(false);
    expect(isValidWorkspaceLanguage(42)).toBe(false);
  });
});

describe('mergeAttachments', () => {
  it('adds new attachments and updates existing files without dropping others', () => {
    const current = [file('index.html', 'old'), file('keep.txt', 'keep')];
    const merged = mergeAttachments(current, [
      { name: 'index.html', content: 'new' },
      { name: 'about.html', content: '<h1>About</h1>' },
    ]);
    expect(merged.map((f) => f.path)).toEqual([
      'index.html',
      'keep.txt',
      'about.html',
    ]);
    expect(merged[0].content).toBe('new');
    expect(merged[1].content).toBe('keep');
    expect(merged[2].language).toBe('html');
  });

  it('returns the same array reference when there is nothing to merge', () => {
    const current = [file('index.html')];
    expect(mergeAttachments(current, undefined)).toBe(current);
    expect(mergeAttachments(current, [])).toBe(current);
  });

  it('rejects unsafe paths and over-long content', () => {
    const current: WorkspaceFile[] = [];
    const merged = mergeAttachments(current, [
      { name: '/etc/passwd', content: 'x' },
      { name: '', content: 'x' },
      { name: 'ok.md', content: 'y'.repeat(400_000) },
    ]);
    expect(merged.map((f) => f.path)).toEqual(['ok.md']);
    expect(merged[0].content.length).toBe(300_000);
  });
});

describe('applyUpdatedFiles', () => {
  it('derives language from the path, ignoring untrusted model labels', () => {
    const result = applyUpdatedFiles([], [
      { path: 'app.ts', content: 'const a = 1;', language: 'markdown' as never },
    ]);
    expect(result[0].language).toBe('typescript');
  });

  it('updates existing files in place and appends new ones', () => {
    const current = [file('index.html', 'v1')];
    const result = applyUpdatedFiles(current, [
      { path: 'index.html', content: 'v2' },
      { path: 'styles.css', content: 'body{}' },
    ]);
    expect(result).toHaveLength(2);
    expect(result[0].content).toBe('v2');
    expect(result[1].path).toBe('styles.css');
  });

  it('drops malformed entries safely', () => {
    const result = applyUpdatedFiles([], [
      // @ts-expect-error testing untrusted input
      { path: 42, content: 'x' },
      { path: 'bad\0name.md', content: 'x' },
      // @ts-expect-error testing untrusted input
      null,
      { path: 'good.md', content: 'ok' },
    ]);
    expect(result.map((f) => f.path)).toEqual(['good.md']);
  });

  it('returns the same array when updates are empty or missing', () => {
    const current = [file('index.html')];
    expect(applyUpdatedFiles(current, [])).toBe(current);
    expect(applyUpdatedFiles(current, undefined)).toBe(current);
  });
});

describe('newId', () => {
  it('produces unique, prefixed ids', () => {
    const ids = new Set(Array.from({ length: 500 }, () => newId('msg')));
    expect(ids.size).toBe(500);
    for (const id of ids) expect(id.startsWith('msg-')).toBe(true);
  });
});