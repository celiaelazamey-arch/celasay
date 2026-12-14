// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ElzeroJourneyPage from '../src/app/learn/elzero-journey/page';
import { elzeroJourney, chaptersByRank } from '@/lib/elzeroJourney';

/**
 * حارس صفحة /learn/elzero-journey — نفس عقد المسارات الأخرى في هذا
 * المستودع: لا رقم بلا ملف، واتساق السجل مع الـHTML، وانقطاع التغطية
 * معلن في البطاقات والتذييل.
 */

describe('/learn/elzero-journey — سحر بايثون', () => {
  const entities: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    '#x27': "'",
  };
  const html = renderToStaticMarkup(createElement(ElzeroJourneyPage)).replace(
    /&(amp|lt|gt|quot|#x27);/g,
    (match, entity: string) => entities[entity] ?? match,
  );

  it('الفصول العشرون كاملة بعناوينها وأختامها الرسمية ومختبراتها', () => {
    for (const chapter of chaptersByRank()) {
      expect(html).toContain(chapter.titleAr);
      expect(html).toContain(chapter.titleEn);
      expect(html).toContain(chapter.videoSays.split(' ').slice(0, 5).join(' '));
      expect(html).toContain(chapter.lab.path);
      expect(html).toContain(chapter.lab.command);
      expect(html).toContain(chapter.timestampLabel);
    }
    expect(html).toContain('/learn/right-tool');
    expect(html).toContain('href="/learn"');
  });

  it('طبقتا الصدق معلنتان: مستوى المصدر وحدّ المعلومة لكل فصل', () => {
    expect(html.split('المصدر: نص مفرّغ في اللقطة').length - 1).toBe(3);
    expect(html.split('المصدر: وصف الفيديو').length - 1).toBe(17);
    expect(html).toContain('ما تقوله الحلقة');
    expect(html).toContain('السر البرمجي');
    expect(html).toContain('حدّ المعلومة');
    expect(html).toContain('تغطية النص المفرّغ محدودة معلنة');
  });

  it('يعلن فهرس المختبرات الستة والمانع الحقيقي (انقطاع التغطية)', () => {
    expect(html).toContain('فهرس المختبرات — 6 مختبرًا');
    for (const lab of elzeroJourney.labs) {
      expect(html).toContain(lab.path);
    }
    expect(html).toContain('elzero_journey_engine.py --check');
    expect(html).toContain('ينقطع عند قصة المستثمر السعودي');
  });
});
