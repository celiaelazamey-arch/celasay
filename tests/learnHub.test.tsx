// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import LearnHubPage from '../src/app/learn/page';
import { aiHistory, totals as aiHistoryTotals } from '@/lib/aiHistory';
import { neuralNetwork, totals as neuralTotals } from '@/lib/neuralNetwork';
import { legendLaws, totals as legendTotals } from '@/lib/legendLaws';
import { aiRoadmap, totals as aiRoadmapTotals } from '@/lib/aiRoadmap';
import { rightTool, totals as rightToolTotals } from '@/lib/rightTool';
import { elzeroJourney, totals as elzeroTotals } from '@/lib/elzeroJourney';

/**
 * حارس صفحة تكامل النظام /learn — الفهرس الموحّد للمسارات الثلاثة:
 * كل عدد هنا من سجلات المسارات الحية، والترتيب رحلة مقصودة لا تجميع صفحات.
 */

describe('/learn — نظام التعلم الموحّد', () => {
  const entities: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    '#x27': "'",
  };
  const html = renderToStaticMarkup(createElement(LearnHubPage)).replace(
    /&(amp|lt|gt|quot|#x27);/g,
    (match, entity: string) => entities[entity] ?? match,
  );

  it('يربط المسارات الستة بترتيب رحلتها المقصود', () => {
    const i1 = html.indexOf('href="/learn/ai-history"');
    const i2 = html.indexOf('href="/learn/neural-network"');
    const i3 = html.indexOf('href="/learn/legend-laws"');
    const i4 = html.indexOf('href="/learn/ai-roadmap"');
    const i5 = html.indexOf('href="/learn/right-tool"');
    const i6 = html.indexOf('href="/learn/elzero-journey"');
    expect(i1).toBeGreaterThan(-1);
    expect(i2).toBeGreaterThan(i1);
    expect(i3).toBeGreaterThan(i2);
    expect(i4).toBeGreaterThan(i3);
    expect(i5).toBeGreaterThan(i4);
    expect(i6).toBeGreaterThan(i5);
  });

  it('الأعداد كلها من سجلات المسارات الحية لا من نص مكتوب', () => {
    const t1 = aiHistoryTotals();
    const t2 = neuralTotals();
    const t3 = legendTotals();
    const t4 = aiRoadmapTotals();
    const t5 = rightToolTotals();
    const t6 = elzeroTotals();
    expect(html).toContain(`${t1.eras} عصرًا`);
    expect(html).toContain(`${t2.chapters} فصول`);
    expect(html).toContain(`${t3.chapters} فصول`);
    expect(html).toContain(`${t4.chapters} فصول`);
    expect(html).toContain(`${t5.chapters} فصول`);
    expect(html).toContain(`${t6.chapters} فصول`);
    expect(html).toContain(`المختبرات: ${t1.labs}`);
    expect(html).toContain(`المجموع حتى الآن: ${t1.labs + t2.labs + t3.labs + t4.labs + t5.labs + t6.labs} مختبرًا`);
    expect(html).toContain(`موسومة «نص مفرّغ في اللقطة»: ${t1.transcriptEras}`);
    expect(html).toContain(`موسومة «نص مفرّغ في اللقطة»: ${t2.transcriptChapters}`);
    expect(html).toContain(`موسومة «نص مفرّغ في اللقطة»: ${t3.transcriptChapters}`);
    expect(html).toContain(`موسومة «نص مفرّغ في اللقطة»: ${t4.transcriptChapters}`);
    expect(html).toContain(`موسومة «نص مفرّغ في اللقطة»: ${t5.transcriptChapters}`);
    expect(html).toContain(`موسومة «نص مفرّغ في اللقطة»: ${t6.transcriptChapters}`);
    for (const duration of [t1.duration, t2.duration, t3.duration, t4.duration, t5.duration, t6.duration]) {
      expect(html).toContain(duration);
    }
  });

  it('يعرض عناوين الحلقات وبوابات الفحص الثلاث من السجلات', () => {
    for (const register of [aiHistory, neuralNetwork, legendLaws, aiRoadmap, rightTool, elzeroJourney]) {
      expect(html).toContain(register.meta.sourceTitle);
      expect(html).toContain(register.meta.checkCommand);
      expect(html).toContain(register.meta.channel);
    }
  });
});
