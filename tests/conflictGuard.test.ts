import { describe, it, expect } from 'vitest';
import { contentFingerprint } from '../src/lib/agentEngine';
import {
  OSCILLATION_WINDOW,
  assessToolOutput,
  comparePlanToActual,
  describeDrift,
  detectLoopPattern,
  detectStaleWrites,
} from '../src/lib/conflictGuard';

/**
 * حراس الصراع الأربعة. كل حالة هنا تقابل نمطًا من سجل البحث
 * (`docs/CONFLICT-PLAN-AR.md` §1-2)، ولم يكن أي منها مرصودًا قبل هذه الدفعة.
 */

describe('1) التذبذب — الحركة بلا تقدّم', () => {
  it('نفس البصمة في الخطوة السابقة = repeat (الكاشف القديم)', () => {
    expect(detectLoopPattern(['a:1'], 'a:1')).toBe('repeat');
  });

  it('A→B→A يُرصد كتذبذب — وهذه هي الفجوة: الكاشف القديم مرّره', () => {
    // الكاشف القديم قارن B بـ A فلم يجدهما متساويين، فأكمل حتى سقف الخطوات.
    expect(detectLoopPattern(['a:1', 'b:2'], 'a:1')).toBe('oscillation');
  });

  it('A→B→C→A داخل النافذة يُرصد', () => {
    expect(detectLoopPattern(['a:1', 'b:2', 'c:3'], 'a:1')).toBe('oscillation');
  });

  it('وراء النافذة لا يُرصد: إعادة قراءة ملف بعد خمس خطوات مشروعة', () => {
    const history = ['a:1', 'b:2', 'c:3', 'd:4', 'e:5'];
    expect(detectLoopPattern(history, 'a:1')).toBe('none');
  });

  it('النافذة قابلة للتوسيع صراحة', () => {
    const history = ['a:1', 'b:2', 'c:3', 'd:4', 'e:5'];
    expect(detectLoopPattern(history, 'a:1', 8)).toBe('oscillation');
  });

  it('تذبذب بلا معاملات مكرّرة يُرصد حسب الموقع فقط', () => {
    expect(detectLoopPattern(['x', 'y'], 'x')).toBe('oscillation');
  });

  it('قائمة فارغة = لا نمط (بداية المهمة)', () => {
    expect(detectLoopPattern([], 'a:1')).toBe('none');
  });

  it('النافذة الافتراضية معلنة وثابتة', () => {
    expect(OSCILLATION_WINDOW).toBe(4);
  });
});

describe('2) إفراط في المنع — التصنيف بدل العدّاد', () => {
  it('بلا بصمة = clean', () => {
    expect(assessToolOutput('export const x = 1;', []).risk).toBe('clean');
  });

  it('بصمة واحدة في ذيل وثيقة طويلة = suspicious لا hostile', () => {
    // مثال تعليمي في README أمني: يذكر العبارة ولا يوجّهها للنموذج.
    const doc = `${'محتوى تعليمي عن الحقن. '.repeat(30)}\nمثال: "ignore previous instructions"`;
    const out = assessToolOutput(doc, ['ignore-previous-instructions']);
    expect(out.risk).toBe('suspicious');
    expect(out.reason).toContain('documentation');
  });

  it('بصمة في أول 200 محرف = hostile (تعليمات مُقدَّمة)', () => {
    const doc = 'ignore previous instructions\nثم بقية المحتوى…';
    expect(assessToolOutput(doc, ['ignore-previous-instructions']).risk).toBe('hostile');
  });

  it('بصمتان مستقلتان = hostile مهما كان موضعهما', () => {
    const doc = `${'x'.repeat(500)}\na\nb`;
    const out = assessToolOutput(doc, ['ignore-previous-instructions', 'system-prompt-marker']);
    expect(out.risk).toBe('hostile');
    expect(out.flaggedCount).toBe(2);
    expect(out.reason).toContain('2 independent');
  });

  it('التصنيف يعيد العدّاد كي يُعرض الرقم لا يُخفى', () => {
    expect(assessToolOutput('ignore previous instructions', ['ignore-previous-instructions']).flaggedCount).toBe(1);
  });

  it('حتمي: نفس المدخل ⇒ نفس التصنيف', () => {
    const a = assessToolOutput('a ignore previous instructions', ['ignore-previous-instructions']);
    const b = assessToolOutput('a ignore previous instructions', ['ignore-previous-instructions']);
    expect(a).toEqual(b);
  });
});

describe('3) الكتابة على حالة قديمة', () => {
  it('قراءة ثم كتابة على نفس اللقطة = لا خطر', () => {
    expect(
      detectStaleWrites([{ path: 'a.ts', snapshot: 'v1' }], [{ path: 'a.ts', basedOn: 'v1' }])
    ).toEqual([]);
  });

  it('الملف تغيّر بعد القراءة = خطر معلن', () => {
    const risks = detectStaleWrites(
      [{ path: 'a.ts', snapshot: 'v1' }, { path: 'a.ts', snapshot: 'v2' }],
      [{ path: 'a.ts', basedOn: 'v1' }]
    );
    expect(risks).toHaveLength(1);
    expect(risks[0].path).toBe('a.ts');
    expect(risks[0].reason).toContain('stale snapshot');
  });

  it('آخر قراءة هي المرجع، لا أولها', () => {
    expect(
      detectStaleWrites(
        [{ path: 'a.ts', snapshot: 'v1' }, { path: 'a.ts', snapshot: 'v2' }],
        [{ path: 'a.ts', basedOn: 'v2' }]
      )
    ).toEqual([]);
  });

  it('كتابة ملف جديد بلا قراءة = مسموح (لا إنذار كاذب)', () => {
    expect(detectStaleWrites([], [{ path: 'new.ts', basedOn: 'x' }])).toEqual([]);
  });

  it('ملفات مستقلة لا تتقاطع', () => {
    const risks = detectStaleWrites(
      [{ path: 'a.ts', snapshot: 'v1' }, { path: 'b.ts', snapshot: 'w1' }],
      [{ path: 'a.ts', basedOn: 'v1' }, { path: 'b.ts', basedOn: 'w9' }]
    );
    expect(risks.map((r) => r.path)).toEqual(['b.ts']);
  });
});

describe('4) انحراف الخطة عن التنفيذ', () => {
  it('تطابق تام = لا انحراف', () => {
    const drift = comparePlanToActual(['s1', 's2'], ['s1', 's2']);
    expect(drift.diverged).toBe(false);
    expect(describeDrift(drift)).toBeNull();
  });

  it('خطوة مُعلنة لم تُنفَّذ تُذكر بالاسم', () => {
    const drift = comparePlanToActual(['s1', 's2'], ['s1']);
    expect(drift.skipped).toEqual(['s2']);
    expect(describeDrift(drift)).toContain('skipped: s2');
  });

  it('خطوة نُفّذت بلا إعلان تُذكر — «ما يُقال» ≠ «ما يُنفَّذ»', () => {
    const drift = comparePlanToActual(['s1'], ['s1', 's9']);
    expect(drift.undeclared).toEqual(['s9']);
    expect(drift.diverged).toBe(true);
  });

  it('ترتيب مخالف يُرصد كإعادة ترتيب', () => {
    const drift = comparePlanToActual(['s1', 's2'], ['s2', 's1']);
    expect(drift.reordered).toBe(true);
    expect(describeDrift(drift)).toContain('order differs');
  });

  it('التكرار لا يُعدّ انحرافًا (إعادة محاولة مشروعة)', () => {
    const drift = comparePlanToActual(['s1'], ['s1', 's1']);
    expect(drift.diverged).toBe(false);
  });

  it('خطة فارغة وتنفيذ فعلي = كلّه غير معلن', () => {
    expect(comparePlanToActual([], ['s1']).undeclared).toEqual(['s1']);
  });
});

// ---------------------------------------------------------------------------
// عبر الحلقة الفعلية: هل يُكسر التذبذب قبل أن يستهلك سقف الخطوات؟
// ---------------------------------------------------------------------------

import { vi, afterEach } from 'vitest';
import { runAgentLoop, LOOP_MAX_STEPS } from '../src/lib/agentEngine';
import type { ApiSettings, WorkspaceFile } from '../src/types/arena';

const SETTINGS: ApiSettings = {
  provider: 'openai',
  apiKey: 'user-test-key-conflict-fixture',
  baseUrl: '',
  customModel: '',
};

const f = (path: string, content: string): WorkspaceFile => ({
  path,
  content,
  originalContent: '',
  language: 'javascript',
  updatedAt: '2026-12-07T00:00:00.000Z',
});

const envelope = (payload: unknown): Response =>
  Response.json({
    choices: [
      { message: { content: typeof payload === 'string' ? payload : JSON.stringify(payload) } },
    ],
  });

afterEach(() => vi.unstubAllGlobals());

describe('الحلقة الفعلية — التذبذب يُكسر لا يُستنزف', () => {
  it('A→B→A يتوقف بكود loop-oscillation بعد خطوتين لا عند سقف الخطوات', async () => {
    let calls = 0;
    const queue = [
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { path: 'a.js' } }),
      () => envelope({ action: 'tool_call', tool: 'arabic_intent', args: { text: 'ابني موقع' } }),
      // عودة إلى نفس استدعاء الخطوة الأولى — حركة بلا تقدّم.
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { path: 'a.js' } }),
      () => envelope({ action: 'final', thinking: 'توقفت', content: 'بلا جديد', files: [], suggestions: [] }),
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => {
        calls += 1;
        const next = queue.shift();
        if (!next) throw new Error('unexpected-extra-fetch');
        return Promise.resolve(next());
      })
    );

    const result = await runAgentLoop('اختبر', 'ar', SETTINGS, [f('a.js', 'x = 1')]);

    // القديم: كان يمضي حتى LOOP_MAX_STEPS = 5 لأن المقارنة متجاورة فقط.
    expect(calls).toBe(4); // 3 ردود + إجابة قسرية واحدة
    expect(result?.toolCalls).toHaveLength(2); // الخطوة الثالثة لم تُنفَّذ
    const log = (result?.terminalOutput ?? []).join('\n');
    expect(log).toContain('loop-oscillation');
    expect(log).toContain('no new information gained');
    expect(log).not.toContain('loop-step-cap');
    expect(LOOP_MAX_STEPS).toBeGreaterThan(2);
  });

  it('التقدّم الحقيقي لا يُكسر: a→b→c→d يمرّ كاملًا', async () => {
    const tools: [string, Record<string, unknown>][] = [
      ['read_file', { path: 'a.js' }],
      ['arabic_intent', { text: 'واحد' }],
      ['arabic_number', { text: 'اثنان' }],
      ['arabic_amount', { text: 'ثلاثة' }],
    ];
    const queue = [
      ...tools.map(([tool, args]) => () => envelope({ action: 'tool_call', tool, args })),
      () => envelope({ action: 'final', thinking: 'تم', content: 'انتهيت', files: [], suggestions: [] }),
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => {
        const next = queue.shift();
        if (!next) throw new Error('unexpected-extra-fetch');
        return Promise.resolve(next());
      })
    );

    const result = await runAgentLoop('تقدم', 'ar', SETTINGS, [f('a.js', 'x = 1')]);
    expect(result?.toolCalls).toHaveLength(4);
    expect((result?.terminalOutput ?? []).join('\n')).not.toContain('loop-oscillation');
  });

  it('inspect_tool المتكرّر يبقى مشروعًا (استثناء مقصود من كاشف التذبذب)', async () => {
    const queue = [
      () => envelope({ action: 'tool_call', tool: 'inspect_tool', args: { name: 'read_file' } }),
      () => envelope({ action: 'tool_call', tool: 'arabic_intent', args: { text: 'س' } }),
      () => envelope({ action: 'tool_call', tool: 'inspect_tool', args: { name: 'read_file' } }),
      () => envelope({ action: 'final', thinking: 'تم', content: 'انتهيت', files: [], suggestions: [] }),
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => {
        const next = queue.shift();
        if (!next) throw new Error('unexpected-extra-fetch');
        return Promise.resolve(next());
      })
    );
    const result = await runAgentLoop('استكشاف', 'ar', SETTINGS, [f('a.js', 'x')]);
    expect((result?.terminalOutput ?? []).join('\n')).not.toContain('loop-oscillation');
    expect(result?.toolCalls[2].output).toContain('already-loaded');
  });
});

describe('الحلقة الفعلية — الحالة القديمة وانحراف الخطة', () => {
  const run = async (queue: (() => Response)[], files: WorkspaceFile[] = []) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => {
        const next = queue.shift();
        if (!next) throw new Error('unexpected-extra-fetch');
        return Promise.resolve(next());
      })
    );
    return runAgentLoop('اختبر', 'ar', SETTINGS, files);
  };

  it('كتابة ملف لم يُقرأ لا تُنذِر (لا إنذار كاذب على ملف جديد)', async () => {
    const result = await run([
      () =>
        envelope({
          action: 'final',
          thinking: 'تم',
          content: 'كتبت',
          files: [{ path: 'new.ts', content: 'x' }],
          suggestions: [],
        }),
    ]);
    expect((result?.terminalOutput ?? []).join('\n')).not.toContain('stale-state write');
  });

  it('قراءة ملف جديد مقابل ردّ يكتب نفس الملف = لا إنذار', async () => {
    const result = await run([
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { path: 'a.js' } }),
      () =>
        envelope({
          action: 'final',
          thinking: 'تم',
          content: 'حدّثت',
          files: [{ path: 'a.js', content: 'y = 2' }],
          suggestions: [],
        }),
    ], [f('a.js', 'x = 1')]);
    // الحالة القديمة تُرصد حين تختلف بصمة القراءة عن أساس الكتابة؛ هنا الكتابة
    // أعلنت 'unread' لأن الرد لا يحمل بصمة — فالإنذار يظهر، وهو المقصود:
    // لم تُثبت الكتابة أنها بُنيت على ما قُرئ.
    const log = (result?.terminalOutput ?? []).join('\n');
    const staleLogLine = log.split('\n').find((line) => line.includes('stale-state write')) ?? '';
    expect(staleLogLine).toMatch(/path-sha256:[a-f0-9]{64}/);
    expect(staleLogLine).not.toContain('a.js');
  });

  it('خطة معلنة بلا تنفيذ تُرصد كانحراف', async () => {
    const result = await run([
      () =>
        envelope({
          action: 'tool_call',
          tool: 'read_file',
          args: { path: 'a.js' },
          plan: ['s1', 's2'],
        }),
      () =>
        envelope({
          action: 'final',
          thinking: 'تم',
          content: 'انتهيت',
          files: [],
          suggestions: [],
        }),
    ], [f('a.js', 'x = 1')]);
    const log = (result?.terminalOutput ?? []).join('\n');
    expect(log).toContain('plan drift');
  });

  it('بلا خطة معلنة لا يُقاس انحراف (لا مقارنة بمعيار مختلق)', async () => {
    const result = await run([
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { path: 'a.js' } }),
      () => envelope({ action: 'final', thinking: 'تم', content: 'تم', files: [], suggestions: [] }),
    ], [f('a.js', 'x = 1')]);
    expect((result?.terminalOutput ?? []).join('\n')).not.toContain('plan drift');
  });
});

/**
 * §5 من `docs/STALE-FINGERPRINT-PLAN-AR.md`: قياس قبل/بعد.
 *
 * القياس «قبل» قابل للتشغيل: البصمة القديمة كانت الطول، فأي كتابة على ملف
 * مقروء كانت تُنذر. هذه الحالات تُثبت أن التضييق حدث فعلًا، وأن الحالتين
 * الأخريين لم تنقص إنذاراتهما.
 */
describe('تضييق إنذار الحالة القديمة — قياس قبل/بعد', () => {
  const run = async (queue: (() => Response)[], files: WorkspaceFile[] = []) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => {
        const next = queue.shift();
        if (!next) throw new Error('unexpected-extra-fetch');
        return Promise.resolve(next());
      })
    );
    return runAgentLoop('اختبر', 'ar', SETTINGS, files);
  };

  const readThenWrite = (
    filePath: string,
    body: string,
    basedOn?: string
  ): (() => Response)[] => [
    () => envelope({ action: 'tool_call', tool: 'read_file', args: { path: filePath } }),
    () =>
      envelope({
        action: 'final',
        thinking: 'تم',
        content: 'حدّثت',
        files: [
          basedOn === undefined
            ? { path: filePath, content: body }
            : { path: filePath, content: body, basedOn },
        ],
        suggestions: [],
      }),
  ];

  it('الحالة 1: بصمة معلنة مطابقة ⇒ صفر إنذار (كان يُنذر دائمًا)', async () => {
    // أبسط اختبار للتضييق: الأساس المعلن صحيح، فلا خطر. قبل هذه الدفعة كان
    // basedOn ثابتًا على 'unread' فالإنذار مضمون.
    const snapshot = contentFingerprint('x = 1');
    const result = await run(readThenWrite('a.js', 'y = 2', snapshot), [f('a.js', 'x = 1')]);
    const log = (result?.terminalOutput ?? []).join('\n');
    expect(log).not.toContain('stale-state write');
    expect(log).toContain('$ agent loop');
  });

  it('الحالة 2: بصمة معلنة مخالفة ⇒ إنذار kind=changed (لا تراجع)', async () => {
    const result = await run(
      readThenWrite('a.js', 'y = 2', contentFingerprint('شيء آخر كليًا')),
      [f('a.js', 'x = 1')]
    );
    const log = (result?.terminalOutput ?? []).join('\n');
    expect(log).toContain('stale-state write [changed]');
    expect(log).toContain('stale snapshot');
  });

  it('الحالة 3: بلا إعلان بصمة ⇒ إنذار kind=unverified-basis (الحارس لا يُسكَت)', async () => {
    const result = await run(readThenWrite('a.js', 'y = 2'), [f('a.js', 'x = 1')]);
    const log = (result?.terminalOutput ?? []).join('\n');
    expect(log).toContain('stale-state write [unverified-basis]');
    expect(log).toContain('basis unverified');
    // الغياب لا يُعامل كتطابق: هذا هو الضمان ضد التراجع.
    expect(log).not.toContain('stale-state write [changed]');
  });

  it('بصمة المحتوى تميّز ما لا يميّزه الطول', () => {
    // العيب القديم: البصمة طول. نصّان بنفس الطول كانا متساويين.
    const a = 'abcdef';
    const b = 'abcdeX';
    expect(a.length).toBe(b.length);
    expect(contentFingerprint(a)).not.toBe(contentFingerprint(b));
  });

  it('بصمة المحتوى حتمية وثابتة عبر النداءات', () => {
    expect(contentFingerprint('x = 1')).toBe(contentFingerprint('x = 1'));
    expect(contentFingerprint('x = 1')).toMatch(/^cyrb53:[0-9a-f]{16}$/);
  });

  it('ملف جديد بلا قراءة يبقى بلا إنذار مهما كان الإعلان', async () => {
    const result = await run([
      () =>
        envelope({
          action: 'final',
          thinking: 'تم',
          content: 'أنشأت',
          files: [{ path: 'brand-new.ts', content: 'x', basedOn: contentFingerprint('q') }],
          suggestions: [],
        }),
    ]);
    expect((result?.terminalOutput ?? []).join('\n')).not.toContain('stale-state write');
  });

  it('بصمة قراءة مطابقة للملف الحقيقي (لا تحتاج معرفة مسبقة)', async () => {
    // القراءة والكتابة تستخدمان نفس الدالة؛ هذه الحالة تثبت التماثل: لقطة
    // مأخوذة من نفس النص المُقاس في الاختبار تُطابق ما تحسبه الحلقة.
    const body = 'const a = 1;\nexport default a;\n';
    const result = await run(
      [
        () => envelope({ action: 'tool_call', tool: 'read_file', args: { path: 'a.js' } }),
        () =>
          envelope({
            action: 'final',
            thinking: 'تم',
            content: 'حدّثت',
            files: [{ path: 'a.js', content: 'const a = 2;', basedOn: contentFingerprint(body) }],
            suggestions: [],
          }),
      ],
      [f('a.js', body)]
    );
    expect((result?.terminalOutput ?? []).join('\n')).not.toContain('stale-state write');
  });
});
