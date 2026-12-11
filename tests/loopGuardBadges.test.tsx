// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import LoopGuardBadges, {
  extractLoopGuardFlags,
  guardLinesFrom,
} from '../src/components/LoopGuardBadges';

/**
 * الحراس يُصدرون أسطرًا في `terminalOutput`، وتلك الأسطر كانت تُدفن في تبويب
 * المحطة. هنا يُقاس أن الشارة **تُشتق من النص الحقيقي** وأنها لا تختلق «آمنًا».
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const line = (body: string) => `⚠ ${body}`;

describe('استخراج أعلام الحراس من النص', () => {
  it('سطر فارغ أو نظيف = صفر أعلام', () => {
    const flags = extractLoopGuardFlags(['$ agent loop · 2 step(s)', 'read_file → 12 chars']);
    expect(flags).toEqual({
      staleChanged: 0,
      staleUnverified: 0,
      planDrift: 0,
      oscillation: 0,
      planShadow: 0,
    });
  });

  it('«تغيّر» و«لم يُعلن» لا يُخلطان في عدّاد واحد', () => {
    const flags = extractLoopGuardFlags([
      line('stale-state write [changed]: a.js — file changed'),
      line('stale-state write [unverified-basis]: b.js — basis unverified'),
    ]);
    expect(flags.staleChanged).toBe(1);
    expect(flags.staleUnverified).toBe(1);
  });

  it('سطر قديم بلا وسم يُحسب تحفّظًا لا جزمًا', () => {
    // سجلات محفوظة قبل إضافة الوسم: لا نستنتج «تغيّر» مما لا يقوله.
    const flags = extractLoopGuardFlags([line('stale-state write: a.js — stale snapshot')]);
    expect(flags.staleChanged).toBe(0);
    expect(flags.staleUnverified).toBe(1);
  });

  it('تعدّد الأسطر يُجمع بالعدد الصحيح', () => {
    const flags = extractLoopGuardFlags([
      line('plan drift: skipped s2'),
      line('plan drift: reordered'),
      line('loop-oscillation: re-entered a:1'),
      line('plan shadow: unknown-tool'),
    ]);
    expect(flags.planDrift).toBe(2);
    expect(flags.oscillation).toBe(1);
    expect(flags.planShadow).toBe(1);
  });

  it('سطر لا يبدأ بعلامة التنبيه لا يُحسب', () => {
    // مهم: الأسطر التي *تذكر* الإنذار في نص عادي ليست إنذارًا.
    expect(extractLoopGuardFlags(['the log says stale-state write [changed]'])).toEqual(
      expect.objectContaining({ staleChanged: 0 })
    );
  });
});

describe('الشارة في الواجهة', () => {
  it('سجل نظيف = لا شارة إطلاقًا (لا «آمن» مختلق)', () => {
    const { container } = render(
      <LoopGuardBadges lines={['$ agent loop · 1 step(s)']} lang="ar" />
    );
    expect(container.firstChild).toBeNull();
    expect(screen.queryByTestId('loop-guard-badges')).toBeNull();
  });

  it('「تغيّر」 يظهر بلون الخطر وبنصّه', () => {
    render(
      <LoopGuardBadges lines={[line('stale-state write [changed]: a.js — file changed')]} lang="ar" />
    );
    const badge = screen.getByTestId('guard-stale-changed');
    expect(badge.textContent).toContain('1 كتابة على حالة قديمة');
    // "changed" is danger: it must carry the brand red (the previous hue name
    // was the template's rose; the guard checks the semantic, not the swatch).
    expect(badge.className).toMatch(/brand-red|rose/);
  });

  it('「لم يُعلن」 يظهر بلون التحفّظ لا بلون الخطر', () => {
    render(
      <LoopGuardBadges lines={[line('stale-state write [unverified-basis]: a.js')]} lang="ar" />
    );
    const badge = screen.getByTestId('guard-stale-unverified');
    expect(badge.className).toContain('amber');
    expect(screen.queryByTestId('guard-stale-changed')).toBeNull();
  });

  it('التذبذب يُترجم إلى «أوقف الاستنزاف» لا إلى عطل', () => {
    render(<LoopGuardBadges lines={[line('loop-oscillation: re-entered a:1')]} lang="ar" />);
    expect(screen.getByTestId('guard-oscillation').textContent).toContain('تذبذب');
  });

  it('الإنجليزية تعمل أيضًا', () => {
    render(
      <LoopGuardBadges
        lines={[line('plan drift: skipped s2'), line('stale-state write [changed]: a.js')]}
        lang="en"
      />
    );
    expect(screen.getByTestId('guard-plan-drift').textContent).toContain('plan drift');
    expect(screen.getByTestId('guard-stale-changed').textContent).toContain('stale-state write');
  });
});

describe('الاقتطاع عند حدود الواجهة (guardLinesFrom)', () => {
  it('نص غير مصفوفة = لا شيء', () => {
    expect(guardLinesFrom(undefined)).toBeUndefined();
    expect(guardLinesFrom('⚠ stale-state write')).toBeUndefined();
    expect(guardLinesFrom(null)).toBeUndefined();
  });

  it('سجل بلا إنذارات = لا شيء (لا شارة فارغة)', () => {
    expect(guardLinesFrom(['$ agent loop · 1 step(s)', 'read_file → ok'])).toBeUndefined();
  });

  it('أسطر الإنذار تُقتطف وحدها بترتيبها', () => {
    const out = guardLinesFrom([
      '$ agent loop · 2 step(s)',
      '⚠ stale-state write [changed]: a.js — x',
      'read_file → ok',
      '⚠ plan drift: skipped s2',
    ]);
    expect(out).toEqual([
      '⚠ stale-state write [changed]: a.js — x',
      '⚠ plan drift: skipped s2',
    ]);
  });

  it('عناصر غير نصية في المصفوفة لا تُسقط الاقتطاع', () => {
    const out = guardLinesFrom([null, 42, '⚠ loop-oscillation: a:1']);
    expect(out).toEqual(['⚠ loop-oscillation: a:1']);
  });
});

/**
 * السلسلة الكاملة: الحلقة الحقيقية تُصدر السطر ← الواجهة تقتطفه ← الشارة تعرضه.
 * اختبار الوحدة وحده لا يثبت أن السلسلة موصولة؛ هذا يثبتها.
 */
describe('من الحلقة الحقيقية إلى الشارة', () => {
  it('إنذار كتابة على حالة قديمة يمتد من runAgentLoop إلى شارة معروضة', async () => {
    const { runAgentLoop, contentFingerprint } = await import('../src/lib/agentEngine');
    const envelope = (o: unknown): Response =>
      Response.json({ choices: [{ message: { content: JSON.stringify(o) } }] });
    const queue: (() => Response)[] = [
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { path: 'a.js' } }),
      () =>
        envelope({
          action: 'final',
          thinking: 't',
          content: 'c',
          files: [
            { path: 'a.js', content: 'y = 2', basedOn: contentFingerprint('نص مختلف') },
          ],
          suggestions: [],
        }),
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => Promise.resolve(queue.shift()!()))
    );

    const result = await runAgentLoop(
      'x',
      'ar',
      { provider: 'openai', apiKey: 'k', baseUrl: '', customModel: '' },
      [
        {
          path: 'a.js',
          content: 'x = 1',
          originalContent: '',
          language: 'javascript',
          updatedAt: '2026-12-07T00:00:00.000Z',
        },
      ]
    );

    const lines = guardLinesFrom(result?.terminalOutput);
    expect(lines).toHaveLength(1);
    render(<LoopGuardBadges lines={lines ?? []} lang="ar" />);
    expect(screen.getByTestId('guard-stale-changed').textContent).toContain(
      '1 كتابة على حالة قديمة'
    );

    // والسجل نفسه يحمل السطر — فلا يُدّعى عرض ما لا وجود له.
    expect((result?.terminalOutput ?? []).join('\n')).toMatch(
      /stale-state write \[changed\] path-sha256:[a-f0-9]{64}/
    );
  });
});
