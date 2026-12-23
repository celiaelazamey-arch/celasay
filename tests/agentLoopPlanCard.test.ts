import { afterEach, describe, expect, it, vi } from 'vitest';

import { runAgentLoop } from '@/lib/agentEngine';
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
