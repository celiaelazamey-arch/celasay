import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * Why this guard exists (2026-12-16, `docs/RABBANI-LAWS-CRITIQUE-AR.md` م٢):
 * a buyer-facing quick-start printed «المتوقع: 1594/1594 في 121 ملفاً» while
 * the tree ran 2858 tests in 197 files, and CONTRIBUTING.md told contributors
 * to expect 1888/1888. A correct run looked like a failure. The point is not
 * that every old number is wrong — it is that a live number had no date, no
 * type (مُنفَّذ / مُعلَن) and no single source, so right and stale numbers sat
 * side by side with nothing to tell them apart.
 *
 * Historical, dated reports are deliberately NOT in LIVE_DOCS: they are
 * snapshots, kept as written. Only documents a reader treats as current are
 * held to this contract.
 */
const read = (path: string) => readFileSync(path, 'utf8');

const LIVE_DOCS = [
  'CONTRIBUTING.md',
  'docs/CELA-CONNECTORS-ROADMAP-AR.md',
  'docs/ONE-PAGER.md',
  'docs/PR-CHECKLIST.md',
  'docs/compliance/README.md',
  'docs/connector-expansion-plan.md',
] as const;

/** Equal pairs such as `258/258` or `2858 / 2858`, never `401/503`. */
const EQUAL_PAIR = /\b(\d{3,5})\s*\/\s*\1\b/g;
const DATED_MEASUREMENT = /آخر قياس:\s*\d{4}-\d{2}-\d{2}/;

const quotedPairs = (doc: string): string[] =>
  [...doc.matchAll(EQUAL_PAIR)].map((match) => match[0]);

describe('live documents date their suite numbers (م٢)', () => {
  it('a quoted N/N carries a dated measurement line in the same file', () => {
    for (const path of LIVE_DOCS) {
      const doc = read(path);
      const pairs = quotedPairs(doc);
      if (pairs.length === 0) continue;
      expect(doc, `${path} quotes ${pairs.join(', ')} without «آخر قياس»`).toMatch(DATED_MEASUREMENT);
    }
  });

  it('the measurement line names the number type and one reproducible source', () => {
    for (const path of LIVE_DOCS) {
      const doc = read(path);
      if (quotedPairs(doc).length === 0) continue;
      expect(doc, `${path} must state the number type`).toMatch(/النوع:\s*\*{0,2}(مُنفَّذ|مُعلَن)/);
      expect(doc, `${path} must name the source command`).toMatch(/المصدر:\s*`[^`]+`/);
      expect(doc, `${path} must name a real command`).toMatch(/npm test|node tools\/readinessScore\.mjs/);
    }
  });

  it('no copy-paste command hardcodes an expected suite size', () => {
    for (const path of LIVE_DOCS) {
      const doc = read(path);
      expect(doc, `${path} still prints «المتوقع: N/N»`).not.toMatch(/المتوقع:\s*\d{3,5}\s*\/\s*\d{3,5}/);
      expect(doc, `${path} still hardcodes N/N inside a shell comment`).not.toMatch(
        /#\s*[^\n]*\b(\d{3,5})\s*\/\s*\1\b/
      );
    }
  });
});
