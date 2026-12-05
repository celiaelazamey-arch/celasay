import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * P3-c regression guard: every `window` message listener that drives the live
 * preview must verify BOTH `ev.origin === window.location.origin` AND the
 * concrete `ev.source` (the preview iframe's `contentWindow` / `window.parent`)
 * before acting on a message. Both checks exist in the code today; this test
 * locks them against accidental removal in future refactors.
 */
describe('postMessage guard rails (P3-c)', () => {
  const cases = [
    {
      file: 'src/components/WorkspaceStudio.tsx',
      sourceCheck: 'ev.source === previewIframeRef.current?.contentWindow',
    },
    {
      file: 'src/app/preview-tab/page.tsx',
      sourceCheck: 'ev.source === window.parent',
    },
  ];

  for (const c of cases) {
    it(`${c.file} enforces origin + source checks`, () => {
      const src = readFileSync(c.file, 'utf8');
      expect(src).toContain('ev.origin === window.location.origin');
      expect(src).toContain(c.sourceCheck);
    });
  }
});
