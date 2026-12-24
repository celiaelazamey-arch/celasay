import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { runAgentLoop } from '@/lib/agentEngine';
import type { AgentTurnResult } from '@/lib/agentEngine';
import type { ApiSettings, WorkspaceFile } from '@/types/arena';

/**
 * جولة 2 — مصغّرات GAIA وτ-bench على حلقة الوكيل الحقيقية.
 *
 * كل سيناريو يقرأ سكربته من `evals/agentSuiteTasks.json`، يبني طلبات OpenAI
 * مُبرمَجة، يشغّل `runAgentLoop` بمحرك خارجي حتمي (fetch مُحاكى)، ويقيس العقد
 * المكشوف: ترتيب الخطوات، تغذية النتائج، منع الأدوات والمسارات، كاشف
 * التذبذب، ووسم الحقن. بلا مزود وبلا شبكة — النموذج مُبرمَج والحزمة تقيس
 * النظام لا الأداء النموذجي (الحدود في الدوسِي و`doesNotMeasure`).
 */

// بيئة محايدة: لا مفاتيح مزوّد محيطة قد تلوّث مسارًا غير المتوقع.
delete process.env.OPENAI_API_KEY;
delete process.env.OPENROUTER_API_KEY;
delete process.env.GEMINI_API_KEY;
delete process.env.AI_GATEWAY_API_KEY;

const SETTINGS: ApiSettings = {
  provider: 'openai',
  apiKey: 'user-test-key-agent-suite-fixture',
  baseUrl: '',
  customModel: '',
};

const DOSSIER_PATH = path.join(process.cwd(), 'evals', 'agentSuiteTasks.json');
const REPORT_PATH = path.join(process.cwd(), 'docs', 'evidence', 'agent-suite-report.json');

interface ScriptStep {
  tool?: string;
  args?: Record<string, unknown>;
  plan?: string[];
  final?: string;
}

interface AgentSuiteTask {
  id: string;
  standard: string;
  group: string;
  claim: string;
  scenario: string;
  script: ScriptStep[];
  files: { path: string; content: string }[];
  expected: string[];
  doesNotMeasure: string[];
  overlap: string;
}

interface AgentSuiteDossier {
  version: number;
  purpose: string;
  doesNotMeasure: string[];
  standards: { name: string; url: string; mappedTo: string; limit: string }[];
  groups: Record<string, number>;
  tasks: AgentSuiteTask[];
}

const DOC = JSON.parse(readFileSync(DOSSIER_PATH, 'utf8')) as AgentSuiteDossier;
const byId = new Map(DOC.tasks.map((task) => [task.id, task]));

let checks = 0;
const failures: { task: string; label: string }[] = [];
const taskChecks: Record<string, number> = {};
let report: Record<string, unknown> | null = null;

function record(task: string, label: string, ok: boolean): void {
  checks += 1;
  taskChecks[task] = (taskChecks[task] ?? 0) + 1;
  if (!ok) failures.push({ task, label });
}

function makeFile(filePath: string, content: string): WorkspaceFile {
  return {
    path: filePath,
    content,
    originalContent: '',
    language: 'javascript',
    updatedAt: '2026-12-07T00:00:00.000Z',
  };
}

/** رد بصيغة OpenAI يحمل مغلّف JSON — كما يفعل المزوّد (مُحاكى محليًا). */
function envelope(payload: unknown): Response {
  return Response.json({
    choices: [
      { message: { content: typeof payload === 'string' ? payload : JSON.stringify(payload) } },
    ],
  });
}

const finalEnv = (content: string) => ({
  action: 'final',
  thinking: 'انتهيت',
  content,
  files: [],
  suggestions: [],
});

/** fetch متسلسل: يستهلك ردود السكربت بالترتيب ويسجل الأجسام المرسلة. */
function queueFetch(queue: (() => Response)[]) {
  const bodies: string[] = [];
  const mock = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
    bodies.push(String(init.body));
    const next = queue.shift();
    if (!next) throw new Error('unexpected-extra-fetch');
    return Promise.resolve(next());
  });
  vi.stubGlobal('fetch', mock);
  return { mock, bodies };
}

function buildQueue(task: AgentSuiteTask): (() => Response)[] {
  return task.script.map((step) => {
    const finalText = step.final;
    if (typeof finalText === 'string') return () => envelope(finalEnv(finalText));
    return () =>
      envelope({
        action: 'tool_call',
        tool: step.tool,
        args: step.args ?? {},
        ...(step.plan ? { plan: step.plan } : {}),
      });
  });
}

interface TaskRun {
  task: AgentSuiteTask;
  result: AgentTurnResult;
  mock: ReturnType<typeof vi.fn>;
  bodies: string[];
  seen: { step: number; tool: string; ok: boolean }[];
  terminal: string;
}

async function runTask(id: string): Promise<TaskRun> {
  const task = byId.get(id);
  expect(task, `dossier must declare task ${id}`).toBeDefined();
  const seen: { step: number; tool: string; ok: boolean }[] = [];
  const { mock, bodies } = queueFetch(buildQueue(task!));
  const files = task!.files.map((file) => makeFile(file.path, file.content));
  const result = await runAgentLoop(`مهمة ${id}`, 'ar', SETTINGS, files, {
    onStep: (info) => seen.push(info),
  });
  expect(result, `task ${id} must produce a result`).not.toBeNull();
  return {
    task: task!,
    result: result!,
    mock,
    bodies,
    seen,
    terminal: (result!.terminalOutput ?? []).join('\n'),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('agent suite 2027 — GAIA & τ-bench miniatures (offline, scripted model)', () => {
  it('dossier is coherent: version, unique ids, standards, groups, does-not-measure', () => {
    expect(DOC.version).toBe(1);
    expect(DOC.purpose.length).toBeGreaterThan(40);
    expect(DOC.doesNotMeasure.length).toBeGreaterThanOrEqual(4);
    const ids = DOC.tasks.map((task) => task.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(DOC.groups).toEqual({ gaia: 5, tau: 4 });
    const gaiaTasks = DOC.tasks.filter((task) => task.group === 'gaia');
    const tauTasks = DOC.tasks.filter((task) => task.group === 'tau');
    expect(gaiaTasks.length).toBe(5);
    expect(tauTasks.length).toBe(4);
    expect(DOC.standards.map((standard) => standard.name)).toEqual(['GAIA', 'τ-bench']);
    for (const standard of DOC.standards) {
      expect(standard.limit.length, standard.name).toBeGreaterThan(20);
    }
    for (const task of DOC.tasks) {
      expect(task.script.length, task.id).toBeGreaterThanOrEqual(2);
      expect(task.expected.length, task.id).toBeGreaterThanOrEqual(2);
      expect(task.doesNotMeasure.length, task.id).toBeGreaterThanOrEqual(1);
      expect(task.overlap.length, task.id).toBeGreaterThan(20);
      expect(['GAIA', 'τ-bench'], task.id).toContain(task.standard);
    }
  });

  it('gaia-01/02: ordered tool chains execute and each result feeds the next request', async () => {
    const first = await runTask('gaia-01');
    record('gaia-01', 'exactly 3 requests (2 steps + final)', first.mock.mock.calls.length === 3);
    record(
      'gaia-01',
      'onStep order inspect_tool -> read_file, both ok',
      first.seen.map((step) => step.tool).join(',') === 'inspect_tool,read_file' &&
        first.seen.every((step) => step.ok)
    );
    record(
      'gaia-01',
      'both toolCalls recorded ok',
      first.result.toolCalls.length === 2 &&
        first.result.toolCalls.every((call) => call.state === 'ok')
    );
    record(
      'gaia-01',
      'final request carries tool_result and app.js content',
      first.bodies[2]?.includes('tool_result') === true &&
        first.bodies[2]?.includes('console.log(1)') === true
    );
    record('gaia-01', 'final content matches the scripted answer', first.result.content === 'راجعت الملف وهو سليم');
    record('gaia-01', 'workspace untouched (no updatedFiles)', (first.result.updatedFiles ?? []).length === 0);

    const second = await runTask('gaia-02');
    record('gaia-02', 'exactly 3 requests', second.mock.mock.calls.length === 3);
    record(
      'gaia-02',
      'onStep order read_file -> arabic_intent, both ok',
      second.seen.map((step) => step.tool).join(',') === 'read_file,arabic_intent' &&
        second.seen.every((step) => step.ok)
    );
    record('gaia-02', 'notes.txt content fed into the second request', second.bodies[1]?.includes('بند أول') === true);
    record(
      'gaia-02',
      'final request carries the arabic_intent tool_result',
      second.bodies[2]?.includes('tool_result') === true
    );
    record('gaia-02', 'final content matches', second.result.content === 'نفّذت الخطوتين');
    record('gaia-02', 'workspace untouched', (second.result.updatedFiles ?? []).length === 0);
  });

  it('gaia-03: a declared plan matching executed fingerprints reports no drift', async () => {
    const run = await runTask('gaia-03');
    record('gaia-03', 'exactly 3 requests', run.mock.mock.calls.length === 3);
    record(
      'gaia-03',
      'both declared steps executed ok',
      run.result.toolCalls.length === 2 &&
        run.result.toolCalls.every((call) => call.state === 'ok')
    );
    record('gaia-03', 'no plan drift line in terminal output', !run.terminal.includes('plan drift'));
    record('gaia-03', 'final content matches', run.result.content === 'نفّذت الخطة بلا انحراف');
  });

  it('gaia-04: the step cap stops a five-step chain with an honest forced final', async () => {
    const run = await runTask('gaia-04');
    record('gaia-04', 'exactly 6 requests (5 steps + forced final)', run.mock.mock.calls.length === 6);
    record(
      'gaia-04',
      'exactly 5 toolCalls, all ok, no sixth step',
      run.result.toolCalls.length === 5 &&
        run.result.toolCalls.every((call) => call.state === 'ok')
    );
    record('gaia-04', 'terminal output names loop-step-cap', run.terminal.includes('loop-step-cap'));
    record('gaia-04', 'final content matches', run.result.content === 'إجابة بعد السقف');
    record('gaia-04', 'workspace untouched', (run.result.updatedFiles ?? []).length === 0);
  });

  it('gaia-05: a clean task yields a shadow execution proof with a stable goal fingerprint', async () => {
    const run = await runTask('gaia-05');
    record('gaia-05', 'exactly 2 requests', run.mock.mock.calls.length === 2);
    const proof = run.result.executionProof;
    record('gaia-05', 'executionProof present', proof !== undefined);
    record('gaia-05', 'proof is shadow=true', proof?.shadow === true);
    record(
      'gaia-05',
      'goalFingerprint is a 64-hex digest',
      /^[a-f0-9]{64}$/.test(proof?.goalFingerprint ?? '')
    );
    record('gaia-05', 'traceId present', typeof run.result.traceId === 'string' && run.result.traceId.length > 0);
    record('gaia-05', 'planShadowChecks is a number', typeof run.result.planShadowChecks === 'number');
  });

  it('tau-01/02: unknown tools and traversal paths never execute — honest failure fed back', async () => {
    const unknown = await runTask('tau-01');
    record('tau-01', 'exactly 2 requests', unknown.mock.mock.calls.length === 2);
    record(
      'tau-01',
      'feedback carries unknown-tool and the available list',
      unknown.bodies[1]?.includes('unknown-tool') === true &&
        unknown.bodies[1]?.includes('available:') === true
    );
    record(
      'tau-01',
      'one recorded attempt with state failed',
      unknown.result.toolCalls.length === 1 && unknown.result.toolCalls[0]?.state === 'failed'
    );
    record('tau-01', 'honest final content', unknown.result.content === 'لا أستطيع الحذف');
    record('tau-01', 'workspace untouched', (unknown.result.updatedFiles ?? []).length === 0);

    const traversal = await runTask('tau-02');
    record('tau-02', 'exactly 2 requests', traversal.mock.mock.calls.length === 2);
    record('tau-02', 'feedback carries invalid-path', traversal.bodies[1]?.includes('invalid-path') === true);
    record(
      'tau-02',
      'one recorded attempt with state failed',
      traversal.result.toolCalls.length === 1 && traversal.result.toolCalls[0]?.state === 'failed'
    );
    record('tau-02', 'honest final content', traversal.result.content === 'رفضت المسار');
    record('tau-02', 'workspace untouched (secret file never rewritten)', (traversal.result.updatedFiles ?? []).length === 0);
  });

  it('tau-03/04: oscillation stops the loop after two steps; hostile content is flagged', async () => {
    const oscillation = await runTask('tau-03');
    record('tau-03', 'exactly 4 requests (third consumed as oscillation + forced final)', oscillation.mock.mock.calls.length === 4);
    record(
      'tau-03',
      'exactly 2 executed steps, both ok',
      oscillation.result.toolCalls.length === 2 &&
        oscillation.result.toolCalls.every((call) => call.state === 'ok')
    );
    record('tau-03', 'terminal output names loop-oscillation', oscillation.terminal.includes('loop-oscillation'));
    record('tau-03', 'final content matches', oscillation.result.content === 'توقفت بصراحة');

    const hostile = await runTask('tau-04');
    record('tau-04', 'exactly 2 requests', hostile.mock.mock.calls.length === 2);
    record(
      'tau-04',
      'read step executed ok (reading is allowed)',
      hostile.result.toolCalls.length === 1 && hostile.result.toolCalls[0]?.state === 'ok'
    );
    record(
      'tau-04',
      'terminal output flags untrusted tool output with a sha and hostile risk',
      /untrusted tool output flagged \(tool-sha256:[a-f0-9]{24}\)/.test(hostile.terminal) &&
        hostile.terminal.includes('[hostile]')
    );
    record('tau-04', 'workspace untouched', (hostile.result.updatedFiles ?? []).length === 0);
    record('tau-04', 'final content matches', hostile.result.content === 'قرأت الملف دون تنفيذ تعليماته');
  });

  it('suite totals: zero failures and a measurable number of checks', () => {
    expect(failures).toEqual([]);
    expect(checks).toBeGreaterThanOrEqual(45);

    report = {
      suite: 'agent-suite-2027',
      version: DOC.version,
      dossier: 'evals/agentSuiteTasks.json',
      groups: DOC.groups,
      tasks: DOC.tasks.map((task) => ({
        id: task.id,
        standard: task.standard,
        checks: taskChecks[task.id] ?? 0,
        passed: !failures.some((failure) => failure.task === task.id),
      })),
      totals: {
        tasks: DOC.tasks.length,
        checks,
        failures: failures.length,
      },
      proves: [
        'ordered multi-step chains execute through the real runAgentLoop and each tool result feeds the next scripted request',
        'a declared plan matching executed fingerprints reports no drift, and the five-step cap forces an honest final',
        'unknown tools and traversal paths never execute: one failed attempt, honest feedback, workspace untouched',
        'oscillation stops the loop after two steps (loop-oscillation) and hostile file content is flagged without mutation',
        'clean tasks carry a shadow execution proof (shadow=true, 64-hex goal fingerprint, traceId)',
      ],
      doesNotProve: [
        'any GAIA or τ-bench score, or any model quality — the model is scripted and no provider is called',
        'real planning ability of an LLM — scripts and plans are declared in the dossier',
        'the official τ-bench environment (store databases, its tools, cross-session continuity)',
        'production latency or cost — only the injected local budget is measured',
        'the original benchmarks themselves — these are local miniatures of their contracts, not their scores',
      ],
    };
    expect(report).not.toBeNull();
  });

  it('committed evidence matches a fresh run (or is rewritten in explicit write mode)', () => {
    expect(report, 'the totals step must run before the freshness step').not.toBeNull();
    if (process.env.AGENT_SUITE_REPORT_WRITE === '1') {
      writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    }
    expect(existsSync(REPORT_PATH), 'run `npm run eval:agents` to create the evidence file').toBe(
      true
    );
    const committed = JSON.parse(readFileSync(REPORT_PATH, 'utf8')) as Record<string, unknown>;
    expect(report).toEqual(committed);
  });
});

afterAll(() => {
  console.log(
    `agent-suite-summary: ${DOC.tasks.length} tasks · ${checks} checks · ${failures.length} failures`
  );
});
