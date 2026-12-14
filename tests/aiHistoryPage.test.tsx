// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import AiHistoryPage from '../src/app/learn/ai-history/page';
import { aiHistory, erasByRank, totals } from '@/lib/aiHistory';

/**
 * حارس صفحة /learn/ai-history — نفس عقد الوثائقيات الأخرى في هذا المستودع:
 * لا رقم بلا ملف، والغياب يُعلَن. هنا الغياب الأهم معلن مرتين: انقطاع النص
 * المفرّغ عند ELIZA (1966)، وحدود كل مختبر مصغّر.
 */

describe('/learn/ai-history — سحر بايثون', () => {
  const entities: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    '#x27': "'",
  };
  const html = renderToStaticMarkup(createElement(AiHistoryPage)).replace(
    /&(amp|lt|gt|quot|#x27);/g,
    (match, entity: string) => entities[entity] ?? match,
  );

  it('العصور الأحد عشر كاملة بعناوينها ومختبراتها', () => {
    for (const era of erasByRank()) {
      expect(html).toContain(era.titleAr);
      expect(html).toContain(era.titleEn);
      expect(html).toContain(era.lab.path);
      expect(html).toContain(era.lab.command);
    }
    const t = totals();
    expect(html).toContain(`${t.eras} عصرًا`);
    expect(html).toContain(`${t.labs} مختبرات`);
  });

  it('طبقتا الصدق معلنتان: ما في الفيديو، والسر البرمجي، وحدّ المعلومة', () => {
    expect(html).toContain('ما يقوله الفيديو');
    expect(html).toContain('السر البرمجي');
    expect(html).toContain('المختبر الحي — شغّله بنفسك');
    expect(html).toContain('حدّ المعلومة');
    expect(html).toContain('نص مفرّغ في اللقطة');
    expect(html).toContain('وصف الفيديو');
    expect(html).toContain('خلفية قياسية موثّقة');
  });

  it('طريق التعلم وقاموس الأسرار معروضان', () => {
    expect(html).toContain('طريق التعلم — خمس خطوات لكل عصر');
    expect(html).toContain('قاموس الأسرار البرمجية');
    expect(html).toContain('التوقع التالي (next-token)');
    expect(html).toContain('الشتاء (AI winter)');
  });

  it('حدود التغطية مكتوبة في الصفحة نفسها بأمر البوابة', () => {
    expect(html).toContain(aiHistory.meta.captureEvidence);
    expect(html).toContain('python3 tools/ai_history_engine.py --check');
    expect(html).toContain('ELIZA (1966)');
    expect(html).toContain('لا تحديث آلي');
    expect(html).toContain('docs/AI-HISTORY-PYTHON-MAGIC-AR.md');
    expect(html).toContain('21:45');
  });

  it('الأرقام تُقرأ من السجل لا من ثوابت مكتوبة', () => {
    const t = totals();
    expect(html).toContain(`${t.transcriptEras} عصور موسومة`);
  });
});
