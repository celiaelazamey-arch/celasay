import { afterAll, describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  detectIntent,
  runBuiltinAgent,
  safeParseModelOutput,
  verifyGeneratedFiles,
} from '../src/lib/agentEngine';

/**
 * تقييم حتمي (offline eval) لمخرجات الوكيل — 24 مهمة في `evals/agentTasks.json`.
 *
 * ما يقيسه: عقد المحرك التجريبي المدمج (ملفات صالحة، مسارات فريدة، صدق التسمية)،
 * وعقد مُنقّي مخرجات النموذج (منع اجتياز المسارات، رصد الأصول الخارجية، JSON معطوب).
 * ما لا يقيسه: جودة أي نموذج LLM — لا يُستدعى نموذج ولا تُقرأ مفاتيح، ولا شبكة.
 *
 * التشغيل: `npm test` (داخل البوابة)، أو `npm run eval:agent` لكتابة ملف الأدلة.
 */

const DOC = JSON.parse(
  readFileSync(new URL('../evals/agentTasks.json', import.meta.url), 'utf8')
) as {
  version: number;
  purpose: string;
  doesNotMeasure: string;
  tasks: EvalTask[];
};

type Lang = 'ar' | 'en';

interface EvalTask {
  id: string;
  kind: 'builtin' | 'sanitize';
  prompt?: string;
  lang?: Lang;
  mode?: 'agent' | 'battle';
  raw?: string;
  expect: {
    intent?: string;
    files?: string[];
    rtl?: boolean;
    battle?: boolean;
    invalidJson?: string[];
    external?: { path: string; urls: string[] }[];
    contentIncludes?: string;
  };
}

interface Failure {
  task: string;
  check: string;
  detail: string;
}

const failures: Failure[] = [];
let checks = 0;

function check(task: string, name: string, ok: boolean, detail = ''): void {
  checks += 1;
  if (!ok) failures.push({ task, check: name, detail });
}

const EXT_LANGUAGE: Record<string, string> = {
  html: 'html',
  css: 'css',
  js: 'javascript',
  json: 'json',
};

/** علامات الصدق المقبولة: كل رد محاكى يجب أن يعلن نفسه بأحد هذه الصيغ + ⚠️. */
const HONESTY_MARKERS = [
  'المحرك التجريبي',
  'بيانات تجريبية',
  'واجهة توضيحية',
  'وضع تجريبي',
  'built-in demo engine',
  'sample data',
  'illustrative UI',
  'Demo mode',
];

function evaluateBuiltin(task: EvalTask): void {
  const prompt = task.prompt ?? '';
  const lang: Lang = task.lang ?? 'ar';
  const result = runBuiltinAgent(prompt, lang, task.mode ?? 'agent', 'claude-sonnet-4-6', [
    'google_drive',
    'gmail',
  ]);

  if (task.expect.intent) {
    check(task.id, 'intent', detectIntent(prompt) === task.expect.intent, `got ${detectIntent(prompt)}`);
  }

  check(task.id, 'simulated-flag', result.simulated === true, 'response must declare simulation');
  check(task.id, 'content-length', result.content.trim().length >= 40, `len ${result.content.length}`);
  check(
    task.id,
    'honesty-marker',
    result.content.includes('⚠️') && HONESTY_MARKERS.some((m) => result.content.includes(m)),
    'missing ⚠️ or an accepted honesty phrase'
  );
  check(task.id, 'suggestions', result.suggestions.length >= 2, `got ${result.suggestions.length}`);
  check(task.id, 'model-label', result.modelLabel.trim().length > 0);

  const files = result.updatedFiles ?? [];
  check(task.id, 'files-present', files.length >= 3, `got ${files.length}`);

  const paths = files.map((f) => f.path);
  check(task.id, 'files-unique', new Set(paths).size === paths.length, paths.join(','));
  if (task.expect.files) {
    check(task.id, 'files-expected', JSON.stringify(paths) === JSON.stringify(task.expect.files), paths.join(','));
  }

  for (const file of files) {
    const ext = file.path.split('.').pop() ?? '';
    check(task.id, `language:${file.path}`, EXT_LANGUAGE[ext] === file.language, `${file.language} vs ${ext}`);
    check(task.id, `content:${file.path}`, file.content.trim().length > 40, `len ${file.content.length}`);
    if (file.language === 'html') {
      check(task.id, `doctype:${file.path}`, /<!DOCTYPE html>/i.test(file.content));
      check(task.id, `html-open:${file.path}`, /<html[\s>]/i.test(file.content));
      check(task.id, `html-close:${file.path}`, /<\/html>\s*$/i.test(file.content));
      if (task.expect.rtl) {
        check(task.id, `rtl:${file.path}`, /dir="rtl"/.test(file.content), 'html must be RTL');
      }
    }
  }

  const fileChecks = verifyGeneratedFiles(files);
  check(task.id, 'no-invalid-json', fileChecks.invalidJsonFiles.length === 0, fileChecks.invalidJsonFiles.join(','));
  check(
    task.id,
    'no-external-assets',
    fileChecks.externalAssetWarnings.length === 0,
    JSON.stringify(fileChecks.externalAssetWarnings)
  );

  check(task.id, 'tool-calls', result.toolCalls.length > 0);
  const toolIds = result.toolCalls.map((t) => t.id);
  check(task.id, 'tool-ids-unique', new Set(toolIds).size === toolIds.length, toolIds.join(','));
  for (const call of result.toolCalls) {
    check(task.id, `tool-title:${call.tool}`, call.title.trim().length > 0);
    check(task.id, `tool-status:${call.tool}`, call.status === 'completed', call.status);
    check(task.id, `tool-duration:${call.tool}`, Number.isFinite(call.durationMs) && call.durationMs > 0);
  }

  if (task.expect.battle) {
    const candidates = result.battleCandidates;
    check(task.id, 'battle-two-candidates', Array.isArray(candidates) && candidates.length === 2);
    if (candidates && candidates.length === 2) {
      check(task.id, 'battle-distinct-models', candidates[0].modelId !== candidates[1].modelId);
      for (const candidate of candidates) {
        check(task.id, `battle-content:${candidate.slot}`, candidate.content.trim().length >= 40);
        check(task.id, `battle-toolcalls:${candidate.slot}`, candidate.toolCalls.length > 0);
        check(task.id, `battle-provider:${candidate.slot}`, candidate.provider.trim().length > 0);
      }
      // الرد كله يجب أن يعلن أنه عرض تجريبي، لأن أسماء المرشحين مضلّلة بذاتها.
      check(task.id, 'battle-label-demo', /demo|تجريب/i.test(result.modelLabel), result.modelLabel);
    }
  }
}

function evaluateSanitize(task: EvalTask): void {
  const raw = task.raw ?? '';
  const first = safeParseModelOutput(raw);
  const second = safeParseModelOutput(raw);

  check(
    task.id,
    'deterministic',
    JSON.stringify(first) === JSON.stringify(second),
    'same input must give the same sanitised output'
  );

  const paths = first.files.map((f) => f.path);
  check(task.id, 'paths-expected', JSON.stringify(paths) === JSON.stringify(task.expect.files ?? []), paths.join(','));
  check(task.id, 'paths-unique', new Set(paths).size === paths.length, paths.join(','));
  for (const path of paths) {
    check(task.id, `path-safe:${path}`, !path.includes('..') && !path.startsWith('/'), path);
  }

  check(task.id, 'content-string', typeof first.content === 'string', typeof first.content);
  if (task.expect.contentIncludes) {
    check(task.id, 'content-includes', first.content.includes(task.expect.contentIncludes), first.content.slice(0, 40));
  }
  check(task.id, 'suggestions-array', Array.isArray(first.suggestions), typeof first.suggestions);

  const fileChecks = verifyGeneratedFiles(first.files);
  check(
    task.id,
    'invalid-json-expected',
    JSON.stringify(fileChecks.invalidJsonFiles) === JSON.stringify(task.expect.invalidJson ?? []),
    fileChecks.invalidJsonFiles.join(',')
  );

  const expectedExternal = task.expect.external ?? [];
  check(
    task.id,
    'external-assets-expected',
    fileChecks.externalAssetWarnings.length === expectedExternal.length &&
      expectedExternal.every((want) => {
        const got = fileChecks.externalAssetWarnings.find((w) => w.path === want.path);
        return got !== undefined && JSON.stringify(got.urls) === JSON.stringify(want.urls);
      }),
    JSON.stringify(fileChecks.externalAssetWarnings)
  );
}

const builtinTasks = DOC.tasks.filter((t) => t.kind === 'builtin');
const sanitizeTasks = DOC.tasks.filter((t) => t.kind === 'sanitize');
const taskChecks: Record<string, number> = {};

function runFamily(tasks: EvalTask[]): Failure[] {
  const before = failures.length;
  for (const task of tasks) {
    const start = checks;
    if (task.kind === 'builtin') evaluateBuiltin(task);
    else evaluateSanitize(task);
    taskChecks[task.id] = checks - start;
  }
  return failures.slice(before);
}

describe('agent eval (24 deterministic tasks, offline)', () => {
  it('built-in engine tasks satisfy the structural + honesty rubric', () => {
    const failed = runFamily(builtinTasks);
    expect(builtinTasks.length).toBe(16);
    expect(failed).toEqual([]);
  });

  it('model-output sanitiser tasks satisfy the safety rubric', () => {
    const failed = runFamily(sanitizeTasks);
    expect(sanitizeTasks.length).toBe(8);
    expect(failed).toEqual([]);
  });

  it('records the suite totals for the evidence file', () => {
    expect(DOC.version).toBe(1);
    expect(DOC.tasks.length).toBeGreaterThanOrEqual(20);
    expect(DOC.tasks.length).toBeLessThanOrEqual(30);
    expect(failures).toEqual([]);
    expect(checks).toBeGreaterThan(100);
  });
});

afterAll(() => {
  const report = {
    suite: 'agent-eval',
    version: DOC.version,
    tasks: DOC.tasks.map((task) => ({
      id: task.id,
      kind: task.kind,
      checks: taskChecks[task.id] ?? 0,
      passed: !failures.some((f) => f.task === task.id),
    })),
    totals: {
      tasks: DOC.tasks.length,
      checks,
      failures: failures.length,
    },
    proves: [
      'the built-in engine keeps its output contract: 3 files, valid languages, doctype, RTL, no external assets',
      'every simulated reply still declares itself (⚠️ + honesty phrase)',
      'the model-output sanitiser still rejects traversal paths, duplicates, invalid JSON files and flags external assets',
    ],
    doesNotProve: [
      'the quality of any external LLM answer — no model is called and no key is read',
      'behaviour on live provider payloads beyond these fixtures',
    ],
  };
  console.log(
    `eval-summary: ${report.totals.tasks} tasks · ${report.totals.checks} checks · ${failures.length} failures`
  );
  if (process.env.AGENT_EVAL_WRITE === '1') {
    writeFileSync(
      new URL('../docs/evidence/agent-eval.json', import.meta.url),
      `${JSON.stringify(report, null, 2)}\n`,
      'utf8'
    );
  }
});
