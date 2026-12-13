// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import QuranPage, { QuranIndexView } from '../src/app/quran/page';
import { surahquran, totals, verseOfDay, todayISO, tafsirSurahUrl, surahByNumber } from '@/lib/surahquran';

/**
 * حارس صفحة /quran — نفس عقد صفحة /system: لا رقم بلا ملف، والغياب يُعلَن.
 *
 * ما يُثبته هنا:
 *   1. «آية اليوم» معروضة كمرجع ورابط (17:64 في 2026-12-13) — لا نص آية.
 *   2. الفهرس كامل: 114 سورة وكل روابط الكتالوجات من السجل نفسه.
 *   3. الوسوم الصدق: المُرصود يُسمّى مرصودًا، والمُشتق يُسمّى مشتقًا، والحدود
 *      مكتوبة في الصفحة لا في توثيق منفصل.
 */

const TODAY = '2026-12-13';

describe('/quran — الفهرس المرجعي', () => {
  const html = renderToStaticMarkup(createElement(QuranIndexView, { today: TODAY }));

  it('آية اليوم مرجع حتمي معروض برابط القراءة — لا نص آية', () => {
    expect(html).toContain('id="verse-of-the-day"');
    expect(html).toContain('17:64');
    expect(html).toContain('الإسراء');
    expect(html).toContain('https://surahquran.com/17.html');
    expect(html).toContain('لا نص آية معروض');
  });

  it('الفهرس كامل: كل السور الـ114 بأسمائها وروابطها', () => {
    for (const surah of surahquran.surahs) {
      expect(html).toContain(surah.name);
      expect(html).toContain(surah.url);
    }
    expect(html).toContain(`فهرس السور · ${totals().surahs} سورة`);
  });

  it('كتالوجات الروايات والتفاسير والصوت والخدمات كلها معروضة من السجل', () => {
    const links = [
      ...surahquran.riwayat.map((r) => ({ title: r.title, url: r.indexUrl })),
      ...surahquran.tafsir.map((t) => ({ title: t.title, url: t.indexUrl })),
      ...surahquran.audio,
      ...surahquran.core,
      ...surahquran.services,
    ];
    for (const entry of links) {
      expect(html).toContain(entry.title);
      expect(html).toContain(entry.url);
    }
    expect(html).toContain(`الروايات · ${surahquran.riwayat.length} روايات`);
    expect(html).toContain(`التفاسير · ${totals().tafsirBooks} كتب`);
  });

  it('روابط التفسير لكل سورة تستخدم صفحة بداية السورة (نمط ابن كثير المرصود)', () => {
    const ibn = surahquran.tafsir.find((t) => t.id === 'tafsir-ibn-kathir')!;
    expect(html).toContain(tafsirSurahUrl(ibn, surahByNumber(3)));
  });

  it('الوسوم الصدق: المُرصود لا يُروَّج مُشتقًا والعكس', () => {
    expect(html).toContain('نمط مرصود');
    expect(html).toContain('نمط مشتق (نفس القالب)');
  });

  it('الحدود والصياغة الصادقة مكتوبة في الصفحة نفسها', () => {
    expect(html).toContain('بيانات مرجعية وروابط');
    expect(html).toContain('لا نصوص آيات');
    expect(html).toContain('docs/evidence/surahquran-capture-2026-12-13.md');
    expect(html).toContain('python3 tools/surahquran_engine.py --check');
    expect(html).toContain('python3 tools/surahquran_engine.py --update');
    expect(html).toContain('النور 24');
    expect(html).toContain('113 و114');
    expect(html).toContain('غير مُختبَر في بيئة البناء');
  });

  it('الصفحة الافتراضية تحسب تاريخ UTC اليوم — ونفس التاريخ يعطي نفس المرجع', () => {
    const defaultHtml = renderToStaticMarkup(createElement(QuranPage));
    const expected = verseOfDay(todayISO());
    expect(defaultHtml).toContain(expected.ref);
    expect(renderToStaticMarkup(createElement(QuranIndexView, { today: TODAY }))).toBe(html);
  });
});
