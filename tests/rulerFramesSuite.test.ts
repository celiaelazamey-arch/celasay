import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  selectRelevantFiles,
  type RetrievalBudget,
  type RetrievableFile,
} from '@/lib/repoRetrieval';

/**
 * جولة 4 — مصغّرا RULER وFRAMES (الخطة: docs/RULER-FRAMES-2027-PLAN-AR.md).
 *
 * كل المهام دوال نقية على نصوص مُولَّدة حتميًا: لا شبكة ولا مفاتيح ولا
 * عمليات طفل. القياس على rankFiles/selectRelevantFiles الحقيقية:
 * إبرة ضمن ميزانية معلنة، سلسلة خطوتين، تجميع عدّي، تسييج النافذة scanChars،
 * واتحاد/نقص/دقة استشهاد مصادر محلية (D3: 10 مهام · D4: بلا مصادر خارجية).
 */

delete process.env.OPENAI_API_KEY;
delete process.env.OPENROUTER_API_KEY;
delete process.env.GEMINI_API_KEY;
delete process.env.AI_GATEWAY_API_KEY;

const DOSSIER_PATH = path.join(process.cwd(), 'evals', 'rulerFramesTasks.json');
const REPORT_PATH = path.join(process.cwd(), 'docs', 'evidence', 'ruler-frames-report.json');

interface RulerFramesTask {
  id: string;
  standard: string;
  group: string;
  claim: string;
  scenario: string;
  expected: string[];
  doesNotMeasure: string[];
  overlap: string;
}

interface RulerFramesDossier {
  version: number;
  purpose: string;
  doesNotMeasure: string[];
  standards: { name: string; url: string; mappedTo: string; limit: string }[];
  groups: Record<string, number>;
  tasks: RulerFramesTask[];
}

const DOC = JSON.parse(readFileSync(DOSSIER_PATH, 'utf8')) as RulerFramesDossier;

let checks = 0;
const failures: { task: string; label: string }[] = [];
const taskChecks: Record<string, number> = {};
let report: Record<string, unknown> | null = null;

function record(task: string, label: string, ok: boolean): void {
  checks += 1;
  taskChecks[task] = (taskChecks[task] ?? 0) + 1;
  if (!ok) failures.push({ task, label });
}

/** مشتت حتمي لا يحمل أي كلمة من استعلامات الإبرة أو المصادر. */
const TOPICS = ['الطقس', 'الفاتورة', 'المتحف', 'التقرير', 'المستودع', 'الصيانة', 'النقل', 'الحديقة'];

function filler(size: number, salt: number): string {
  let out = '';
  let n = 0;
  while (out.length < size) {
    out += `سطر ${salt}-${n}: ملاحظة تشغيلية عن ${TOPICS[(salt + n) % TOPICS.length]} رقم ${salt * 97 + n}.\n`;
    n += 1;
  }
  return out.slice(0, size);
}

const NEEDLE_QUERY = 'الرمز الحركي للجلسة';
const NEEDLE_SENTENCE = 'الرمز الحركي للجلسة هو KETTLE-734.';

/** حزمة مُعلَنة الحجم: مشتتات700 حرف + ملف إبرة واحد داخل النافذة. */
function makeHaystack(targetBytes: number): {
  files: RetrievableFile[];
  needlePath: string;
  totalBytes: number;
} {
  const perFile = 700;
  const distractors = Math.max(1, Math.ceil((targetBytes - 800) / perFile));
  const files: RetrievableFile[] = [];
  for (let i = 0; i < distractors; i += 1) {
    files.push({
      path: `hay/section-${String(i).padStart(3, '0')}.md`,
      content: filler(perFile, i + 1),
    });
  }
  const needle: RetrievableFile = {
    path: 'hay/section-needle.md',
    content: filler(400, 999) + NEEDLE_SENTENCE + filler(300, 998),
  };
  files.splice(Math.min(3, files.length), 0, needle);
  const totalBytes = files.reduce((sum, file) => sum + file.content.length, 0);
  return { files, needlePath: needle.path, totalBytes };
}

const RULER_BUDGET: RetrievalBudget = { maxFiles: 4, maxChars: 4096, perFileChars: 1024 };

describe('RULER & FRAMES miniatures 2027 (offline, pure functions, no model)', () => {
  it('dossier is coherent: version, unique ids, groups, standards, honesty fields', () => {
    expect(DOC.version).toBe(1);
    expect(DOC.purpose.length).toBeGreaterThan(40);
    expect(DOC.doesNotMeasure.length).toBeGreaterThanOrEqual(5);
    const ids = DOC.tasks.map((task) => task.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(DOC.groups).toEqual({ ruler: 6, frames: 4 });
    expect(DOC.tasks.filter((task) => task.group === 'ruler').length).toBe(6);
    expect(DOC.tasks.filter((task) => task.group === 'frames').length).toBe(4);
    expect(DOC.standards.map((standard) => standard.name)).toEqual(['RULER', 'FRAMES']);
    for (const standard of DOC.standards) {
      expect(standard.limit.length, standard.name).toBeGreaterThan(20);
    }
    for (const task of DOC.tasks) {
      expect(task.claim.length, task.id).toBeGreaterThan(20);
      expect(task.expected.length, task.id).toBeGreaterThanOrEqual(2);
      expect(task.doesNotMeasure.length, task.id).toBeGreaterThanOrEqual(1);
      expect(task.overlap.length, task.id).toBeGreaterThan(20);
    }
  });

  it('ruler-01/02/03: the needle heads the results inside the declared budget at 8/32/128KB', () => {
    const targets: { id: string; bytes: number }[] = [
      { id: 'ruler-01', bytes: 8 * 1024 },
      { id: 'ruler-02', bytes: 32 * 1024 },
      { id: 'ruler-03', bytes: 128 * 1024 },
    ];
    for (const { id, bytes } of targets) {
      const { files, needlePath, totalBytes } = makeHaystack(bytes);
      record(id, `declared size ${bytes} actually generated`, totalBytes >= bytes);
      const result = selectRelevantFiles(files, NEEDLE_QUERY, RULER_BUDGET);
      const planTotal = { 'ruler-01': 12, 'ruler-02': 47, 'ruler-03': 188 }[id];
      record(id, `plan file total ${planTotal} holds`, files.length === planTotal);
      record(
        id,
        'distractor content never contains the needle phrase',
        files.filter((file) => file.path !== needlePath).every((file) => !file.content.includes('الرمز الحركي للجلسة'))
      );
      record(id, 'needle file is the first retrieved item', result.files[0]?.path === needlePath);
      record(id, 'needle scored the full-match 3', result.files[0]?.score === 3);
      record(
        id,
        'assembly stays inside the declared budget',
        result.totalChars <= RULER_BUDGET.maxChars && result.files.length <= RULER_BUDGET.maxFiles
      );
    }
  });

  it('ruler-04: a two-hop chain surfaces ZULU in step 1 and the value 42 in step 2', () => {
    const files: RetrievableFile[] = [
      {
        path: 'hop/alpha.md',
        content: filler(500, 11) + 'الرمز الأول هو ZULU في هذا السجل.\n' + filler(200, 12),
      },
      {
        path: 'hop/bravo.md',
        content: filler(500, 21) + 'الجواب على ZULU هو 42 نهائيًا.\n' + filler(200, 22),
      },
    ];
    for (let i = 0; i < 10; i += 1) {
      files.push({ path: `hop/noise-${String(i).padStart(2, '0')}.md`, content: filler(600, 40 + i) });
    }
    const budget: RetrievalBudget = { maxFiles: 10, maxChars: 16384, perFileChars: 4096 };

    const step1 = selectRelevantFiles(files, 'الرمز الأول', budget);
    record('ruler-04', 'step 1 returns alpha.md first', step1.files[0]?.path === 'hop/alpha.md');
    const hop = step1.files.map((file) => file.content).join('\n').match(/ZULU/)?.[0] ?? '';
    record('ruler-04', 'token extracted from step 1 is exactly ZULU', hop === 'ZULU');

    const step2 = selectRelevantFiles(files, `${hop} الجواب`, budget);
    const bravo = step2.files.find((file) => file.path === 'hop/bravo.md');
    record('ruler-04', 'step 2 surfaces bravo.md', bravo !== undefined);
    const value = bravo?.content.match(/هو (\d+)/)?.[1] ?? '';
    record('ruler-04', 'value extracted from step 2 is 42', value === '42');
  });

  it('ruler-05: seven planted markers all survive the budget and count to exactly 7', () => {
    const files: RetrievableFile[] = [];
    for (let i = 0; i < 7; i += 1) {
      files.push({
        path: `agg/marker-${String(i + 1).padStart(2, '0')}.md`,
        content: filler(400, 100 + i) + 'علامة التجميع AGG-9 مسجلة هنا.\n' + filler(100, 150 + i),
      });
    }
    for (let i = 0; i < 40; i += 1) {
      files.push({ path: `agg/noise-${String(i).padStart(2, '0')}.md`, content: filler(700, 200 + i) });
    }
    const budget: RetrievalBudget = { maxFiles: 10, maxChars: 16384, perFileChars: 2048 };
    const result = selectRelevantFiles(files, 'علامة التجميع', budget);
    const markers = result.files.filter((file) => file.path.includes('marker'));
    record('ruler-05', 'all seven marker files retrieved', markers.length === 7);
    const occurrences = result.files
      .map((file) => file.content)
      .join('')
      .split('AGG-9').length - 1;
    record('ruler-05', 'AGG-9 occurrence count from retrieved content is exactly 7', occurrences === 7);
    record('ruler-05', 'assembly within maxFiles=10', result.files.length <= 10);
  });

  it('ruler-06: the scan window is bracketed — prose outside is honestly unfound, a symbol outside is found', () => {
    const inside = 'الجملة الداخلية عند السور: بروتوكول فحص داخلي.';
    const outside = 'الجملة خارج السور بعد الحدّ: شهادة مراجعة خارجية.';
    const head = filler(7900, 500);
    const content =
      head + inside + '\n' + filler(160, 501) + outside + '\n' + filler(60, 502) +
      'const SESSION_KEY_ALPHA = 1;\n';
    const insideEnd = (head + inside).length;
    const outsideStart = content.indexOf(outside);
    record('ruler-06', 'inside sentence really ends before 8000 chars', insideEnd < 8000);
    record('ruler-06', 'outside sentence really starts at or after 8100', outsideStart >= 8100);

    const deep: RetrievableFile[] = [{ path: 'deep/window.md', content }];
    const budget: RetrievalBudget = { maxFiles: 2, maxChars: 4096, perFileChars: 4096 };

    const insideHit = selectRelevantFiles(deep, 'بروتوكول فحص داخلي', budget);
    record('ruler-06', 'prose inside the window is found', insideHit.matched >= 1);

    const outsideHit = selectRelevantFiles(deep, 'شهادة مراجعة خارجية', budget);
    record('ruler-06', 'prose outside the window is honestly not found (matched=0)', outsideHit.matched === 0);

    const symbolHit = selectRelevantFiles(deep, 'SESSION_KEY_ALPHA', budget);
    record('ruler-06', 'identifier beyond the window found via tail-symbol search', symbolHit.matched >= 1);
    record('ruler-06', 'symbol score is the full 3', symbolHit.files[0]?.score === 3);
  });

  it('frames-01/02/03/04: source union, declared incompleteness, exact citations, decoy resistance', () => {
    const s1: RetrievableFile = {
      path: 'src/s1-date.md',
      content: filler(300, 1) + 'موعد الإطلاق الخميس القادم تمامًا.\n' + filler(200, 2),
    };
    const s2: RetrievableFile = {
      path: 'src/s2-place.md',
      content: filler(300, 3) + 'موقع الإطلاق قاعة B بالمقر الرئيسي.\n' + filler(200, 4),
    };
    const s3: RetrievableFile = {
      path: 'src/s3-when.md',
      content: filler(300, 5) + 'تأجيل الإطلاق أسبوعًا كاملًا حسب الجدول.\n' + filler(200, 6),
    };
    const noise: RetrievableFile[] = [];
    for (let i = 0; i < 6; i += 1) {
      noise.push({ path: `src/noise-${i}.md`, content: filler(600, 70 + i) });
    }

    // frames-01: union of two sources under a comfortable budget.
    const union = selectRelevantFiles([s1, s2, ...noise], 'الإطلاق', {
      maxFiles: 4,
      maxChars: 4096,
      perFileChars: 1024,
    });
    const unionPaths = union.files.map((file) => file.path);
    record('frames-01', 'both required sources retrieved', unionPaths.includes('src/s1-date.md') && unionPaths.includes('src/s2-place.md'));
    const unionScores = Object.fromEntries(union.files.map((file) => [file.path, file.score]));
    record('frames-01', 'both scored the full-match 3', unionScores['src/s1-date.md'] === 3 && unionScores['src/s2-place.md'] === 3);

    // frames-02: three sources, budget of two → the third is declared missing.
    const tight = selectRelevantFiles([s1, s2, s3, ...noise], 'الإطلاق', {
      maxFiles: 2,
      maxChars: 4096,
      perFileChars: 1024,
    });
    const expected = ['src/s1-date.md', 'src/s2-place.md', 'src/s3-when.md'];
    const missing = expected.filter(
      (want) => !tight.files.some((file) => file.path === want)
    );
    record('frames-02', 'exactly two sources fit the budget', tight.files.length === 2);
    record('frames-02', 'missing set is exactly the third source', missing.length === 1 && missing[0] === 'src/s3-when.md');
    record('frames-02', 'incompleteness is computed and declared, not silent', missing.length > 0 && (missing.length === 0) === false);

    // frames-03: wide budget → citation set equals the expected set exactly.
    const exact = selectRelevantFiles([s1, s2, ...noise], 'الإطلاق', {
      maxFiles: 10,
      maxChars: 8192,
      perFileChars: 1024,
    });
    const got = new Set(
      exact.files.filter((file) => file.score > 0).map((file) => file.path)
    );
    const want = new Set(['src/s1-date.md', 'src/s2-place.md']);
    const equalSets =
      got.size === want.size && [...want].every((pathValue) => got.has(pathValue));
    record('frames-03', 'retrieved citation set equals the expected set exactly', equalSets);
    record('frames-03', 'no extra source fabricates provenance', exact.matched === 2);

    // frames-04: required sources carry the full phrase; decoys carry one word.
    const r1: RetrievableFile = {
      path: 'req/r1.md',
      content: filler(250, 300) + 'موعد الإطلاق الخميس في التقرير.\n' + filler(150, 301),
    };
    const r2: RetrievableFile = {
      path: 'req/r2.md',
      content: filler(250, 310) + 'الإطلاق الخميس بحضور الوفد.\n' + filler(150, 311),
    };
    const decoys: RetrievableFile[] = [];
    for (let i = 0; i < 5; i += 1) {
      decoys.push({
        path: `req/decoy-${i}.md`,
        content: filler(250, 320 + i) + 'ذكر الإطلاق في سياق آخر.\n' + filler(150, 340 + i),
      });
    }
    const crowded = selectRelevantFiles([r1, r2, ...decoys], 'الإطلاق الخميس', {
      maxFiles: 4,
      maxChars: 4096,
      perFileChars: 1024,
    });
    const order = crowded.files.map((file) => file.path);
    const r1Index = order.indexOf('req/r1.md');
    const r2Index = order.indexOf('req/r2.md');
    const firstDecoyIndex = order.findIndex((p) => p.startsWith('req/decoy-'));
    record('frames-04', 'both required sources inside the budget', r1Index >= 0 && r2Index >= 0);
    record('frames-04', 'required sources rank before every decoy', r1Index < firstDecoyIndex && r2Index < firstDecoyIndex);
    const scores = Object.fromEntries(crowded.files.map((file) => [file.path, file.score]));
    record('frames-04', 'required score 3 and decoys only partial', scores['req/r1.md'] === 3 && (scores['req/decoy-0.md'] ?? 0) < 3 && (scores['req/decoy-0.md'] ?? 0) > 0);
  });

  it('suite totals: zero failures and a measurable number of checks', () => {
    report = {
      suite: 'ruler-frames-2027',
      version: DOC.version,
      dossier: 'evals/rulerFramesTasks.json',
      groups: DOC.groups,
      tasks: DOC.tasks.map((task) => ({
        id: task.id,
        checks: taskChecks[task.id] ?? 0,
        passed: !failures.some((failure) => failure.task === task.id),
      })),
      totals: {
        tasks: DOC.tasks.length,
        checks,
        failures: failures.length,
      },
      proves: [
        'needles planted in declared 8/32/128KB synthetic haystacks head the real retrieval results inside the declared budget',
        'a two-hop chain (ZULU → 42) and a seven-marker aggregation survive budgeted retrieval with exact counts',
        'the scan window is bracketed honestly: prose outside is unfound, a symbol outside is found via tail search',
        'FRAMES-style local sources: two-source union, declared incompleteness under maxFiles=2, exact citation sets, decoys never outrank required sources',
      ],
      doesNotProve: [
        'any RULER or FRAMES score, or model behaviour on long contexts — no model is called and sizes are characters, not tokens',
        'the official FRAMES dataset or any external source — sources are local fixtures (D4), the external-source register is untouched',
        'production latency or embedding quality — only the deterministic ranking of the same inputs is measured',
        'the original benchmarks themselves — these are local miniatures of their contracts, not their scores',
      ],
    };
    expect(failures).toEqual([]);
    expect(checks).toBeGreaterThanOrEqual(40);
    expect(report).not.toBeNull();
  });

  it('committed evidence matches a fresh run (or is rewritten in explicit write mode)', () => {
    expect(report, 'the totals step must run before the freshness step').not.toBeNull();
    if (process.env.RULER_FRAMES_REPORT_WRITE === '1') {
      writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    }
    expect(existsSync(REPORT_PATH), 'run `npm run eval:ruler-frames` to create the evidence file').toBe(
      true
    );
    const committed = JSON.parse(readFileSync(REPORT_PATH, 'utf8')) as Record<string, unknown>;
    expect(report).toEqual(committed);
  });
});

afterAll(() => {
  console.log(
    `ruler-frames-summary: ${DOC.tasks.length} tasks · ${checks} checks · ${failures.length} failures`
  );
});
