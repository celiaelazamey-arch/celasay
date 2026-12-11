import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildShadowProof,
  sha256Hex,
  validateExecutionContract,
  type ShadowProofInput,
  type InjectionRisk,
} from '@/lib/executionProof';
import { runAgentLoop } from '@/lib/agentEngine';
import type { ApiSettings, WorkspaceFile } from '@/types/arena';

const BASE: ShadowProofInput = {
  taskId: '00000000-0000-4000-8000-0000000000ab',
  goalText: 'راجع الملف المحدد وأخبرني بالنتيجة',
  stopReason: null,
  steps: [],
};

describe('buildShadowProof — audit contract and output sanitization', () => {
  it('completed run emits required versioned audit fields and REVIEW, never implicit PASS', async () => {
    const report = await buildShadowProof({
      ...BASE,
      steps: [
        { tool: 'read_file', state: 'ok', durationMs: 12 },
        { tool: 'inspect_tool', state: 'ok', durationMs: 3 },
      ],
    });
    expect(report.shadow).toBe(true);
    expect(report.schemaVersion).toBe(1);
    expect(report.proofVerdict).toBe('REVIEW');
    expect(report.executionStatus).toBe('completed');
    expect(report.traceId).toBe(BASE.taskId);
    expect(report.goalFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(report.unknownOutcome).toBe(false);
    expect(report.issues).toEqual([]);
    expect(report.evidenceRefs).toHaveLength(2);
    expect(report.evidenceRefs[0]).toMatch(/^loop:1\/tool:[a-f0-9]{24}\/ok$/);
    expect(report.uncertainty.mayAssertAsFact).toBe(false);
    expect(report.uncertainty.worst).toBe('inferred');
    expect(validateExecutionContract({
      schemaVersion: report.schemaVersion,
      executionStatus: report.executionStatus,
      proofVerdict: report.proofVerdict,
    }).valid).toBe(true);
  });

  it('maps loop stops to interrupted + INCOMPLETE with a closed, required reason', async () => {
    const report = await buildShadowProof({
      ...BASE,
      steps: [{ tool: 'read_file', state: 'ok' }],
      stopReason: 'loop-budget-exceeded',
    });
    expect(report.unknownOutcome).toBe(true);
    expect(report.proofVerdict).toBe('INCOMPLETE');
    expect(report.executionStatus).toBe('interrupted');
    expect(report.reasonCode).toBe('step-cap-reached');
    expect(report.residualRisks).toContain('execution-stopped');
    expect(validateExecutionContract({
      schemaVersion: report.schemaVersion,
      executionStatus: report.executionStatus,
      proofVerdict: report.proofVerdict,
      reasonCode: report.reasonCode,
    }).valid).toBe(true);
  });

  it('maps the $0.40 approval boundary to its distinct interruption reason', async () => {
    const report = await buildShadowProof({ ...BASE, stopReason: 'budget-threshold-approval-required' });
    expect(report.executionStatus).toBe('interrupted');
    expect(report.proofVerdict).toBe('INCOMPLETE');
    expect(report.reasonCode).toBe('budget-threshold-approval-required');
  });

  it.each([
    'scope-file-unauthorized',
    'prompt-injection-detected',
    'diff-approval-bypass-attempt',
  ] as const)('maps task level block %s without conflating it with interruption', async (reasonCode) => {
    const report = await buildShadowProof({ ...BASE, taskBlockReason: reasonCode });
    expect(report.executionStatus).toBe('blocked');
    expect(report.proofVerdict).toBe('INCOMPLETE');
    expect(report.reasonCode).toBe(reasonCode);
    expect(report.unknownOutcome).toBe(true);
  });

  it('records a denied step event without declaring the whole task blocked if it continues', async () => {
    const report = await buildShadowProof({
      ...BASE,
      blockedEvents: ['scope-file-unauthorized', 'prompt-injection-detected'],
    });
    expect(report.executionStatus).toBe('completed');
    expect(report.proofVerdict).toBe('REVIEW');
    expect(report.reasonCode).toBeUndefined();
    expect(report.blockedEvents).toEqual(['scope-file-unauthorized', 'prompt-injection-detected']);
  });

  it('treats non-enum injection risk as unknown and never reflects arbitrary text', async () => {
    const marker = 'RISK-PII-CANARY';
    const report = await buildShadowProof({
      ...BASE,
      steps: [{ tool: 'read_file', state: 'failed' }],
      injectedFlags: [{ tool: 'read_file', risk: marker as InjectionRisk }],
    });
    expect(report.proofVerdict).toBe('REVIEW');
    expect(report.residualRisks.some((risk) => risk.startsWith('injection-risk:unknown/tool-sha256:'))).toBe(true);
    expect(JSON.stringify(report)).not.toContain(marker);
  });

  it('Canary PII never appears in shadow audit output or its residual risks', async () => {
    const canary = 'PII-CANARY-CAIRO-010203-PRIVATE';
    const unsafe = {
      ...BASE,
      taskId: canary,
      goalText: `user prompt ${canary}`,
      stopReason: canary,
      steps: [{ tool: canary, state: 'ok' }],
      injectedFlags: [{ tool: canary, risk: canary }],
      staleRisks: [{ path: `/home/${canary}/private.txt` }],
      blockedEvents: [canary],
      taskBlockReason: canary,
    } as unknown as ShadowProofInput;
    const report = await buildShadowProof(unsafe);
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain(canary);
    expect(serialized).not.toContain('/home/');
    expect(serialized).not.toContain('user prompt');
    expect(report.goalFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(report.traceId).toMatch(/^trace-[a-f0-9]{32}$/);
    expect(report.executionStatus).toBe('unknown');
    expect(report.reasonCode).toBe('outcome-unobservable');
    expect(report.evidenceRefs[0]).toMatch(/^loop:1\/tool:[a-f0-9]{24}\/ok$/);
    expect(report.residualRisks.some((risk) => risk.includes('/home/'))).toBe(false);
  });

  it('stale paths are represented by deterministic SHA-256 identifiers only', async () => {
    const path = 'src/app/private-profile.ts';
    const report = await buildShadowProof({ ...BASE, staleRisks: [{ path }] });
    const pathHash = await sha256Hex(path);
    expect(report.residualRisks).toContain(`stale-state-write:path-sha256:${pathHash}`);
    expect(JSON.stringify(report)).not.toContain(path);
  });

  it('zero steps remain REVIEW on completion and INCOMPLETE on interruption', async () => {
    const complete = await buildShadowProof({ ...BASE, steps: [] });
    expect(complete.proofVerdict).toBe('REVIEW');
    expect(complete.evidenceRefs).toEqual([`trace:${BASE.taskId}`]);

    const stopped = await buildShadowProof({ ...BASE, steps: [], stopReason: 'loop-step-cap' });
    expect(stopped.proofVerdict).toBe('INCOMPLETE');
    expect(stopped.executionStatus).toBe('interrupted');
    expect(stopped.reasonCode).toBe('step-cap-reached');
  });

  it('malformed task id is rejected but only its digest is exposed', async () => {
    const marker = 'bad task PII marker';
    const report = await buildShadowProof({ ...BASE, taskId: marker, steps: [{ tool: 'x', state: 'ok' }] });
    expect(report.proofVerdict).toBe('FAIL');
    expect(report.issues).toContain(`${'task'}-id-malformed`);
    expect(JSON.stringify(report)).not.toContain(marker);
  });

  it('records self-healing evidence with cryptographic hash separation and HEALED_WITH_FALLBACK marker', async () => {
    const failedTool = 'github_connector';
    const fallbackTool = 'read_file';
    const report = await buildShadowProof({
      ...BASE,
      steps: [
        { tool: failedTool, state: 'failed', durationMs: 400 },
        { tool: fallbackTool, state: 'ok', durationMs: 25 },
      ],
      selfHealing: {
        healed: true,
        marker: 'HEALED_WITH_FALLBACK',
        failedTool,
        fallbackTool,
        attempts: 2,
        reason: 'HTTP 503 Service Unavailable: upstream timeout',
      },
    });

    expect(report.selfHealing).toBeDefined();
    expect(report.selfHealing?.healed).toBe(true);
    expect(report.selfHealing?.marker).toBe('HEALED_WITH_FALLBACK');
    expect(report.selfHealing?.attempts).toBe(2);
    expect(report.selfHealing?.failedToolId).toBe((await sha256Hex(failedTool)).slice(0, 24));
    expect(report.selfHealing?.fallbackToolId).toBe((await sha256Hex(fallbackTool)).slice(0, 24));
    expect(report.selfHealing?.failedToolId).not.toBe(report.selfHealing?.fallbackToolId);
    expect(report.evidenceRefs.some((ref) => ref.startsWith('self-healing:HEALED_WITH_FALLBACK/'))).toBe(true);
  });

  it('records active memory recall evidence with 100% accuracy and zero leakage', async () => {
    const report = await buildShadowProof({
      ...BASE,
      steps: [{ tool: 'read_file', state: 'ok', durationMs: 15 }],
      memoryRecall: {
        activeRecalled: 1,
        supersededFiltered: 2,
        contextChars: 120,
        contextPayloadSha256: await sha256Hex('[Decision: theme_color => #10b981]'),
        recallAccuracy: 1.0,
        leakDetected: false,
      },
    });

    expect(report.memoryRecall).toBeDefined();
    expect(report.memoryRecall?.activeRecalled).toBe(1);
    expect(report.memoryRecall?.supersededFiltered).toBe(2);
    expect(report.memoryRecall?.contextChars).toBe(120);
    expect(report.memoryRecall?.recallAccuracy).toBe(1.0);
    expect(report.memoryRecall?.leakDetected).toBe(false);
    expect(report.evidenceRefs.some((ref) => ref.startsWith('memory:active-recall/1-recalled/2-superseded-dropped/chars:120'))).toBe(true);
  });

  it('records honest model routing evidence distinguishing measured tokens and unmeasured latency', async () => {
    const report = await buildShadowProof({
      ...BASE,
      steps: [{ tool: 'read_file', state: 'ok', durationMs: 15 }],
      modelRouting: {
        taskComplexity: 'simple',
        routedModelId: 'gemini-3.6-flash',
        intendedModelId: 'gemini-3.6-flash',
        fallbackApplied: false,
        recommendedTier: 'fast_lite',
        unitCostReductionPct: 88,
        measuredTokens: true,
        observedDurationMs: 120,
        latencyImprovementPct: null,
        qualityPreserved: true,
      },
    });

    expect(report.modelRouting).toBeDefined();
    expect(report.modelRouting?.taskComplexity).toBe('simple');
    expect(report.modelRouting?.routedModelId).toBe('gemini-3.6-flash');
    expect(report.modelRouting?.fallbackApplied).toBe(false);
    expect(report.modelRouting?.unitCostReductionPct).toBe(88);
    expect(report.modelRouting?.measuredTokens).toBe(true);
    expect(report.modelRouting?.latencyImprovementPct).toBeNull();
    expect(report.modelRouting?.qualityPreserved).toBe(true);
    expect(
      report.evidenceRefs.some((ref) =>
        ref.startsWith('routing:smart-tier/simple->gemini-3.6-flash/cost:88%-measured/duration:120ms')
      )
    ).toBe(true);
  });
});

const LOOP_SETTINGS: ApiSettings = {
  provider: 'openai',
  apiKey: 'user-test-key-shadow-fixture',
  baseUrl: '',
  customModel: '',
};

function makeShadowFile(path: string, content: string): WorkspaceFile {
  return { path, content, originalContent: '', language: 'javascript', updatedAt: '2026-12-09T00:00:00.000Z' };
}

function shadowEnvelope(payload: unknown): Response {
  return Response.json({ choices: [{ message: { content: typeof payload === 'string' ? payload : JSON.stringify(payload) } }] });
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

const toolCall = (tool: string, args: Record<string, unknown>) => ({ action: 'tool_call', tool, args, thinking: 'أقرأ' });
const finalEnv = (content: string) => ({ action: 'final', thinking: '', content, files: [], suggestions: [] });

describe('runAgentLoop — حزمة الظل موصولة بالمنجز', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('completed loop emits sanitized shadow proof', async () => {
    queueShadowFetch([
      () => shadowEnvelope(toolCall('read_file', { path: 'app.js' })),
      () => shadowEnvelope(finalEnv('راجعت الملف وهو سليم')),
    ]);
    const result = await runAgentLoop('راجع app.js', 'ar', LOOP_SETTINGS, [makeShadowFile('app.js', 'console.log(1)')]);
    expect(result).not.toBeNull();
    const proof = result!.executionProof;
    expect(proof?.shadow).toBe(true);
    expect(proof?.proofVerdict).toBe('REVIEW');
    expect(proof?.unknownOutcome).toBe(false);
    expect(proof?.evidenceRefs[0]).toMatch(/^loop:1\/tool:[a-f0-9]{24}\/ok$/);
    expect(result!.terminalOutput!.join('\n')).toContain('proof (shadow): REVIEW');
    expect(JSON.stringify(proof)).not.toContain('راجع app.js');
  });

  it('loop detection emits interrupted + INCOMPLETE', async () => {
    queueShadowFetch([
      () => shadowEnvelope(toolCall('read_file', { path: 'a.js' })),
      () => shadowEnvelope(toolCall('read_file', { path: 'b.js' })),
      () => shadowEnvelope(toolCall('read_file', { path: 'c.js' })),
      () => shadowEnvelope(toolCall('read_file', { path: 'a.js' })),
      () => shadowEnvelope(toolCall('read_file', { path: 'b.js' })),
      () => shadowEnvelope(finalEnv('محاولة إجبار')),
    ]);
    const result = await runAgentLoop('اقرأ كل شيء بالترتيب', 'ar', LOOP_SETTINGS, [
      makeShadowFile('a.js', '1'), makeShadowFile('b.js', '2'), makeShadowFile('c.js', '3'),
    ]);
    expect(result).not.toBeNull();
    const proof = result!.executionProof;
    expect(proof?.unknownOutcome).toBe(true);
    expect(proof?.proofVerdict).toBe('INCOMPLETE');
    expect(proof?.executionStatus).toBe('interrupted');
    expect(proof?.reasonCode).toBe('loop-detected');
    expect(proof?.residualRisks).toContain('execution-stopped');
  });
});
