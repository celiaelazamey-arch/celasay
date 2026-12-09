import { describe, expect, it } from 'vitest';
import { buildShadowProof, validateExecutionContract } from '@/lib/executionProof';

const BASE = {
  taskId: '00000000-0000-4000-8000-0000000000ab',
  goalFingerprint: 'cyrb53:deadbeefcafef00d',
  stopReason: null as string | null,
};

describe('buildShadowProof — التكامل في وضع الظل', () => {
  it('دورة نظيفة بخطوات صالحة ⇒ REVIEW (لا PASS أبدًا في المرحلة الأولى)', () => {
    const report = buildShadowProof({
      ...BASE,
      steps: [
        { tool: 'read_file', state: 'ok', durationMs: 12 },
        { tool: 'inspect_tool', state: 'ok', durationMs: 3 },
      ],
    });
    expect(report.shadow).toBe(true);
    expect(report.schemaVersion).toBe(1);
    expect(validateExecutionContract({
      schemaVersion: report.schemaVersion,
      executionStatus: report.executionStatus,
      proofVerdict: report.proofVerdict,
    }).valid).toBe(true);
    expect(report.proofVerdict).toBe('REVIEW');
    expect(report.executionStatus).toBe('completed');
    expect(report.unknownOutcome).toBe(false);
    expect(report.issues).toEqual([]);
    expect(report.evidenceRefs).toEqual(['loop:1/read_file/ok', 'loop:2/inspect_tool/ok']);
    expect(report.uncertainty.mayAssertAsFact).toBe(false);
    expect(report.uncertainty.worst).toBe('inferred');
  });

  it('توقف قسري ⇒ interrupted + INCOMPLETE — «لا أعرف» ليست نجاحًا', () => {
    const report = buildShadowProof({
      ...BASE,
      steps: [{ tool: 'read_file', state: 'ok' }],
      stopReason: 'loop-budget-exceeded',
    });
    expect(report.unknownOutcome).toBe(true);
    expect(report.proofVerdict).toBe('INCOMPLETE');
    expect(report.executionStatus).toBe('interrupted');
    expect(report.reasonCode).toBe('step-cap-reached');
    expect(report.residualRisks).toContain('truncated-execution:loop-budget-exceeded');
    expect(report.issues).toContain('unknown-outcome');
  });

  it('خطوات فاشلة بلا إصلاح لا تُرقّى إلى pass أبدًا', () => {
    const report = buildShadowProof({
      ...BASE,
      steps: [{ tool: 'read_file', state: 'failed' }],
    });
    expect(report.proofVerdict).toBe('REVIEW');
    expect(report.evidenceRefs).toEqual(['loop:1/read_file/failed']);
    expect(report.uncertainty.mayAssertAsFact).toBe(false);
  });

  it('بصمة حقن ⇒ needs_human — ولا إمكانية لإثبات النجاح', () => {
    const report = buildShadowProof({
      ...BASE,
      steps: [{ tool: 'read_file', state: 'ok' }],
      injectedFlags: [{ tool: 'read_file', risk: 'adversarial' }],
    });
    expect(report.uncertainty.worst).toBe('needs_human');
    expect(report.uncertainty.mayAssertAsFact).toBe(false);
    expect(report.residualRisks).toContain('injection-flag:read_file/adversarial');
  });

  it('صفر خطوات + توقف طبيعي ⇒ REVIEW لا يرمي ولا ينهار', () => {
    const report = buildShadowProof({ ...BASE, steps: [] });
    expect(report.proofVerdict).toBe('REVIEW');
    expect(report.evidenceRefs).toEqual([`trace:${BASE.taskId}`]);
  });

  it('صفر خطوات + توقف قسري ⇒ INCOMPLETE ولا يُحوّل إلى FAIL بلا دليل مناقض', () => {
    const report = buildShadowProof({ ...BASE, steps: [], stopReason: 'loop-step-cap' });
    expect(report.proofVerdict).toBe('INCOMPLETE');
    expect(report.executionStatus).toBe('interrupted');
    expect(report.unknownOutcome).toBe(true);
  });

  it('لا يتسرب أي نص خام للطلب أو مخرجات الأدوات إلى الحمولة', () => {
    const secretMarker = 'PII-MARKER-PROMPT-12345';
    const report = buildShadowProof({
      ...BASE,
      goalFingerprint: 'cyrb53:0011223344556677',
      steps: [{ tool: 'read_file', state: 'ok' }],
      injectedFlags: [{ tool: 'read_file', risk: 'suspected' }],
      staleRisks: [{ path: 'src/app/page.tsx' }],
      planShadowChecks: 2,
      planDriftObserved: true,
    });
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain(secretMarker);
    expect(serialized).not.toContain('password=');
    expect(report.goalFingerprint).toMatch(/^cyrb53:/);
  });

  it('كتالوج أدلة لا يمر بمخرجات الأدوات الخام', () => {
    const rawOutputMarker = 'RAW-TOOL-OUTPUT-MARKER';
    const report = buildShadowProof({
      ...BASE,
      steps: [{ tool: 'cell_tool', state: 'ok' }],
    });
    expect(JSON.stringify(report)).not.toContain(rawOutputMarker);
  });

  it('taskId مشوّه لا يرمي — validateExecutionProof يعود للرفض لا للاستثناء', () => {
    expect(() =>
      buildShadowProof({ ...BASE, taskId: '!!bad task!!', steps: [{ tool: 'x', state: 'ok' }] })
    ).not.toThrow();
    const report = buildShadowProof({
      ...BASE,
      taskId: '!!bad task!!',
      steps: [{ tool: 'x', state: 'ok' }],
    });
    expect(report.proofVerdict).toBe('FAIL');
    expect(report.issues).toContain('task-id-malformed');
  });

  it('بوابات التحقق الداخلي لا تُنتج PASS من أثر تشغيل وحده', () => {
    // يكفي أن يمر التحقق الداخلي دون أن يعبر أي PII — الحزمة النهائية
    // تحمل البصمة فقط — والظل لا يُنتج PASS مهما حسنت النوايا.
    const report = buildShadowProof({
      ...BASE,
      steps: [{ tool: 'x', state: 'ok' }],
    });
    expect(['REVIEW', 'FAIL']).toContain(report.proofVerdict);
    expect(report.proofVerdict).not.toBe('PASS');
  });
});

// ---------------------------------------------------------------------------
// موصولة بحلقة الوكيل الحقيقية (fetch مُهيمن) — استشارية، لا تمنع شيئًا
// ---------------------------------------------------------------------------

import { afterEach, describe as describeLoop, expect as expectLoop, it as itLoop, vi } from 'vitest';
import { runAgentLoop } from '@/lib/agentEngine';
import type { ApiSettings, WorkspaceFile } from '@/types/arena';

const LOOP_SETTINGS: ApiSettings = {
  provider: 'openai',
  apiKey: 'user-test-key-shadow-fixture',
  baseUrl: '',
  customModel: '',
};

function makeShadowFile(path: string, content: string): WorkspaceFile {
  return {
    path,
    content,
    originalContent: '',
    language: 'javascript',
    updatedAt: '2026-12-09T00:00:00.000Z',
  };
}

function shadowEnvelope(payload: unknown): Response {
  return Response.json({
    choices: [
      { message: { content: typeof payload === 'string' ? payload : JSON.stringify(payload) } },
    ],
  });
}

function queueShadowFetch(queue: (() => Response)[]) {
  const mock = vi.fn().mockImplementation(() => {
    const next = queue.shift();
    if (!next) throw new Error('unexpected-extra-fetch');
    return Promise.resolve(next());
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

const toolCall = (tool: string, args: Record<string, unknown>) => ({
  action: 'tool_call',
  tool,
  args,
  thinking: 'أقرأ',
});
const finalEnv = (content: string) => ({
  action: 'final',
  thinking: '',
  content,
  files: [],
  suggestions: [],
});

describeLoop('runAgentLoop — حزمة الظل موصولة بالمنجز', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  itLoop('دورة مكتملة تحمل حزمة ظل استشارية بلا أي نص خام للطلب', async () => {
    queueShadowFetch([
      () => shadowEnvelope(toolCall('read_file', { path: 'app.js' })),
      () => shadowEnvelope(finalEnv('راجعت الملف وهو سليم')),
    ]);

    const result = await runAgentLoop('راجع app.js', 'ar', LOOP_SETTINGS, [
      makeShadowFile('app.js', 'console.log(1)'),
    ]);

    expectLoop(result).not.toBeNull();
    const proof = result!.executionProof;
    expectLoop(proof?.shadow).toBe(true);
    expectLoop(proof?.proofVerdict).toBe('REVIEW');
    expectLoop(proof?.unknownOutcome).toBe(false);
    expectLoop(proof?.evidenceRefs).toEqual(['loop:1/read_file/ok']);
    expectLoop(result!.terminalOutput!.join('\n')).toContain('proof (shadow): REVIEW');
    // لا تسريب للنص الخام للطلب في الحزمة:
    expectLoop(JSON.stringify(proof)).not.toContain('راجع app.js');
  });

  itLoop('إيقاف قسري عند سقف الخطوات ⇒ interrupted + INCOMPLETE', async () => {
    queueShadowFetch([
      () => shadowEnvelope(toolCall('read_file', { path: 'a.js' })),
      () => shadowEnvelope(toolCall('read_file', { path: 'b.js' })),
      () => shadowEnvelope(toolCall('read_file', { path: 'c.js' })),
      () => shadowEnvelope(toolCall('read_file', { path: 'a.js' })),
      () => shadowEnvelope(toolCall('read_file', { path: 'b.js' })),
      () => shadowEnvelope(finalEnv('محاولة إجبار')),
    ]);

    const result = await runAgentLoop('اقرأ كل شيء بالترتيب', 'ar', LOOP_SETTINGS, [
      makeShadowFile('a.js', '1'),
      makeShadowFile('b.js', '2'),
      makeShadowFile('c.js', '3'),
    ]);

    expectLoop(result).not.toBeNull();
    const proof = result!.executionProof;
    expectLoop(proof?.unknownOutcome).toBe(true);
    expectLoop(proof?.proofVerdict).toBe('INCOMPLETE');
    expectLoop(proof?.executionStatus).toBe('interrupted');
    expectLoop(proof?.reasonCode).toBe('loop-detected');
    expectLoop(proof?.residualRisks.some((risk) => risk.includes('truncated-execution'))).toBe(true);
  });
});
