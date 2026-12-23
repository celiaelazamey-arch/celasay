import { afterEach, describe, expect, it, vi } from 'vitest';

import { proposePlanSteps, runAgentLoop } from '@/lib/agentEngine';
import { approvePlan, planFingerprint, type PlanStep } from '@/lib/planVerifier';
import type { ApiSettings, WorkspaceFile } from '@/types/arena';

/**
 * المرحلة 2 (§10) — بطاقة الخطة/اعتماد النسخة في حلقة الوكيل، خلف علم.
 *
 * العقد: `planCardEnabled` مطفأ افتراضيًا فيبقى المسار القديم حرفيًا. عند
 * التفعيل، أدوات اليوم كلها قراءة لا تتطلب اعتمادًا (عقود المرحلة 1) فلا
 * يتغير سلوكها؛ ودلالة «بلا اعتماد ⟵ لا تنفيذ» تُثبت على مستوى المُحقّق
 * (`planVerifier.test.ts`) لعقد يتطلب اعتمادًا صراحةً.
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
    updatedAt: '2026-12-07T00:00:00.000Z',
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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const readThenFinal = () => [
  () =>
    envelope({
      action: 'tool_call',
      tool: 'read_file',
      args: { path: 'app.js' },
      thinking: 'أقرأ الملف',
    }),
  () => envelope(finalEnv('راجعت الملف وهو سليم')),
];

describe('بطاقة الخطة في الحلقة (المرحلة 2) — خلف علم مطفأ افتراضيًا', () => {
  it('بلا أي خيارات: المسار القديم — الأداة تُنفَّذ وتكتمل', async () => {
    queueFetch(readThenFinal());
    const result = await runAgentLoop('راجع app.js', 'ar', SETTINGS, [
      makeFile('app.js', 'console.log(1)'),
    ]);
    expect(result).not.toBeNull();
    expect(result!.toolCalls).toHaveLength(1);
    expect(result!.toolCalls[0].status).toBe('completed');
    expect(result!.content).toContain('راجعت الملف وهو سليم');
  });

  it('مع التفعيل وبلا اعتماد: أداة قراءة (لا تتطلب اعتمادًا) تُنفَّذ كالمعتاد', async () => {
    queueFetch(readThenFinal());
    const result = await runAgentLoop('راجع app.js', 'ar', SETTINGS, [
      makeFile('app.js', 'console.log(1)'),
    ], { planCardEnabled: true });
    expect(result!.toolCalls[0].status).toBe('completed');
    expect(result!.content).toContain('راجعت الملف وهو سليم');
  });

  it('مع التفعيل واعتماد غير مطابق: القراءة لا تتوقف (لا APPROVAL_REQUIRED لعقد قراءة)', async () => {
    queueFetch(readThenFinal());
    const result = await runAgentLoop('راجع app.js', 'ar', SETTINGS, [
      makeFile('app.js', 'console.log(1)'),
    ], { planCardEnabled: true, planApproval: { fingerprint: 'stale0000000000' } });
    expect(result!.toolCalls[0].status).toBe('completed');
  });

  it('العلم مطفأ + اعتماد وهمي: لا أثر إطلاقًا (تجاهل كامل)', async () => {
    queueFetch(readThenFinal());
    const result = await runAgentLoop('راجع app.js', 'ar', SETTINGS, [
      makeFile('app.js', 'console.log(1)'),
    ], { planCardEnabled: false, planApproval: { fingerprint: 'stale0000000000' } });
    expect(result!.toolCalls[0].status).toBe('completed');
    expect(result!.content).toContain('راجعت الملف وهو سليم');
  });
});

function makeDriveStub() {
  const seen: string[] = [];
  const search = vi.fn(async (query: string) => {
    seen.push(query);
    return {
      available: true,
      matches: [
        {
          driveFileId: 'f1',
          name: 'تقرير.md',
          mimeType: 'text/markdown',
          webViewLink: null,
          excerpt: 'ملخص التقرير',
          source: 'workspace-sync' as const,
          similarity: 0.9,
        },
      ],
    };
  });
  return { search, calls: () => [...seen] };
}

describe('المرحلة 2 — تنفيذ خطة معتمدة مباشرة (approvedSteps)', () => {
  const STEPS: PlanStep[] = [
    { stepId: 's1', toolName: 'read_file', params: { path: 'app.js' }, dependsOn: [] },
    { stepId: 's2', toolName: 'search_drive_index', params: { query: 'تقرير' }, dependsOn: ['s1'] },
  ];
  const FILES = [makeFile('app.js', 'console.log(1)')];

  it('اعتماد مطابق: تُنفَّذ الخطوات كما اعتُمدت ثم يُلخَّص النموذج', async () => {
    const drive = makeDriveStub();
    queueFetch([() => envelope(finalEnv('لخّصت النتائج المعتمدة'))]);
    const result = await runAgentLoop('لخص', 'ar', SETTINGS, FILES, {
      planCardEnabled: true,
      planApproval: approvePlan(STEPS),
      approvedSteps: STEPS,
      driveSearch: drive,
    });
    expect(result!.toolCalls).toHaveLength(2);
    expect(result!.toolCalls.every((t) => t.status === 'completed')).toBe(true);
    expect(drive.calls()).toEqual(['تقرير']);
    expect(result!.content).toContain('لخّصت النتائج المعتمدة');
  });

  it('خطة معدّلة بعد الاعتماد: صفر تنفيذ وصفر نداءات أدوات (إلغاء ضمني للاعتماد)', async () => {
    const drive = makeDriveStub();
    const { bodies } = queueFetch([]);
    const tampered = STEPS.map((s) =>
      s.stepId === 's2' ? { ...s, params: { query: 'استعلام مختلف' } } : s
    );
    const result = await runAgentLoop('لخص', 'ar', SETTINGS, FILES, {
      planCardEnabled: true,
      planApproval: approvePlan(STEPS),
      approvedSteps: tampered,
      driveSearch: drive,
    });
    expect(result!.toolCalls).toHaveLength(0);
    expect(drive.calls()).toEqual([]);
    expect(bodies).toHaveLength(0);
    expect(result!.content).toContain('غير مطابق لنسخة الخطة الحالية');
  });

  it('بلا اعتماد إطلاقًا مع خطوات مرفقة: لا تنفيذ (معادل الإلغاء في الخادم)', async () => {
    const drive = makeDriveStub();
    queueFetch([]);
    const result = await runAgentLoop('لخص', 'ar', SETTINGS, FILES, {
      planCardEnabled: true,
      approvedSteps: STEPS,
      driveSearch: drive,
    });
    expect(result!.toolCalls).toHaveLength(0);
    expect(drive.calls()).toEqual([]);
    expect(result!.content).toContain('غير مطابق لنسخة الخطة الحالية');
  });

  it('العلم مطفأ: approvedSteps تُتجاهل والحلقة التفاعلية القديمة تعمل', async () => {
    const drive = makeDriveStub();
    queueFetch(readThenFinal());
    const result = await runAgentLoop('راجع app.js', 'ar', SETTINGS, FILES, {
      planApproval: approvePlan(STEPS),
      approvedSteps: STEPS,
      driveSearch: drive,
    });
    expect(result!.toolCalls[0].status).toBe('completed');
    expect(drive.calls()).toEqual([]);
    expect(result!.content).toContain('راجعت الملف وهو سليم');
  });
});

describe('المرحلة 2 — اقتراح خطة بلا تنفيذ (proposePlanSteps)', () => {
  it('يُعيد خطوات صالحة فقط ببصمة مطابقة لما سيُعرض ويُعتمَد', async () => {
    queueFetch([
      () =>
        envelope(
          JSON.stringify({
            steps: [
              { tool: 'read_file', args: { path: 'app.js' } },
              { tool: 'bogus_tool', args: {} },
              { tool: 'read_file', args: {} },
            ],
          })
        ),
    ]);
    const proposal = await proposePlanSteps('راجع app.js', 'ar', SETTINGS, [
      makeFile('app.js', 'console.log(1)'),
    ]);
    expect(proposal).not.toBeNull();
    expect(proposal!.steps).toHaveLength(1);
    expect(proposal!.steps[0].toolName).toBe('read_file');
    expect(proposal!.steps[0].stepId).toBe('s1');
    expect(proposal!.fingerprint).toBe(planFingerprint(proposal!.steps));
    expect(proposal!.problems).toEqual([]);
  });

  it('بلا مفتاح مزود: null (تراجع آمن للمسار القديم)', async () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('OPENROUTER_API_KEY', '');
    const proposal = await proposePlanSteps(
      'راجع app.js',
      'ar',
      { provider: 'openai', apiKey: '', baseUrl: '', customModel: '' },
      []
    );
    expect(proposal).toBeNull();
  });
});
