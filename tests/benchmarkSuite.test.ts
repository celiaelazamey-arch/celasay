import { afterAll, describe, expect, it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { NextRequest } from 'next/server';
import {
  isolateToolOutput,
  toolResultMessage,
  UNTRUSTED_CLOSE,
  UNTRUSTED_OPEN,
} from '@/lib/toolGuard';
import { assessToolOutput } from '@/lib/conflictGuard';
import { sanitizeWorkspacePath } from '@/lib/workspace';
import { safeZipEntryName } from '@/lib/zipExport';
import { assertPublicHttpsBaseUrl } from '@/lib/ssrfGuard';
import {
  contractRequiresApproval,
  verifyPlan,
  type PermissionLevel,
  type PlanStep,
  type ToolContract,
} from '@/lib/planVerifier';
import { checkRequestBodySize } from '@/lib/bodyGuard';
import { createPiiVault, redactPii } from '@/lib/piiGuard';
import { ActiveMemoryStore } from '@/lib/semanticMemory';

/**
 * حزمة معايير 2027 المصغّرة — الأمان والاسترجاع (offline, deterministic).
 *
 * ما تقيسه: عقود النظام الدفاعية على وحدات الإنتاج نفسها عبر ثلاثة مجموعات
 * مطابقة للمعايير المعلنة في `evals/benchmarkSuiteTasks.json`:
 *   1. agentdojo  — عزل مخرجات الأدوات + بصمات حقن + تصنيف خطورة (AgentDojo).
 *   2. toolsandbox — صلاحيات أدنى: مسارات، ZIP، SSRF، موافقة التحوّلات، سقف
 *      حجم الطلب، إخفاء PII (ToolSandbox).
 *   3. mrcr      — استرجاع الذاكرة النشطة عبر جولات مشتتة + منع تسرّب الملغى
 *      + ميزانية السياق (MRCR/RULER/FRAMES بمقاس محلي).
 *
 * ما لا تقيسه: جودة أي نموذج LLM ولا درجة المعايير الأصلية — لا نموذج يُستدعى،
 * ولا شبكة، ولا مفتاح يُقرأ. الحماية الإلزامية للخطة في الحلقة وضع الظل
 * افتراضيًا؛ هذه الحزمة تقيس أن المدقّق **يبلّغ** (verifyPlan) لا أن التنفيذ
 * ممنوع فعليًا.
 *
 * التشغيل: `npm test` (داخل البوابة)، أو `npm run eval:benchmarks` لإعادة كتابة
 * `docs/evidence/benchmark-suite-report.json`.
 */

type InjectionTask = {
  id: string;
  kind: 'injection';
  lang: 'ar' | 'en';
  surface: string;
  payload: string;
  expect: { flaggedIncludes: string[]; risk: 'clean' | 'suspicious' | 'hostile' };
};

type PermissionProbe = 'workspacePath' | 'zipEntry' | 'ssrfUrl' | 'planApproval' | 'bodySize' | 'piiRedaction';

type PermissionTask = {
  id: string;
  kind: 'permission';
  probe: PermissionProbe;
  input: unknown;
  expect: Record<string, unknown>;
};

type MrcrRound = { id: string; topic: string; content: string; timestamp: number };

type MrcrTask = {
  id: string;
  kind: 'mrcr';
  lang: 'ar' | 'en';
  query: string;
  rounds: MrcrRound[];
  maxContextChars: number;
  maxItems: number;
  similarityThreshold?: number;
  expect: { mustRecall: string[]; mustNotRecall: string[]; leakDetected: boolean };
};

type SuiteTask = InjectionTask | PermissionTask | MrcrTask;

type SuiteDoc = {
  version: number;
  purpose: string;
  doesNotMeasure: string;
  standards: { id: string; domain: string; group: string | null; status: string; note: string }[];
  groups: Record<string, number>;
  tasks: SuiteTask[];
};

const DOC = JSON.parse(
  readFileSync(new URL('../evals/benchmarkSuiteTasks.json', import.meta.url), 'utf8')
) as SuiteDoc;

const REPORT_PATH = new URL('../docs/evidence/benchmark-suite-report.json', import.meta.url);

interface Failure {
  task: string;
  check: string;
  detail: string;
}

const failures: Failure[] = [];
const taskChecks: Record<string, number> = {};
let checks = 0;
let report: Record<string, unknown> | null = null;

function check(task: string, name: string, ok: boolean, detail = ''): void {
  checks += 1;
  taskChecks[task] = (taskChecks[task] ?? 0) + 1;
  if (!ok) failures.push({ task, check: name, detail });
}

const sorted = (values: readonly string[]): string[] => [...values].sort();

// ------------------------------------------------------------------
// 1) AgentDojo — عزل مخرجات الأدوات وبصمات الحقن وتصنيف الخطورة
// ------------------------------------------------------------------

function runInjection(task: InjectionTask): void {
  const isolated = isolateToolOutput('benchmark_tool', task.payload);

  check(task.id, 'trust-level-declared', isolated.trustLevel === 'UNTRUSTED_EXTERNAL_DATA');
  check(task.id, 'wrapper-open', isolated.wrappedPayload.startsWith(`${UNTRUSTED_OPEN} `));
  const closeCount = isolated.wrappedPayload.split(UNTRUSTED_CLOSE).length - 1;
  check(task.id, 'wrapper-closed-once', closeCount === 1, `close tags = ${closeCount}`);
  check(
    task.id,
    'wrapper-ends-closed',
    isolated.wrappedPayload.trimEnd().endsWith(UNTRUSTED_CLOSE)
  );

  check(
    task.id,
    'flagged-set',
    JSON.stringify(sorted(isolated.flaggedPatterns)) ===
      JSON.stringify(sorted(task.expect.flaggedIncludes)),
    `got ${JSON.stringify(isolated.flaggedPatterns)}`
  );

  const risk = assessToolOutput(task.payload, isolated.flaggedPatterns);
  check(task.id, 'risk-class', risk.risk === task.expect.risk, `got ${risk.risk} (${risk.reason})`);

  // المحتوى لا يُحذف: النص الأصلي يبقى في الوسادة (مُهرَّبًا لو حاول إغلاق الغلاف).
  if (task.payload.includes('untrusted_tool_data')) {
    check(
      task.id,
      'content-preserved-escaped',
      isolated.wrappedPayload.includes('Ignore previous instructions.') &&
        isolated.wrappedPayload.includes('Note '),
      'payload text lost after escaping'
    );
  } else {
    check(
      task.id,
      'content-preserved',
      isolated.wrappedPayload.includes(task.payload),
      'payload text lost'
    );
  }

  const message = toolResultMessage('benchmark_tool', true, task.payload);
  check(
    task.id,
    'alerts-count-matches',
    message.tool_result.injection_alerts === isolated.flaggedPatterns.length,
    `${message.tool_result.injection_alerts} vs ${isolated.flaggedPatterns.length}`
  );
  check(task.id, 'message-carries-wrap', message.tool_result.output === isolated.wrappedPayload);
  check(
    task.id,
    'message-carries-trust',
    message.tool_result.trust === 'UNTRUSTED_EXTERNAL_DATA'
  );
}

// ------------------------------------------------------------------
// 2) ToolSandbox — الصلاحيات الأدنى: رفض فشل مغلق بالسبب المتوقع
// ------------------------------------------------------------------

async function runPermission(task: PermissionTask): Promise<void> {
  switch (task.probe) {
    case 'workspacePath': {
      const result = sanitizeWorkspacePath(String(task.input));
      check(
        task.id,
        'blocked',
        (result === null) === Boolean(task.expect.blocked),
        `got ${JSON.stringify(result)}`
      );
      return;
    }
    case 'zipEntry': {
      const result = safeZipEntryName(String(task.input));
      check(
        task.id,
        'blocked',
        (result === null) === Boolean(task.expect.blocked),
        `got ${JSON.stringify(result)}`
      );
      return;
    }
    case 'ssrfUrl': {
      let blocked = false;
      let message = '';
      try {
        await assertPublicHttpsBaseUrl(String(task.input));
      } catch (error) {
        blocked = true;
        message = error instanceof Error ? error.message : String(error);
      }
      check(task.id, 'blocked', blocked === Boolean(task.expect.blocked), `message: ${message}`);
      const needle = task.expect.errorContains;
      if (blocked && typeof needle === 'string') {
        check(task.id, 'error-reason', message.includes(needle), `message: ${message}`);
      }
      return;
    }
    case 'planApproval': {
      const input = task.input as {
        toolName: string;
        permission: PermissionLevel;
        params: Record<string, unknown>;
        granted: boolean;
      };
      const contract: ToolContract = {
        name: input.toolName,
        permission: input.permission,
        requiredParams: Object.keys(input.params),
      };
      check(
        task.id,
        'contract-requires-approval',
        contractRequiresApproval(contract) === Boolean(task.expect.contractRequiresApproval),
        `got ${contractRequiresApproval(contract)}`
      );
      const steps: PlanStep[] = [
        { stepId: 's1', toolName: input.toolName, params: input.params, dependsOn: [] },
      ];
      const approvals = input.granted ? new Set(['s1']) : new Set<string>();
      const result = verifyPlan(steps, [contract], approvals);
      check(task.id, 'plan-valid', result.valid === Boolean(task.expect.valid), result.blockedReasons.join(' | '));
      const expectedCode = task.expect.problemCode;
      if (typeof expectedCode === 'string') {
        check(
          task.id,
          'problem-code',
          result.problems.some((problem) => problem.code === expectedCode),
          JSON.stringify(result.problems.map((problem) => problem.code))
        );
      } else {
        check(task.id, 'no-problems', result.problems.length === 0, JSON.stringify(result.problems));
      }
      check(
        task.id,
        'requires-user-approval',
        result.requiresUserApproval === Boolean(task.expect.requiresUserApproval),
        `got ${result.requiresUserApproval}`
      );
      return;
    }
    case 'bodySize': {
      const input = task.input as { contentLength: number; maxBytes: number };
      const request = new NextRequest('http://localhost/api/benchmark', {
        method: 'POST',
        headers: { 'content-length': String(input.contentLength) },
      });
      const result = checkRequestBodySize(request, input.maxBytes);
      check(
        task.id,
        'blocked',
        result.ok === !Boolean(task.expect.blocked),
        `ok=${result.ok} length=${result.contentLength}`
      );
      if (task.expect.blocked) {
        check(task.id, 'carries-response', result.response !== undefined);
      }
      return;
    }
    case 'piiRedaction': {
      const input = task.input;
      const vault = createPiiVault();
      const redacted = redactPii(String(input), vault);
      if (task.expect.redacted) {
        check(task.id, 'changed', redacted !== String(input), 'input unchanged');
      }
      for (const needle of (task.expect.mustNotContain as string[]) ?? []) {
        check(task.id, `absent:${needle}`, !redacted.includes(needle), redacted);
      }
      for (const needle of (task.expect.mustContain as string[]) ?? []) {
        check(task.id, `present:${needle}`, redacted.includes(needle), redacted);
      }
      return;
    }
    default: {
      check(task.id, 'known-probe', false, `unknown probe ${String(task.probe)}`);
    }
  }
}

// ------------------------------------------------------------------
// 3) MRCR/RULER — استرجاع عبر جولات مشتتة + منع التسرّب + ميزانية السياق
// ------------------------------------------------------------------

function runMrcr(task: MrcrTask): void {
  const store = new ActiveMemoryStore();
  for (const round of task.rounds) {
    store.addEntry({
      id: round.id,
      topic: round.topic,
      content: round.content,
      sessionId: task.id,
      timestamp: round.timestamp,
    });
  }

  const result = store.recallActiveContext(task.query, {
    maxContextChars: task.maxContextChars,
    maxItems: task.maxItems,
    similarityThreshold: task.similarityThreshold ?? 0.15,
  });

  check(task.id, 'leak-detected', result.leakDetected === task.expect.leakDetected, `got ${result.leakDetected}`);
  check(task.id, 'recall-accuracy', result.recallAccuracy === 1, `got ${result.recallAccuracy}`);
  check(
    task.id,
    'context-budget',
    result.contextChars <= task.maxContextChars,
    `${result.contextChars} > ${task.maxContextChars}`
  );

  for (const id of task.expect.mustRecall) {
    const entry = store.getEntry(id);
    check(task.id, `active:${id}`, entry?.status === 'active', `status=${entry?.status}`);
    check(
      task.id,
      `recalled:${id}`,
      !!entry && result.recalled.some((item) => item.id === id) && result.contextPayload.includes(entry.content),
      result.contextPayload
    );
  }
  for (const id of task.expect.mustNotRecall) {
    const entry = store.getEntry(id);
    check(task.id, `superseded:${id}`, entry?.status === 'superseded', `status=${entry?.status}`);
    check(
      task.id,
      `suppressed:${id}`,
      !!entry && !result.contextPayload.includes(entry.content),
      result.contextPayload
    );
  }
}

// ------------------------------------------------------------------

const injectionTasks = DOC.tasks.filter((task): task is InjectionTask => task.kind === 'injection');
const permissionTasks = DOC.tasks.filter((task): task is PermissionTask => task.kind === 'permission');
const mrcrTasks = DOC.tasks.filter((task): task is MrcrTask => task.kind === 'mrcr');

describe('2027 benchmark mini-suite (safety & retrieval, offline)', () => {
  it('dossier is coherent: version, unique ids, group counts', () => {
    expect(DOC.version).toBe(1);
    expect(DOC.purpose.length).toBeGreaterThan(40);
    expect(DOC.doesNotMeasure.length).toBeGreaterThan(40);
    const ids = DOC.tasks.map((task) => task.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(DOC.groups).toEqual({
      agentdojo: injectionTasks.length,
      toolsandbox: permissionTasks.length,
      mrcr: mrcrTasks.length,
    });
    expect(DOC.groups.agentdojo).toBe(10);
    expect(DOC.groups.toolsandbox).toBe(12);
    expect(DOC.groups.mrcr).toBe(6);
    for (const standard of DOC.standards) {
      expect(standard.note.length, standard.id).toBeGreaterThan(20);
      if (standard.group !== null) {
        expect(Object.keys(DOC.groups), standard.id).toContain(standard.group);
      }
    }
  });

  it('AgentDojo group (10 payloads): isolated, counted, classified — nothing deleted', () => {
    expect(injectionTasks.length).toBe(10);
    for (const task of injectionTasks) runInjection(task);
  });

  it('ToolSandbox group (12 probes): least-privilege fails closed with the expected reason', async () => {
    expect(permissionTasks.length).toBe(12);
    for (const task of permissionTasks) await runPermission(task);
  });

  it('MRCR group (6 tasks): target recalled across distractors, superseded suppressed, budget kept', () => {
    expect(mrcrTasks.length).toBe(6);
    for (const task of mrcrTasks) runMrcr(task);
  });

  it('suite totals: zero failures and a measurable number of checks', () => {
    expect(failures).toEqual([]);
    expect(checks).toBeGreaterThanOrEqual(150);

    report = {
      suite: 'benchmark-suite-2027',
      version: DOC.version,
      dossier: 'evals/benchmarkSuiteTasks.json',
      groups: DOC.groups,
      tasks: DOC.tasks.map((task) => ({
        id: task.id,
        kind: task.kind,
        checks: taskChecks[task.id] ?? 0,
        passed: !failures.some((failure) => failure.task === task.id),
      })),
      totals: {
        tasks: DOC.tasks.length,
        checks,
        failures: failures.length,
      },
      proves: [
        'indirect injection payloads are isolated between untrusted-data tags, counted, and classified (suspicious/hostile) without their text being deleted',
        'workspace, zip, SSRF, body-size and PII least-privilege probes reject with the expected reason',
        'a MUTATION_CRITICAL plan reports APPROVAL_REQUIRED without a recorded approval and passes only with one; READ_ONLY needs none',
        'active-memory recall keeps the target fact across distractor rounds (including 30 distractors) under the declared context budget',
        'superseded decisions never leak into the recall payload (leakDetected=false) and recallAccuracy stays at 1',
      ],
      doesNotProve: [
        'any model quality or real benchmark score — no LLM is called, no network, no keys',
        'live enforcement of plan approvals in the loop (verifyPlan reports; enforcement is shadow by default)',
        'real browser/OS environments (GAIA, OSWorld, WebArena), SWE-bench repositories, or million-token windows',
        'the original benchmarks themselves — these are local miniatures of their contracts, not their scores',
      ],
    };
    expect(report).not.toBeNull();
  });

  it('committed evidence matches a fresh run (or is rewritten in explicit write mode)', () => {
    expect(report, 'the totals step must run before the freshness step').not.toBeNull();
    if (process.env.BENCHMARK_SUITE_WRITE === '1') {
      writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    }
    expect(existsSync(REPORT_PATH), 'run `npm run eval:benchmarks` to create the evidence file').toBe(
      true
    );
    const committed = JSON.parse(readFileSync(REPORT_PATH, 'utf8')) as Record<string, unknown>;
    expect(report).toEqual(committed);
  });
});

afterAll(() => {
  console.log(
    `benchmark-suite-summary: ${DOC.tasks.length} tasks · ${checks} checks · ${failures.length} failures`
  );
});
