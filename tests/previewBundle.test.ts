import { describe, it, expect } from 'vitest';
import { bundlePreviewHtml } from '@/lib/previewBundle';
import { WorkspaceFile } from '@/types/arena';

function file(path: string, content: string): WorkspaceFile {
  return {
    path,
    content,
    originalContent: '',
    language: 'html',
    updatedAt: new Date().toISOString(),
  };
}

describe('bundlePreviewHtml', () => {
  it('returns a placeholder document when the workspace has no files', () => {
    const doc = bundlePreviewHtml([]);
    expect(doc).toContain('No HTML file in workspace');
  });

  it('inlines a CSS file linked under a non-default name (regression: theme.css)', () => {
    const files = [
      file(
        'index.html',
        '<html><head><link rel="stylesheet" href="theme.css"></head><body><p>hi</p></body></html>'
      ),
      file('theme.css', 'body{color:red}'),
    ];
    const doc = bundlePreviewHtml(files);
    expect(doc).toContain('<style>');
    expect(doc).toContain('body{color:red}');
    expect(doc).not.toContain('href="theme.css"');
    expect(doc).not.toContain('<link');
  });

  it('inlines ALL css/js files, not just the first of each kind', () => {
    const files = [
      file(
        'index.html',
        '<html><head><link href="a.css"><link href="b.css"></head><body><script src="x.js"></script><script src="y.js"></script></body></html>'
      ),
      file('a.css', '.a{color:blue}'),
      file('b.css', '.b{color:green}'),
      file('x.js', 'const x = 1;'),
      file('y.js', 'const y = 2;'),
    ];
    const doc = bundlePreviewHtml(files);
    expect(doc).toContain('.a{color:blue}');
    expect(doc).toContain('.b{color:green}');
    expect(doc).toContain('const x = 1;');
    expect(doc).toContain('const y = 2;');
    expect(doc.match(/<style>/g)?.length).toBe(2);
    expect(doc.match(/<script>/g)?.length).toBe(2);
  });

  it('escapes closing script tags inside inlined JS so the block cannot terminate early', () => {
    const files = [
      file('index.html', '<html><body></body></html>'),
      file('app.js', 'var s = "</script><b>x</b>";'),
    ];
    const doc = bundlePreviewHtml(files);
    // Only the generated closing tag remains a literal </script>.
    expect(doc.match(/<\/script>/g)?.length).toBe(1);
    expect(doc).toContain('<\\/script>');
  });

  it('preserves $-patterns inside file content verbatim (no String.replace corruption)', () => {
    const files = [
      file('index.html', '<html><head></head><body></body></html>'),
      file('theme.css', '.x{content:"$& $` $\'"}'),
    ];
    const doc = bundlePreviewHtml(files);
    expect(doc).toContain('.x{content:"$& $` $\'"}');
  });

  it('injects unmatched CSS/JS before </head> and </body> exactly once', () => {
    const files = [
      file('index.html', '<html><head><title>t</title></head><body><p>hi</p></body></html>'),
      file('styles.css', 'p{margin:0}'),
      file('app.js', 'console.log(1);'),
    ];
    const doc = bundlePreviewHtml(files);
    expect(doc).toContain('<style>');
    expect(doc.indexOf('<style>')).toBeLessThan(doc.indexOf('</head>'));
    expect(doc).toContain('console.log(1);');
    expect(doc.indexOf('console.log(1);')).toBeLessThan(doc.lastIndexOf('</body>'));
    // No duplicated injection.
    expect(doc.match(/p\{margin:0\}/g)?.length).toBe(1);
  });

  it('falls back to appending when the document has no closing head/body tags', () => {
    const files = [
      file('index.html', '<html><body><p>hi'),
      file('app.js', 'console.log(1);'),
    ];
    const doc = bundlePreviewHtml(files);
    expect(doc).toContain('console.log(1);');
  });
});