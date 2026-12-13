// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import LegendsPage from '../src/app/legends/page';
import { legendsByRank, legendsMirror, totals } from '@/lib/legendsMirror';

/**
 * حارس صفحة /legends — نفس عقد صفحة /system: لا رقم بلا ملف، والغياب يُعلَن.
 *
 * ما يُثبته هنا:
 *   1. الادعاء كما نُشر معروض بطبقته المعلنة («كما نشره المقال») لا ممزوجًا
 *      بالتطبيق الهندسي.
 *   2. كل درس يعرض مرساته (مسار الملف) ووسومه الصدق — 12 بطاقة كاملة.
 *   3. الحدود مكتوبة في الصفحة: التصحيحات لا تُدمج صامتة، ومسار التحديث
 *      الحيّ مُعلَن غير مُختبَر في بيئة البناء.
 */

describe('/legends — مرآة العظماء', () => {
  // فك ترميز HTML قبل المقارنة: React يحوّل & إلى &amp; ونحوه، والنص العربي
  // يجب أن يُقارَن كما هو لا كما يُرمَّز في المصدر. فكٌّ بتمريرة واحدة فقط:
  // سلسلة استبدالات متتالية تُنتج '&' قد تُفكَّك مرتين (تحذير CodeQL
  // double-escaping)، والنمط الآمن هو قاموس كيانات في تمريرة واحدة.
  const entities: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    '#x27': "'",
  };
  const html = renderToStaticMarkup(createElement(LegendsPage)).replace(
    /&(amp|lt|gt|quot|#x27);/g,
    (match, entity: string) => entities[entity] ?? match,
  );

  it('البطاقات الاثنتا عشرة كاملة بالأسماء والترتيب', () => {
    for (const legend of legendsByRank()) {
      expect(html).toContain(legend.nameAr);
      expect(html).toContain(legend.nameEn);
    }
    expect(html).toContain('12 عظيمًا');
    expect(html).toContain('12 درسًا');
  });

  it('الطبقتان معلنَتان لا مخلوطتان', () => {
    expect(html).toContain('كما نشره المقال (2021)');
    expect(html).toContain('تطبيقنا الهندسي (اجتهاد مُختبَر)');
    expect(html).toContain('90% من التطبيقات في العالم مكتوبة بلغة C');
  });

  it('كل درس يعرض مرساته ووسومه', () => {
    for (const legend of legendsByRank()) {
      expect(html).toContain(legend.lesson.principle);
      expect(html).toContain(legend.lesson.application);
      expect(html).toContain(legend.lesson.anchor.path);
    }
    expect(html).toContain('مرساة الدرس');
    expect(html).toContain('مطبَّق');
  });

  it('الحدود والصياغة الصادقة مكتوبة في الصفحة نفسها', () => {
    expect(html).toContain(legendsMirror.meta.captureEvidence);
    expect(html).toContain('python3 tools/legends_mirror.py --check');
    expect(html).toContain('python3 tools/legends_mirror.py --update');
    expect(html).toContain('لا سير موثقة');
    expect(html).toContain('غير مُختبَر في بيئة البناء');
    expect(html).toContain('ملاحظات التحرير');
    expect(html).toContain('2021-08-17');
  });

  it('الأرقام تُقرأ من السجل لا من ثوابت مكتوبة', () => {
    const t = totals();
    expect(html).toContain(`${t.legends} عظيمًا`);
    expect(html).toContain(`${t.lessons} درسًا`);
  });
});
