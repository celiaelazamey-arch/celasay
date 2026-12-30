import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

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

/**
 * تصحيحات قياس 2026-12-07 الأربعة (docs/STATUS-REPORT-AR.md) — ما زال مفتوحاً
 * منها ما يلي، أُغلق بالحارس هنا لا بوعود النصوص:
 *  1) منحة EXECUTE الزائدة: مغلقة بحريًا في الترحيلات، لكن نص قائمة المراجعة
 *     المولّدة ظل يدّعي أن المنحة مفتوحة وأن سحبها «ترحيل قادم» — القاتل
 *     الصامت المعاكس. الحارس: صف الذاكرة الدلالية يستشهد بترحيل السحب.
 *  2) عبارة «يصرّف الطابور حياً»: كانت في ذيل القائمة المولّدة بلا دليل حي.
 *     الحارس: الترويسة لا تحمل الفرع المثبّت يدويًا القديم (arena/541e39a1)
 *     — التاريخ والفرع يُقرآن وقت التوليد الآن — والذيل لا يدّعي تصريفًا حيّا
 *     بلا قيد («لا يُثبَت من المستودع»).
 *  3) أعداد الاختبارات/المسارات المنسوخة في القائمة المولّدة (1727 في 137،
 *     33/33): تُحسب من الشجرة وقت التوليد وبنفس منهجية readinessScore.
 *     الحارس يعيد حسابها من القرص ويطابق النص المنشور.
 *  4) ملاحظة التسجيل الذاتي في README: كانت تصف الإنتاج بأنه مفتوح افتراضيًا
 *     بينما الحيّ `disable_signup=true` (مقيس 2026-12-19). الحارس: لا تعود
 *     الصيغة القديمة، وتُذكر حالة الإنتاج الحقيقية.
 */
describe('status-report corrections of 2026-12-07 stay corrected', () => {
  const walk = (dir: string, pred: (name: string) => boolean, acc: string[] = []): string[] => {
    for (const name of readdirSync(join(dir))) {
      if (name.startsWith('.')) continue;
      const rel = join(dir, name);
      if (statSync(rel).isDirectory()) walk(rel, pred, acc);
      else if (pred(name)) acc.push(rel);
    }
    return acc;
  };

  it('the generated review header carries no hand-pinned stale branch', () => {
    const doc = read('docs/AGENT-SYSTEM-REVIEW-2027.md');
    expect(doc).not.toContain('arena/541e39a1-celasay');
    expect(doc).toMatch(/بتاريخ \*\*\d{4}-\d{2}-\d{2}\*\*/);
  });

  it('the semantic-memory row cites the EXECUTE-revoke migration, not «سحبها ترحيل قادم»', () => {
    const doc = read('docs/AGENT-SYSTEM-REVIEW-2027.md');
    const row = doc.split('\n').find((l) => l.includes('ذاكرة تخزين دلالية للاستجابات'));
    expect(row, 'semantic-memory row must exist').toBeTruthy();
    expect(row).toContain('20261213000000_function_public_execute.sql');
    expect(row).not.toContain('وسحبها ترحيل قادم');
  });

  it('the queue-drain footer never claims a live drain the tree cannot prove', () => {
    const doc = read('docs/AGENT-SYSTEM-REVIEW-2027.md');
    expect(doc).toContain('لا يُثبَت من المستودع');
    expect(doc).not.toMatch(/queue-drain\.yml` \(كل 10 دقائق، GitHub Actions لا Vercel Cron\) يصرّف الطابور حياً/);
  });

  it('route counts in the security row match a fresh walk of src/app/api', () => {
    const routeFiles = walk('src/app/api', (n) => n === 'route.ts');
    const gated = routeFiles.filter((f) => !f.includes(`${join('src', 'app', 'api', 'auth')}/`));
    // Wrapper-aware, mirroring readinessScore: a route behind the wired
    // `withApiGuard` pilot (src/lib/apiGuard.ts calls requireUser +
    // enforceRateLimit internally) counts as protected.
    const guardWired = (() => {
      try {
        const g = read(join('src', 'lib', 'apiGuard.ts'));
        return (
          g.includes('requireUser') &&
          g.includes('enforceRateLimit') &&
          g.includes('checkCookieSameOrigin') &&
          g.includes('x-request-id')
        );
      } catch {
        return false;
      }
    })();
    const protectedCount = gated.filter(
      (f) => read(f).includes('requireUser') || (guardWired && read(f).includes('withApiGuard'))
    ).length;
    const doc = read('docs/AGENT-SYSTEM-REVIEW-2027.md');
    const row = doc.split('\n').find((l) => l.includes('صلاحيات + موافقات بشرية + سجل تدقيق'));
    expect(row, 'security row must exist').toBeTruthy();
    expect(row).toContain(`${protectedCount}/${gated.length}`);
  });

  it('the test-file count in the evaluation row matches a fresh walk of tests/', () => {
    const testFiles = walk('tests', (n) => /\.test\.tsx?$/.test(n));
    const doc = read('docs/AGENT-SYSTEM-REVIEW-2027.md');
    const row = doc.split('\n').find((l) => l.includes('تقييم مستمر: اختبارات + مقاييس تكلفة وجودة'));
    expect(row, 'evaluation row must exist').toBeTruthy();
    expect(row).toContain(`في ${testFiles.length} ملف`);
  });

  it('README documents the production signup state, not the fresh-project default', () => {
    const readme = read('README.md');
    expect(readme).not.toContain('لجعل التطبيق خاصاً عطّل');
    expect(readme).toContain('disable_signup=true');
  });
});
