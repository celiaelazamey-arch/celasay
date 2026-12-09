import { afterEach, describe, expect, it, vi } from 'vitest';
import { runAgentLoop } from '@/lib/agentEngine';
import { compileShadowIntentContract } from '@/lib/intentContract';
import type { ApiSettings, WorkspaceFile } from '@/types/arena';

const SETTINGS: ApiSettings = {
  provider: 'openai',
  apiKey: 'user-test-key-intent-shadow-fixture',
  baseUrl: '',
  customModel: '',
};

const FILE: WorkspaceFile = {
  path: 'status.md',
  content: '# Status\nAll checks passed.',
  originalContent: '',
  language: 'markdown',
  updatedAt: '2026-12-09T00:00:00.000Z',
};

function envelope(payload: unknown): Response {
  return Response.json({ choices: [{ message: { content: JSON.stringify(payload) } }] });
}

function queueFetch(payloads: unknown[]) {
  const queue = [...payloads];
  const mock = vi.fn().mockImplementation(() => {
    const next = queue.shift();
    if (!next) throw new Error('unexpected-extra-fetch');
    return Promise.resolve(envelope(next));
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('User Intent → Intent Contract → existing Planner → Shadow Evaluator', () => {
  it.each([
    { prompt: 'Read status.md and summarize the current status', lang: 'en' as const },
    { prompt: 'اقرأ status.md ولخّص الحالة الحالية بوضوح', lang: 'ar' as const },
  ])('يثبت العقد ويصدر تقريرًا كاملاً بلا مخطط جديد: $lang', async ({ prompt, lang }) => {
    const contract = compileShadowIntentContract(prompt);
    const mock = queueFetch([
      {
        action: 'tool_call',
        tool: 'read_file',
        args: { path: 'status.md' },
        contractHash: contract.contractHash,
        intentLink: {
          contractHash: contract.contractHash,
          goal: true,
          scope: 'in',
          scopeRefs: ['scope-in-1'],
          criterionRefs: ['criterion-1'],
          outputRefs: ['output-1'],
        },
      },
      {
        action: 'final',
        thinking: 'done',
        content: 'All checks passed.',
        files: [],
        suggestions: [],
        contractHash: contract.contractHash,
      },
    ]);

    const result = await runAgentLoop(prompt, lang, SETTINGS, [FILE]);

    expect(mock).toHaveBeenCalledTimes(2);
    expect(result?.toolCalls[0].tool).toBe('read_file');
    expect(result?.toolCalls[0].status).toBe('completed');
    expect(result?.intentAlignment).toMatchObject({
      shadow: true,
      advisory: true,
      wouldBlock: false,
      verdict: 'ALIGNED',
      contractHash: contract.contractHash,
      contractHashStable: true,
      issues: [],
    });
    expect(result?.terminalOutput?.join('\n')).toContain('intent alignment (shadow): ALIGNED');
    expect(result?.terminalOutput?.join('\n')).toContain('advisory — no enforcement');
    // نجاح read_file يثبت أن الملاحظة حدثت، لكنه لا يثبت نجاح الهدف نفسه.
    expect(result?.evidenceDecision).toMatchObject({
      shadow: true,
      advisory: true,
      wouldBlock: false,
      verdict: 'UNPROVEN',
      summary: { claims: 1, proven: 0, unproven: 1, evidence: 1 },
    });
    expect(result?.evidenceDecision?.evidence[0]).toMatchObject({
      provenance: { sourceType: 'tool-observation' },
      integrity: { algorithm: 'sha256', status: 'valid' },
      verification: { method: 'tool-outcome', status: 'passed' },
      strong: false,
    });
    expect(JSON.stringify(result?.evidenceDecision)).not.toContain(FILE.content);
    expect(result?.taskLifecycle).toMatchObject({
      shadow: true,
      advisory: true,
      executionAuthorized: false,
      runnerStatePresent: false,
      snapshot: {
        state: 'NEEDS_REVIEW',
        bindings: {
          contractHash: contract.contractHash,
          evidenceVerdict: 'UNPROVEN',
        },
      },
      audit: { valid: true, executionAuthorized: false },
    });
    expect(result?.taskLifecycle?.snapshot.events.map((event) => event.toState)).toEqual([
      'RECEIVED',
      'CONTRACTED',
      'PLANNED',
      'SHADOW_REVIEWED',
      'EVIDENCE_REVIEW',
      'NEEDS_REVIEW',
    ]);
    expect(result?.terminalOutput?.join('\n')).toContain(
      'task lifecycle (shadow): NEEDS_REVIEW'
    );
    expect(result?.terminalOutput?.join('\n')).toContain(
      'internal integrity VALID · external anchor UNVERIFIED'
    );
    expect(JSON.stringify(result?.taskLifecycle)).not.toContain(FILE.content);
  });

  it('رصد خطوة خارج النطاق لا يمنع نفس خطوة المخطط ولا يغير صلاحياتها', async () => {
    const prompt = 'Read status.md and summarize it';
    const contract = compileShadowIntentContract(prompt);
    queueFetch([
      {
        action: 'tool_call',
        tool: 'read_file',
        args: { path: 'status.md' },
        contractHash: contract.contractHash,
        intentLink: {
          contractHash: contract.contractHash,
          goal: true,
          scope: 'out',
          scopeRefs: ['scope-out-1'],
          criterionRefs: ['criterion-1'],
          outputRefs: ['output-1'],
        },
      },
      {
        action: 'final',
        content: 'Done despite the advisory finding.',
        thinking: '',
        files: [],
        suggestions: [],
        contractHash: contract.contractHash,
      },
    ]);

    const result = await runAgentLoop(prompt, 'en', SETTINGS, [FILE]);

    expect(result?.toolCalls[0]).toMatchObject({ tool: 'read_file', status: 'completed' });
    expect(result?.content).toContain('Done despite');
    expect(result?.intentAlignment?.wouldBlock).toBe(false);
    expect(result?.intentAlignment?.issues).toContainEqual({
      code: 'OUT_OF_SCOPE_STEP',
      stepId: 'step-1',
    });
  });

  it('غياب كل metadata يبقى finding استشاريًا ولا يحوّل النجاح إلى فشل', async () => {
    queueFetch([
      { action: 'tool_call', tool: 'read_file', args: { path: 'status.md' } },
      { action: 'final', content: 'Read complete.', thinking: '', files: [], suggestions: [] },
    ]);

    const result = await runAgentLoop('Read status.md and report it', 'en', SETTINGS, [FILE]);

    expect(result?.toolCalls[0].status).toBe('completed');
    expect(result?.intentAlignment?.verdict).toBe('REVIEW');
    expect(result?.intentAlignment?.wouldBlock).toBe(false);
    expect(result?.intentAlignment?.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(['STEP_UNLINKED', 'CONTRACT_HASH_MISSING'])
    );
    expect(result?.evidenceDecision?.verdict).toBe('UNPROVEN');
    expect(result?.evidenceDecision?.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(['CLAIM_EVIDENCE_MISSING', 'CLAIM_UNSUPPORTED'])
    );
  });
});
