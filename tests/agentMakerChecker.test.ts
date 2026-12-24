import { afterEach, describe, expect, it, vi } from 'vitest';

import { runAgentLoop } from '@/lib/agentEngine';
import { approvePlan, type PlanStep } from '@/lib/planVerifier';
import type { MakerCheckerClient } from '@/lib/makerChecker';
import type { ApiSettings, WorkspaceFile } from '@/types/arena';

/**
 * G2a — توصيل بوابة Maker–Checker في حلقة الوكيل.
 *
 * حدّ صادق موثق: كل أدوات الحلقة الحالية `READ_ONLY` ولا تحمل
 * `requiresApproval`، لذا البوابة لا تُستدعى لها أبدًا اليوم (مثبت هنا
 * بمدقق دائم الرفض وحاسب استدعاءات). منطق الاستدعاء بذاته — بما فيه
 * الحظر عند رفض/فشل المدقق — مثبت بالكامل في `tests/makerChecker.test.ts`
 * بعقود اصطناعية حرجة؛ وأول أداة بمستوى `MUTATION_CRITICAL` أو
 * `requiresApproval` ترث البوابة تلقائيًا من نفس نقطة التوصيل هذه.
 */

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
    updatedAt: '2026-12-24T00:00:00.000Z',
  };
}

function envelope(payload: unknown): Response {
  return Response.json({
    choices: [
      { message: { content: typeof payload === 'string' ? payload : JSON.stringify(payload) } },
    ],
  });
}

const finalEnv = (content: string, files: unknown[] = []) => ({
  action: 'final',
  thinking: 'انتهيت',
  content,
  files,
  suggestions: [],
});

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

function readThenFinal() {
  return [
    () =>
      envelope({
        action: 'tool_call',
        tool: 'read_file',
        args: { path: 'app.js' },
        thinking: 'أقرأ الملف',
      }),
    () => envelope(finalEnv('راجعت الملف وهو سليم')),
  ];
}

const rejectingChecker: MakerCheckerClient = vi.fn(
  async ({ fingerprint }: { fingerprint: string }) =>
    JSON.stringify({ decision: 'reject', fingerprint, reasonCode: 'nope' })
);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.mocked(rejectingChecker).mockClear();
});

describe('Maker–Checker في الحلقة — لا مساس بالأدوات القرائية الحالية', () => {
  it('مدقق دائم الرفض + أداة قراءة: البوابة لا تُستدعى أصلًا والتنفيذ يتم كالمعتاد', async () => {
    queueFetch(readThenFinal());
    const result = await runAgentLoop('راجع app.js', 'ar', SETTINGS, [
      makeFile('app.js', 'console.log(1)'),
    ], { makerChecker: rejectingChecker });
    expect(result!.toolCalls[0].status).toBe('completed');
    expect(result!.content).toContain('راجعت الملف وهو سليم');
    expect(rejectingChecker).not.toHaveBeenCalled();
  });

  it('makerCheckerEnabled:true صراحة لا تغيّر شيئًا للأدوات القرائية', async () => {
    queueFetch(readThenFinal());
    const result = await runAgentLoop('راجع app.js', 'ar', SETTINGS, [
      makeFile('app.js', 'console.log(1)'),
    ], { makerCheckerEnabled: true, makerChecker: rejectingChecker });
    expect(result!.toolCalls[0].status).toBe('completed');
    expect(rejectingChecker).not.toHaveBeenCalled();
  });

  it('مسار الخطوات المعتمدة: أداة قراءة تُنفَّذ والمدقق لا يُستدعى', async () => {
    const { bodies } = queueFetch([() => envelope(finalEnv('نُفّذت الخطة'))]);
    const steps: PlanStep[] = [
      { stepId: 's1', toolName: 'read_file', params: { path: 'app.js' }, dependsOn: [] },
    ];
    const result = await runAgentLoop('لخّص app.js', 'ar', SETTINGS, [
      makeFile('app.js', 'console.log(1)'),
    ], {
      planCardEnabled: true,
      planApproval: approvePlan(steps),
      approvedSteps: steps,
      makerChecker: rejectingChecker,
    });
    expect(result!.toolCalls).toHaveLength(1);
    expect(result!.toolCalls[0].status).toBe('completed');
    expect(bodies[0]).toContain('approved_plan_results');
    expect(rejectingChecker).not.toHaveBeenCalled();
  });
});
