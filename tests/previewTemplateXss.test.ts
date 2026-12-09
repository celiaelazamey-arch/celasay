import { describe, it, expect } from 'vitest';
// @ts-expect-error jsdom is a devDependency without bundled type declarations.
import { JSDOM } from 'jsdom';
import { buildAnalyticsTemplates } from '@/lib/templates/analyticsDashboard';
import { buildKanbanTemplates } from '@/lib/templates/kanbanBoard';
import { bundlePreviewHtml } from '@/lib/previewBundle';
import { buildZipArchive } from '@/lib/zipExport';
import type { WorkspaceFile } from '@/types/arena';

const payloads = [
  '<img src=x onerror="alert(1)">',
  '</title><script>alert(1)</script>',
  'مهمة عربية <b>عاجلة</b> & اختبار',
];

function workspace(path: string, content: string): WorkspaceFile {
  return {
    path,
    content,
    originalContent: '',
    language: path.endsWith('.js') ? 'javascript' : 'html',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function exportedFile(archive: Uint8Array, target: string): string {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const decoder = new TextDecoder();
  let offset = 0;

  while (offset + 30 <= archive.length && view.getUint32(offset, true) === 0x04034b50) {
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const dataOffset = offset + 30 + nameLength + extraLength;
    const name = decoder.decode(archive.subarray(offset + 30, offset + 30 + nameLength));
    if (name === target) return decoder.decode(archive.subarray(dataOffset, dataOffset + size));
    offset = dataOffset + size;
  }

  throw new Error(`Exported ZIP is missing ${target}`);
}

function documents(html: string, js: string) {
  const files = [workspace('index.html', html), workspace('app.js', js)];
  const archive = buildZipArchive(files);
  return [
    { html, js },
    { html: bundlePreviewHtml(files), js },
    { html: exportedFile(archive, 'index.html'), js: exportedFile(archive, 'app.js') },
  ];
}

describe('untrusted preview template text', () => {
  for (const payload of payloads) {
    it(`renders dashboard input as text in generated and bundled HTML: ${payload}`, () => {
      const { html, js } = buildAnalyticsTemplates(payload);
      for (const { html: source } of documents(html, js)) {
        const dom = new JSDOM(source);
        const label = dom.window.document.querySelector('.top span');
        expect(label?.textContent).toBe(`تحديث فوري · ${payload}`);
        expect(label?.querySelector('img, script, b')).toBeNull();
        // A breakout must not introduce a script anywhere in the body.
        expect(dom.window.document.querySelectorAll('body script').length).toBe(1);
        dom.window.close();
      }
    });

    it(`renders Kanban titles as text, including in exported files: ${payload}`, () => {
      const { html, js } = buildKanbanTemplates();
      for (const source of documents(html, js)) {
        const dom = new JSDOM(source.html, { runScripts: 'outside-only' });
        // Run the actual generated or exported app.js, not an implementation of its renderer.
        dom.window.eval(source.js);
        const document = dom.window.document;
        const input = document.querySelector<HTMLInputElement>('#taskTitle')!;
        input.value = payload;
        document.querySelector<HTMLFormElement>('#taskForm')!.dispatchEvent(
          new dom.window.Event('submit', { bubbles: true, cancelable: true }),
        );
        const title = document.querySelector('#colsRoot .card strong');
        expect(title?.textContent).toBe(payload);
        expect(title?.querySelector('img, script, b')).toBeNull();
        dom.window.close();
      }
    });
  }
});
