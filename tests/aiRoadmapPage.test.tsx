// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import AiRoadmapPage from '../src/app/learn/ai-roadmap/page';
import { aiRoadmap, chaptersByRank } from '@/lib/aiRoadmap';

/**
 * حارس صفحة /learn/ai-roadmap — نفس عقد المسارات الأخرى في هذا المستودع:
 * لا رقم بلا ملف، واتساق السجل مع الـHTML، وانقطاع التغطية معلن مرتين.
 */

describe('/learn/ai-roadmap — سحر بايثون', () => {
  const entities: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    '#x27': "'",
  };
  const html = renderToStaticMarkup(createElement(AiRoadmapPage)).replace(
    /&(amp|lt|gt|quot|#x27);/g,
    (match, entity: string) => entities[entity] ?? match,
  );

  it('الفصول الاثنا عشر كاملة بعناوينها ومختبراتها', () => {
    for (const chapter of chaptersByRank()) {
      expect(html).toContain(chapter.titleAr);
      expect(html).toContain(chapter.titleEn);
      expect(html).toContain(chapter.videoSays.split(' ').slice(0, 5).join(' '));
      expect(html).toContain(chapter.lab.path);
      expect(html).toContain(chapter.lab.command);
      expect(html).toContain(chapter.timestampLabel);
    }
    expect(html).toContain('استنتاجٌ معلن من بنية الفصل');
    expect(html).toContain('/learn/legend-laws');
    expect(html).toContain('href="/learn"');
  });

  it('طبقتا الصدق معلنتان: مستوى المصدر وحدّ المعلومة لكل فصل', () => {
    expect(html.split('المصدر: نص مفرّغ في اللقطة').length - 1).toBe(5);
    expect(html.split('المصدر: وصف الفيديو').length - 1).toBe(7);
    expect(html).toContain('ما تقوله الحلقة');
    expect(html).toContain('السر البرمجي');
    expect(html).toContain('حدّ المعلومة');
    expect(html).toContain('تغطية النص المفرّغ محدودة معلنة');
  });

  it('يعلن فهرس المختبرات الستة والمانع الحقيقي (انقطاع التغطية)', () => {
    expect(html).toContain('فهرس المختبرات — 6 مختبرًا');
    for (const lab of aiRoadmap.labs) {
      expect(html).toContain(lab.path);
    }
    expect(html).toContain('ai_roadmap_engine.py --check');
    expect(html).toContain('ينقطع عند فصل 04:11');
  });
});
