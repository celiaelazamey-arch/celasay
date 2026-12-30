import { afterEach, describe, expect, it, vi } from 'vitest';

import { runAgentLoop } from '@/lib/agentEngine';
import {
  buildLinkedTaskLifecycle,
  type TaskLifecycleReport,
} from '@/lib/taskLifecycle';
import { hashTaskLifecycleBinding } from '@/lib/taskLifecycle';
import { buildTaskDossier } from '@/lib/taskDossier';
import {
  decideOrchestrationAction,
  delegateCouncilTasks,
  evaluateLoopProgress,
  isOrchestratorEnabled,
  SEAT_OPERATIONAL_ROLES,
} from '@/lib/orchestrator';
import type { ApiSettings, WorkspaceFile } from '@/types/arena';

/**
 * الموجة 4 — منسّق بحالة مشتركة: عقود تفويض الأدوار، تقييم تقدّم حتمي
 * (إعادة تخطيط واحدة ثم تصعيد)، ودورة حياة مربوطة بملف المهمة ببصمة مُثبتة.
 */

describe('delegateCouncilTasks — المقاعد تصبح أدوارًا تشغيلية بعقود', () => {
  it('ثلاثة عقود بالترتيب: مخطط، محقق (حاجب)، منفذ', () => {
    const tasks = delegateCouncilTasks('Build a settings dashboard page');
    expect(tasks).toHaveLength(3);
    expect(tasks.map((t) => t.seatId)).toEqual(['architect', 'auditor', 'designer']);
    expect(tasks.map((t) => t.role)).toEqual(['planner', 'verifier', 'executor']);
    expect(tasks.map((t) => t.taskId)).toEqual([
      'delegate-architect',
      'delegate-auditor',
      'delegate-designer',
    ]);
    expect(tasks.find((t) => t.seatId === 'auditor')!.canBlock).toBe(true);
    expect(tasks.find((t) => t.seatId === 'architect')!.canBlock).toBe(false);
    for (const task of tasks) {
      expect(task.objective).toBe('Build a settings dashboard page');
      expect(task.doneWhen.length).toBeGreaterThan(10);
    }
  });

  it('الخريطة التشغيلية مطابقة لطبيعة المقاعد القائمة', () => {
    expect(SEAT_OPERATIONAL_ROLES).toEqual({
      architect: 'planner',
      auditor: 'verifier',
      designer: 'executor',
    });
  });

  it('هدف فارغ ⟵ عقد بصيغة معلومة لا هدف مختلق', () => {
    const tasks = delegateCouncilTasks('   ');
    expect(tasks[0].objective).toBe('unspecified objective');
  });
});

describe('evaluateLoopProgress + decideOrchestrationAction', () => {
  const attempts = (flags: boolean[]) => flags.map((ok) => ({ ok }));

  it('بلا فشل متتالٍ ⟵ progressing ومتابعة', () => {
    expect(evaluateLoopProgress({ attempts: attempts([]), executedSteps: 0, maxSteps: 5 }).status).toBe('progressing');
    expect(evaluateLoopProgress({ attempts: attempts([true, false]), executedSteps: 2, maxSteps: 5 }).status).toBe('progressing');
    expect(evaluateLoopProgress({ attempts: attempts([false, true, false]), executedSteps: 3, maxSteps: 5 }).consecutiveFailures).toBe(1);
  });

  it('فشلان متتاليان ⟵ stalled؛ إعادة تخطيط واحدة ثم تصعيد', () => {
    const stalled = evaluateLoopProgress({ attempts: attempts([false, false]), executedSteps: 1, maxSteps: 5 });
    expect(stalled.status).toBe('stalled');
    expect(stalled.consecutiveFailures).toBe(2);
    expect(decideOrchestrationAction(stalled, 0)).toBe('replan-once');
    expect(decideOrchestrationAction(stalled, 1)).toBe('escalate-human');
  });

  it('استنفاد الخطوات يعلو على الجمود في الحالة (continue للسقف القائم)', () => {
    const exhausted = evaluateLoopProgress({ attempts: attempts([false, false]), executedSteps: 5, maxSteps: 5 });
    expect(exhausted.status).toBe('exhausted');
    expect(decideOrchestrationAction(exhausted, 0)).toBe('continue');
  });
});

describe('علم التفعيل', () => {
  it('FF_ORCHESTRATOR=on فقط', () => {
    expect(isOrchestratorEnabled({})).toBe(false);
    expect(isOrchestratorEnabled({ FF_ORCHESTRATOR: 'on' })).toBe(true);
    expect(isOrchestratorEnabled({ FF_ORCHESTRATOR: 'ON' })).toBe(true);
    expect(isOrchestratorEnabled({ FF_ORCHESTRATOR: '1' })).toBe(false);
  });
});

describe('buildLinkedTaskLifecycle — ربط مُثبت بملف المهمة', () => {
  const HASH = 'a'.repeat(64);
  const baseInput = {
    taskId: 'task-orch-1',
    contractHash: HASH,
    planHash: 'b'.repeat(64),
    intentAlignmentHash: 'c'.repeat(64),
    evidenceDecisionHash: 'd'.repeat(64),
    evidenceVerdict: 'PROVEN' as const,
  };

  function makeDossier(overrides: { taskId?: string; contractHash?: string } = {}) {
    return buildTaskDossier({
      taskId: overrides.taskId ?? baseInput.taskId,
      contractHash: overrides.contractHash ?? baseInput.contractHash,
      constraintCount: 1,
      forbiddenCount: 0,
      toolStepsUsed: 2,
      toolStepsLimit: 5,
      elapsedMs: 120,
      timeLimitMs: 45_000,
      tokenUsage: { input: 100, output: 40 },
      output: 'passed',
      evidence: 'PROVEN',
      toolAttempts: { ok: 2, repaired: 0, failed: 0 },
    });
  }

  it('ملف هذا التشغيل ببصمته الصحيحة ⟵ سلسلة مربوطة مكتملة ومُدققة', async () => {
    const dossier = makeDossier();
    const dossierHash = await hashTaskLifecycleBinding(dossier);
    const report = await buildLinkedTaskLifecycle({ ...baseInput, dossier, dossierHash });

    expect(report.linkage.verified).toBe(true);
    expect(report.linkage.dossierHash).toBe(dossierHash);
    expect(report.linkage.taskId).toBe(baseInput.taskId);
    expect(report.snapshot.state).toBe('CLOSED');
    expect(report.audit.valid).toBe(true);
    // بلا سلطة تنفيذ — الربط سلامة لا تفويض:
    const asReport: TaskLifecycleReport = report;
    expect(asReport.executionAuthorized).toBe(false);
    expect(asReport.runnerStatePresent).toBe(false);
  });

  it('بصمة مختلفة ⟵ linkage-unproven لا سلسلة مزيفة', async () => {
    const dossier = makeDossier();
    await expect(
      buildLinkedTaskLifecycle({ ...baseInput, dossier, dossierHash: 'e'.repeat(64) })
    ).rejects.toThrow('linkage-unproven');
  });

  it('ملف مهمة أخرى ⟵ linkage-unproven', async () => {
    const dossier = makeDossier({ taskId: 'task-other-9' });
    const dossierHash = await hashTaskLifecycleBinding(dossier);
    await expect(
      buildLinkedTaskLifecycle({ ...baseInput, dossier, dossierHash })
    ).rejects.toThrow('linkage-unproven');
  });
});

// ---- تكامل: المنسّق داخل الحلقة الحقيقية ----

const SETTINGS: ApiSettings = {
  provider: 'openai',
  apiKey: 'user-test-key-loop-fixture',
  baseUrl: '',
  customModel: '',
};

function makeFile(path: string, content: string): WorkspaceFile {
  return {
    path,
    content,
    originalContent: '',
    language: 'javascript',
    updatedAt: '2026-12-07T00:00:00.000Z',
  };
}

function envelope(payload: unknown): Response {
  return Response.json({ choices: [{ message: { content: JSON.stringify(payload) } }] });
}

const finalEnv = (content: string) => ({ action: 'final', thinking: 'done', content, files: [], suggestions: [] });
const readCall = (path: string) => ({ action: 'tool_call', tool: 'read_file', args: { path } });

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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('runAgentLoop × المنسّق (تكامل)', () => {
  it('جمود بعد فشلين متتاليين ⟵ إعادة تخطيط واحدة معلنة داخل السياق', async () => {
    const { mock, bodies } = queueFetch([
      () => envelope(readCall('missing-a.js')),
      () => envelope(readCall('missing-b.js')),
      () => envelope(finalEnv('توقفت عند حدود ما جُمع')),
    ]);

    const result = await runAgentLoop('اقرأ الملفات المطلوبة ثم لخصها بدقة', 'ar', SETTINGS, [makeFile('real.js', 'x')], {
      orchestratorEnabled: true,
    });

    expect(result).not.toBeNull();
    expect(mock).toHaveBeenCalledTimes(3);
    // تعليمات إعادة التخطيط وصلت النموذج في النداء الثالث:
    expect(bodies[2]).toContain('orchestrator_replan');
    // عقود التفويض مرفقة وملف المهمة مربوط بدورة الحياة:
    expect(result!.delegation).toHaveLength(3);
    expect(result!.delegation!.map((d) => d.role)).toEqual(['planner', 'verifier', 'executor']);
    expect(result!.taskDossier).toBeDefined();
    expect(result!.terminalOutput!.join('\n')).toContain('orchestrator:');
    expect(result!.terminalOutput!.join('\n')).toContain('replans 1');
    expect(result!.terminalOutput!.join('\n')).toContain('task lifecycle (linked)');
  });

  it('جمود ثانٍ بعد إعادة التخطيط ⟵ تصعيد loop-stalled للإنسان', async () => {
    const { mock } = queueFetch([
      () => envelope(readCall('missing-a.js')),
      () => envelope(readCall('missing-b.js')),
      () => envelope(readCall('missing-c.js')),
      () => envelope(readCall('missing-d.js')),
      () => envelope(finalEnv('أجبت بما توفر لدي')),
    ]);

    const result = await runAgentLoop('اقرأ الملفات المطلوبة ثم لخصها بدقة', 'ar', SETTINGS, [makeFile('real.js', 'x')], {
      orchestratorEnabled: true,
    });

    expect(result).not.toBeNull();
    // 4 محاولات أداة فاشلة + إجابة قسرية واحدة = 5 نداءات:
    expect(mock).toHaveBeenCalledTimes(5);
    expect(result!.terminalOutput!.join('\n')).toContain('loop-stalled');
    expect(result!.terminalOutput!.join('\n')).toContain('replans 1');
  });

  it('العلم مطفأ: لا تفويض ولا إعادة تخطيط ولا ربط — السلوك السابق حرفيًا', async () => {
    const { bodies } = queueFetch([
      () => envelope(readCall('missing-a.js')),
      () => envelope(readCall('missing-b.js')),
      () => envelope(finalEnv('انتهى')),
    ]);

    const result = await runAgentLoop('اقرأ الملفات المطلوبة ثم لخصها بدقة', 'ar', SETTINGS, [makeFile('real.js', 'x')], {});

    expect(result!.delegation).toBeUndefined();
    expect(result!.taskDossier).toBeUndefined();
    expect(bodies.join('')).not.toContain('orchestrator_replan');
    expect(result!.terminalOutput!.join('\n')).not.toContain('orchestrator:');
    expect(result!.terminalOutput!.join('\n')).toContain('task lifecycle (shadow)');
  });
});
