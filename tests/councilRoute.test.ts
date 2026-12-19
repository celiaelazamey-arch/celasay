// This suite exercises agent behavior independently of task persistence;
// task ownership, storage failures and route integration have dedicated tests.
vi.mock('@/lib/agentTaskStore', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/agentTaskStore')>(),
  resolveAgentTask: async () => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
}));

// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import React from 'react';
import { NextRequest } from 'next/server';
import { render, screen, cleanup } from '@testing-library/react';
import { POST as agentPost } from '../src/app/api/agent/route';
import CouncilPanel from '../src/components/CouncilPanel';
import { stubFetchWithAuth } from './helpers/authStub';
import type { CouncilRecord } from '../src/types/arena';

/**
 * مسار المجلس من الطلب إلى العرض.
 *
 * الحالتان اللتان يجب ألّا تنكسرا:
 *   1. **لا مزوّد ⇒ مجلس قالب كامل موسوم `simulated`**، لا خطأ ولا ادّعاء حياة.
 *   2. **عرض اللوحة يسمّي مصدر كل رأي** — مستخدم يرى ثلاثة آراء حقيقية وهمية
 *      مخلوطة بلا وسم هو مستخدم خُدع.
 */

function councilRequest(body: Record<string, unknown> = {}): NextRequest {
  return new NextRequest('http://localhost/api/agent', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer test-access-token-1234567890',
      origin: 'http://localhost',
    },
    body: JSON.stringify({ prompt: 'هل أبني تصدير ZIP؟', mode: 'council', lang: 'ar', ...body }),
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('/api/agent — وضع المجلس بلا مزوّد', () => {
  beforeEach(() => {
    // لا مفاتيح: المسار لا يستدعي نموذجًا، فيجب أن يعود مجلسًا قالبيًا لا خطأ.
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    vi.stubEnv('OPENAI_API_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('OPENROUTER_API_KEY', '');
    stubFetchWithAuth((url) => {
      throw new Error(`unexpected upstream call: ${url}`);
    });
  });

  it('يعيد ثلاثة مقاعد وقرارًا واحدًا بدل خطأ', async () => {
    const res = await agentPost(councilRequest());
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.council.opinions).toHaveLength(3);
    expect(data.council.opinions.map((o: { seat: string }) => o.seat)).toEqual([
      'architect',
      'auditor',
      'designer',
    ]);
    expect(['proceed', 'proceed-with-conditions', 'blocked', 'incomplete']).toContain(
      data.council.decision
    );
  });

  it('يوسم المجلس القالبي بصراحة: simulated + لا مقعد حقيقي', async () => {
    const res = await agentPost(councilRequest());
    const data = await res.json();
    expect(data.simulated).toBe(true);
    expect(data.council.liveSeats).toBe(0);
    expect(data.council.simulatedSeats).toBe(3);
    expect(data.modelLabel).toContain('all-template');
  });

  it('نصّ الرسالة يعلن القرار وسببه لا قائمة آراء فقط', async () => {
    const res = await agentPost(councilRequest());
    const data = await res.json();
    expect(data.content).toContain('قرار المجلس');
    expect(data.content).toContain('من قالب موسوم');
    expect(data.council.rationale.length).toBeGreaterThan(20);
  });

  it('لا يكتب ملفات: قرار المجلس كلامي', async () => {
    const res = await agentPost(councilRequest());
    const data = await res.json();
    expect(data.updatedFiles).toEqual([]);
  });

  it('الطلب الفارغ يُرفض قبل تشكيل أي مجلس', async () => {
    const res = await agentPost(councilRequest({ prompt: '   ' }));
    expect(res.status).toBe(400);
  });
});

const RECORD: CouncilRecord = {
  prompt: 'مشكلة',
  decision: 'blocked',
  rationale: 'اعتراض مانع من المدقق الأمني — حق الإيقاف.',
  liveSeats: 1,
  simulatedSeats: 2,
  opinions: [
    {
      seat: 'architect',
      seatNameAr: 'المعماري',
      seatNameEn: 'The Architect',
      content: 'بنية بسيطة تكفي.',
      simulated: false,
      source: 'claude-sonnet-4-6',
    },
    {
      seat: 'auditor',
      seatNameAr: 'المدقق الأمني',
      seatNameEn: 'The Security Auditor',
      content: 'خطر تسريب [blocking]',
      simulated: true,
      source: 'builtin-template',
      noteAr: 'قائمة تحقّق من قالب.',
    },
    {
      seat: 'designer',
      seatNameAr: 'مصمم التجربة',
      seatNameEn: 'The UX Designer',
      content: 'النتيجة أولًا.',
      simulated: true,
      source: 'builtin-template',
      noteAr: 'مبدأ من قالب.',
    },
  ],
};

describe('CouncilPanel — عرض لا يخدع', () => {
  it('يعرض القرار وسببه أولًا', () => {
    render(React.createElement(CouncilPanel, { council: RECORD, lang: 'ar' }));
    expect(screen.getByText(/قرار المجلس: موقوف/)).toBeTruthy();
    expect(screen.getByText(/حق الإيقاف/)).toBeTruthy();
  });

  it('يميّز الرأي الحقيقي عن القالبي بصريًا ولفظيًا', () => {
    render(React.createElement(CouncilPanel, { council: RECORD, lang: 'ar' }));
    expect(screen.getAllByText('قالب')).toHaveLength(2);
    expect(screen.getByText('نموذج حقيقي')).toBeTruthy();
  });

  it('يعرض اسم النموذج الذي أنتج الرأي الحقيقي', () => {
    render(React.createElement(CouncilPanel, { council: RECORD, lang: 'ar' }));
    expect(screen.getByText('claude-sonnet-4-6')).toBeTruthy();
  });

  it('يعلن عدّ الآراء الحقيقية والقالبية', () => {
    render(React.createElement(CouncilPanel, { council: RECORD, lang: 'ar' }));
    expect(screen.getByText(/من نموذج حقيقي: 1/)).toBeTruthy();
  });

  it('يعمل بالإنجليزية أيضًا', () => {
    render(React.createElement(CouncilPanel, { council: RECORD, lang: 'en' }));
    expect(screen.getByText(/Council decision: Blocked/)).toBeTruthy();
    expect(screen.getByText('The Security Auditor')).toBeTruthy();
  });
});

describe('/api/agent — مجلس مختلط (مزوّد حقيقي)', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    vi.stubEnv('OPENAI_API_KEY', 'test-openai-key');
  });

  it('المقعد الحي يُوسم بنموذجه والقرار يُحسب من وسومه', async () => {
    stubFetchWithAuth(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    '[blocking] لا تخزّن مفتاح الخدمة في العميل.\n[condition] سجّل الحدود.',
                },
              },
            ],
            model: 'openai/gpt-4o-mini',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
    );
    const res = await agentPost(councilRequest());
    const data = await res.json();
    // كل المقاعد تعود من نفس المزوّد المهيّأ: أي أن المسار الحي يعمل، والوسم
    // `[blocking]` يُجمّد القرار كما في المسار القالبي بالضبط.
    expect(data.council.liveSeats).toBeGreaterThan(0);
    expect(data.council.decision).toBe('blocked');
    expect(data.simulated).toBe(false);
  });

  it('اختيار المستخدم الصريح يصل إلى الطلب الفعلي لكل مقعد', async () => {
    // نموذج Gemini يختار مزوّد Gemini: مفتاحه وحده لا مفتاح OpenAI.
    vi.stubEnv('GEMINI_API_KEY', 'test-gemini-key');
    const sentModels: string[] = [];
    stubFetchWithAuth((url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
      if (body.model) sentModels.push(body.model);
      return Promise.resolve(
        new Response(
          JSON.stringify({ choices: [{ message: { content: 'رأي بلا اعتراض.' } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });
    const res = await agentPost(
      councilRequest({ modelId: 'gemini-3.6-flash', prompt: 'سؤال بلا سياق مميز' })
    );
    const data = await res.json();
    // كان `modelId: 'auto'` مثبَّتًا في المسار: اختيار المستخدم كان يُهمَل.
    expect(sentModels.length).toBe(3);
    expect(new Set(sentModels)).toEqual(new Set(['gemini-3.6-flash']));
    expect(data.council.routing.every((r: { routed: boolean }) => r.routed === false)).toBe(true);
  });
});

describe('/api/agent — ذاكرة القرار عبر المسار', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    vi.stubEnv('OPENAI_API_KEY', 'test-openai-key');
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('OPENROUTER_API_KEY', '');
  });

  it('القرار السابق يظهر في طلب كل مقعد (لا في نصّ الرد فقط)', async () => {
    const bodies: string[] = [];
    stubFetchWithAuth((url, init) => {
      bodies.push(String(init?.body ?? ''));
      return Promise.resolve(
        new Response(
          JSON.stringify({ choices: [{ message: { content: 'رأي بلا اعتراض.' } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });
    const res = await agentPost(
      councilRequest({
        prompt: 'أعد تقييم تصدير ZIP',
        priorDecisions: [
          {
            decision: 'blocked',
            rationale: 'اعتراض مانع من المدقق الأمني — حق الإيقاف.',
            prompt: 'أضف تصدير ZIP',
            decidedAt: '2026-12-09T00:00:00.000Z',
          },
        ],
      })
    );
    expect(res.status).toBe(200);
    expect(bodies).toHaveLength(3);
    // ثلاثة مقاعد = ثلاثة طلبات، كلها تحمل القرار السابق.
    for (const body of bodies) {
      expect(body).toContain('blocked');
      expect(body).toContain('حق الإيقاف');
    }
  });

  it('بيانات شخصية في سبب القرار تُنزع قبل الإرسال', async () => {
    const bodies: string[] = [];
    stubFetchWithAuth((url, init) => {
      bodies.push(String(init?.body ?? ''));
      return Promise.resolve(
        new Response(
          JSON.stringify({ choices: [{ message: { content: 'رأي.' } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });
    await agentPost(
      councilRequest({
        prompt: 'سؤال عادي',
        priorDecisions: [
          {
            decision: 'blocked',
            rationale: 'راجع البريد ahmed@example.com قبل التنفيذ',
            prompt: 'طلب',
            decidedAt: '',
          },
        ],
      })
    );
    const joined = bodies.join('\n');
    expect(joined).not.toContain('ahmed@example.com');
    expect(joined).toMatch(/\[EMAIL_\d+\]/);
  });

  it('بلا قرارات سابقة لا يُضاف سطر ذاكرة', async () => {
    const bodies: string[] = [];
    stubFetchWithAuth((url, init) => {
      bodies.push(String(init?.body ?? ''));
      return Promise.resolve(
        new Response(
          JSON.stringify({ choices: [{ message: { content: 'رأي.' } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });
    await agentPost(councilRequest({ prompt: 'أول سؤال' }));
    for (const body of bodies) expect(body).not.toContain('القرار السابق في هذه الجلسة');
  });
});

describe('المحرك المدمج — وضع المجلس لا يسقط إلى ردّ عادي', () => {
  it('runBuiltinAgent(mode=council) يعيد ثلاثة مقاعد وقرارًا موسومًا', async () => {
    const { runBuiltinAgent } = await import('../src/lib/agentEngine');
    const result = runBuiltinAgent('هل أبني تصدير ZIP؟', 'ar', 'council', 'auto', []);
    expect(result.simulated).toBe(true);
    expect(result.modelLabel).toContain('Council');
    expect(result.content).toContain('قرار المجلس');
    expect(result.content).toContain('من قالب موسوم: **3**');
    expect((result.terminalOutput ?? []).join('\n')).toContain('template seat(s)');
    expect(result.updatedFiles).toEqual([]);
  });

  it('يعمل بالإنجليزية أيضًا', async () => {
    const { runBuiltinAgent } = await import('../src/lib/agentEngine');
    const result = runBuiltinAgent('should I add ZIP export?', 'en', 'council', 'auto', []);
    expect(result.content).toContain('Council decision');
    expect(result.content).toContain('labelled template');
  });
});
