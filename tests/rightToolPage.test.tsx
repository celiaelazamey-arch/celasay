// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import RightToolPage from '../src/app/learn/right-tool/page';
import { rightTool, chaptersByRank } from '@/lib/rightTool';

/**
 * حارس صفحة /learn/right-tool — نفس عقد المسارات الأخرى في هذا المستودع:
 * لا رقم بلا ملف، واتساق السجل مع الـHTML، وانقطاع التغطية وغياب
 * الأختام الزمنية معلنان في البطاقات نفسها.
 */

describe('/learn/right-tool — سحر بايثون', () => {
  const entities: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    '#x27': "'",
  };
  const html = renderToStaticMarkup(createElement(RightToolPage)).replace(
    /&(amp|lt|gt|quot|#x27);/g,
    (match, entity: string) => entities[entity] ?? match,
  );

  it('الفصول الستة كاملة بعناوينها ومختبراتها وبلا ختم زمني واحد', () => {
    for (const chapter of chaptersByRank()) {
      expect(html).toContain(chapter.titleAr);
      expect(html).toContain(chapter.titleEn);
      expect(html).toContain(chapter.videoSays.split(' ').slice(0, 5).join(' '));
      expect(html).toContain(chapter.lab.path);
      expect(html).toContain(chapter.lab.command);
      expect(chapter.timestampLabel).toBeNull();
    }
    expect(html.split('بلا ختم زمني منشور').length - 1).toBe(6);
    expect(html).toContain('/learn/ai-roadmap');
    expect(html).toContain('href="/learn"');
  });

  it('طبقتا الصدق معلنتان: مستوى المصدر وحدّ المعلومة لكل فصل', () => {
    expect(html.split('المصدر: نص مفرّغ في اللقطة').length - 1).toBe(2);
    expect(html.split('المصدر: وصف الفيديو').length - 1).toBe(4);
    expect(html).toContain('ما تقوله الحلقة');
    expect(html).toContain('السر البرمجي');
    expect(html).toContain('حدّ المعلومة');
    expect(html).toContain('تغطية النص المفرّغ محدودة معلنة');
  });

  it('يعلن فهرس المختبرات الستة والمانع الحقيقي (انقطاع التغطية عند Claude)', () => {
    expect(html).toContain('فهرس المختبرات — 6 مختبرًا');
    for (const lab of rightTool.labs) {
      expect(html).toContain(lab.path);
    }
    expect(html).toContain('right_tool_engine.py --check');
    expect(html).toContain('ينقطع في منتصف جملة Claude');
  });
});
