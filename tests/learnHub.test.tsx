// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import LearnHubPage from '../src/app/learn/page';
import { aiHistory, totals as aiHistoryTotals } from '@/lib/aiHistory';
import { neuralNetwork, totals as neuralTotals } from '@/lib/neuralNetwork';
import { legendLaws, totals as legendTotals } from '@/lib/legendLaws';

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

  it('يربط المسارات الثلاثة بترتيب رحلتها المقصود', () => {
    const i1 = html.indexOf('href="/learn/ai-history"');
    const i2 = html.indexOf('href="/learn/neural-network"');
    const i3 = html.indexOf('href="/learn/legend-laws"');
    expect(i1).toBeGreaterThan(-1);
    expect(i2).toBeGreaterThan(i1);
    expect(i3).toBeGreaterThan(i2);
  });

  it('الأعداد كلها من سجلات المسارات الحية لا من نص مكتوب', () => {
    const t1 = aiHistoryTotals();
    const t2 = neuralTotals();
    const t3 = legendTotals();
    expect(html).toContain(`${t1.eras} عصرًا`);
    expect(html).toContain(`${t2.chapters} فصول`);
    expect(html).toContain(`${t3.chapters} فصول`);
    expect(html).toContain(`المختبرات: ${t1.labs}`);
    expect(html).toContain(`المجموع حتى الآن: ${t1.labs + t2.labs + t3.labs} مختبرًا`);
    expect(html).toContain(`موسومة «نص مفرّغ في اللقطة»: ${t1.transcriptEras}`);
    expect(html).toContain(`موسومة «نص مفرّغ في اللقطة»: ${t2.transcriptChapters}`);
    expect(html).toContain(`موسومة «نص مفرّغ في اللقطة»: ${t3.transcriptChapters}`);
    for (const duration of [t1.duration, t2.duration, t3.duration]) {
      expect(html).toContain(duration);
    }
  });

  it('يعرض عناوين الحلقات وبوابات الفحص الثلاث من السجلات', () => {
    for (const register of [aiHistory, neuralNetwork, legendLaws]) {
      expect(html).toContain(register.meta.sourceTitle);
      expect(html).toContain(register.meta.checkCommand);
      expect(html).toContain(register.meta.channel);
    }
  });
});
