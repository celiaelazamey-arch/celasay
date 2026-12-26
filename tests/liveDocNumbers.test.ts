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
    const protectedCount = gated.filter((f) => read(f).includes('requireUser')).length;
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

/**
 * كل اسم متغيّر بيئة مكتوب بين ظفرين في جدول W1 يجب أن يكون مقروءًا فعلًا في `src/`.
 *
 * السبب measured, not theoretical: نسخة 2026-12-26 من الخطة كانت تكتب «`PLAN_CARD`» و«مفتاح
 * ECDSA يقرأه `liveLeaderboard.ts`»، وكلاهما غير موجود في الشيفرة (`CELASAY_PLAN_CARD=on` في
 * `src/app/api/health/route.ts:227`، و`BATTLE_VOTE_SECRET` ≥32 حرفًا في `src/lib/battleReceipt.ts:24`).
 * لو تُركا، لتعب المالك في إعدادات لا يقرؤها أحد قبل أن يكتشف أن العلامة ما تزال `false`.
 */
function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walkFiles(full));
    else if (/\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

function srcEnvNames(): Set<string> {
  const names = new Set<string>();
  for (const file of walkFiles('src')) {
    // `process.env.X` و`env.X` (حقن بيئة، مثل `src/lib/pcp/grants.ts:72`) كلاهما قراءة فعلية.
    for (const m of readFileSync(file, 'utf8').matchAll(/\benv\.([A-Z0-9_]{3,})/g)) {
      names.add(m[1]);
    }
  }
  return names;
}

/** أقنعة مثل `NOTION_*` ليست أسماء متغيّرات؛ لا تُفحص. */
/** يلتقط `NAME` و`NAME=value` معًا: القيمة مسموحة في المستند، والاسم هو ما يُفحص. */
function envTokens(text: string): string[] {
  return [...new Set(
    [...text.matchAll(/`([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)(?:=[^`]*)?`/g)].map((m) => m[1]),
  )];
}

function envViolations(text: string, known: Set<string>): string[] {
  return envTokens(text).filter((t) => !known.has(t));
}

describe('W1 production env names in the closure plan exist in the code', () => {
  const doc = read('docs/PRODUCTION-CLOSURE-PLAN-2026-12-26-AR.md');
  const start = doc.indexOf('### W1');
  const end = doc.indexOf('### W2', start);
  const w1 = start >= 0 && end > start ? doc.slice(start, end) : '';

  it('جدول W1 موجود ويقدم الأسماء الحاكمة (لا يتقلّص بصمت)', () => {
    expect(w1, 'W1 section must exist').toBeTruthy();
    const named = envTokens(w1);
    expect(named.length, `أسماء مقروءة: ${named.join(', ')}`).toBeGreaterThanOrEqual(3);
    for (const required of ['BATTLE_VOTE_SECRET', 'CELASAY_PLAN_CARD', 'PCP_ENABLED']) {
      expect(named, `W1 فقد الاسم الحاكم ${required}`).toContain(required);
    }
  });

  it('كل اسم بيئة في W1 يُقرأ فعلًا في src/ (process.env.<NAME>)', () => {
    const known = srcEnvNames();
    expect(known.size, 'src/ must expose env reads to compare against').toBeGreaterThan(20);
    const bad = envViolations(w1, known);
    expect(bad, `أسماء في الخطة لا تقرأها الشيفرة: ${bad.join(', ')}`).toEqual([]);
  });

  it('الحارس يسقط عمديًا على الاسم الذي كان مكتوبًا في الخطة قبل التصحيح', () => {
    // `PLAN_CARD` هو الاسم الخاطئ الذي نُشر فعلاً على main؛ لو مرّ هنا فالحارس زينة.
    const known = srcEnvNames();
    expect(envViolations('تفعيل `PLAN_CARD` بعد المراجعة', known)).toEqual(['PLAN_CARD']);
    expect(envViolations('تفعيل `CELASAY_PLAN_CARD=on`', known)).toEqual([]);
  });

  it('الأقنعة لا تُحسب أسماءً، والرموز الصغيرة لا تُلتقط', () => {
    expect(envTokens('مفاتيح `NOTION_*` و`LINEAR_*` في `Production` مع `on`')).toEqual([]);
  });
});
