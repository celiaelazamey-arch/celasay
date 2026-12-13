// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import LegendLawsPage from '../src/app/learn/legend-laws/page';
import { legendLaws, chaptersByRank } from '@/lib/legendLaws';

/**
 * حارس صفحة /learn/legend-laws — نفس عقد المسارات الأخرى في هذا المستودع:
 * لا رقم بلا ملف، واتساق السجل مع الـHTML، وانقطاع التغطية معلن مرتين.
 */

describe('/learn/legend-laws — سحر بايثون', () => {
  const entities: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    '#x27': "'",
  };
  const html = renderToStaticMarkup(createElement(LegendLawsPage)).replace(
    /&(amp|lt|gt|quot|#x27);/g,
    (match, entity: string) => entities[entity] ?? match,
  );

  it('الفصول التسعة كاملة بعناوينها ومختبراتها', () => {
    for (const chapter of chaptersByRank()) {
      expect(html).toContain(chapter.titleAr);
      expect(html).toContain(chapter.titleEn);
      expect(html).toContain(chapter.videoSays.split(' ').slice(0, 5).join(' '));
      expect(html).toContain(chapter.lab.path);
      expect(html).toContain(chapter.lab.command);
      expect(html).toContain(chapter.timestampLabel);
    }
    expect(html).toContain('قياسٌ للظاهرة لا لمنتج');
    expect(html).toContain('/learn/neural-network');
  });

  it('طبقتا الصدق معلنتان: مستوى المصدر وحدّ المعلومة لكل فصل', () => {
    expect(html.split('المصدر: نص مفرّغ في اللقطة').length - 1).toBe(2);
    expect(html.split('المصدر: وصف الفيديو').length - 1).toBe(7);
    expect(html).toContain('ما تقوله الحلقة');
    expect(html).toContain('السر البرمجي');
    expect(html).toContain('حدّ المعلومة');
    expect(html).toContain('تغطية النص المفرّغ محدودة معلنة');
  });

  it('يعلن فهرس المختبرات الستة والمانع الحقيقي (انقطاع التغطية)', () => {
    expect(html).toContain('فهرس المختبرات — 6 مختبرًا');
    for (const lab of legendLaws.labs) {
      expect(html).toContain(lab.path);
    }
    expect(html).toContain('legend_laws_engine.py --check');
    expect(html).toContain('ينقطع في فصل الـ80 ساعة');
  });
});
