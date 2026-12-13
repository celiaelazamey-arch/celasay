import hikmah from '../docs/evidence/hikmah.json';
import sunnah from '@/data/sunnah.json';
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import principles from '@/data/quranCharter.json';
import { totals, verseOfDay, todayISO } from '@/lib/surahquran';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import SystemPage from '../src/app/system/page';

/**
 * صفحة الأدلة: الرقم يُقرأ من الملف، والغياب يُعلَن.
 *
 * الخطر الحقيقي هنا ليس عطلًا بل **كذبًا صامتًا**: صفحة تعرض «11/11» بينما
 * الملف يقول غير ذلك، أو تعرض «0» لأن الملف غاب. كلاهما يُقاس أدناه.
 */

const CVAB = 'docs/evidence/cvab-report.json';
const VERIFY = 'docs/evidence/output-verification.json';

describe('/system — أرقام من الملفات لا من النص', () => {
  it('تُصيَّر بلا انفجار وتحمل العنوان', () => {
    const html = renderToStaticMarkup(createElement(SystemPage));
    expect(html).toContain('حالة الحراس');
    expect(html).toContain('docs/evidence/cvab-report.json');
  });

  it('عدد CVAB المعروض يطابق ملف الدليل فعلًا', () => {
    const raw = JSON.parse(readFileSync(CVAB, 'utf8')) as {
      cases: { pass: boolean }[];
    };
    const passed = raw.cases.filter((c) => c.pass).length;
    const html = renderToStaticMarkup(createElement(SystemPage));
    expect(html).toContain(`${passed} / ${raw.cases.length} حالة`);
    expect(html).not.toContain('ملف الدليل غائب');
  });

  it('ملفات الأدلة المذكورة موجودة في الشجرة', () => {
    // الصفحة تذكر مصدرها؛ لو حُذف الملف لصارت الإحالة كاذبة.
    expect(existsSync(CVAB)).toBe(true);
    expect(existsSync(VERIFY)).toBe(true);
    expect(existsSync('docs/evidence/agent-eval.json')).toBe(true);
  });

  it('يحصر تتبّع الملفات في تبعيات أدلة ثابتة، لا مسارًا ديناميكيًا من جذر المشروع', () => {
    const source = readFileSync('src/app/system/page.tsx', 'utf8');
    expect(source).toContain("path.join(process.cwd(), 'docs/evidence/cvab-report.json')");
    expect(source).toContain("path.join(process.cwd(), 'docs/evidence/output-verification.json')");
    expect(source).toContain("path.join(process.cwd(), 'docs/evidence/agent-eval.json')");
    expect(source).not.toMatch(/path\.join\(ROOT,\s*rel\)/);
    expect(source).not.toContain('readFileSync(path.join(process.cwd(), rel)');
  });

  it('النطاق المعلن يُعرض — لا تُخفى حدود المعيار', () => {
    const raw = JSON.parse(readFileSync(CVAB, 'utf8')) as { scope?: string };
    const html = renderToStaticMarkup(createElement(SystemPage));
    expect(raw.scope).toBeTruthy();
    expect(html).toContain('نطاق مُعلن');
  });

  it('الحدود المكتوبة للحراس معروضة في الصفحة', () => {
    const html = renderToStaticMarkup(createElement(SystemPage));
    expect(html).toContain('الكشف داخل الدورة الواحدة فقط');
    expect(html).toContain('تفترض صدق الإعلان');
  });

  it('دليل الفحص يعرض «نجح/فشل» من الحقول الحقيقية لا تخمينًا', () => {
    // الحقل في الملف `passed` لا `count`؛ صفحة تقرأ اسمًا خاطئًا تعرض «موجود»
    // بدل رقم — وهو نوع الكذب الصامت نفسه الذي تُوجد الصفحة لمنعه.
    const raw = JSON.parse(readFileSync(VERIFY, 'utf8')) as { passed: number; failed: number };
    const html = renderToStaticMarkup(createElement(SystemPage));
    expect(html).toContain(`${raw.passed} نجح · ${raw.failed} فشل`);
  });

  it('الأمر المُنفَّذ معروض — الدليل قابل لإعادة التشغيل', () => {
    const raw = JSON.parse(readFileSync(VERIFY, 'utf8')) as { command?: string };
    const html = renderToStaticMarkup(createElement(SystemPage));
    expect(raw.command).toBeTruthy();
    expect(html).toContain('الأمر المُنفَّذ');
  });

  it('صياغة «صفر انحدار مكتشَف» لا «صفر خطأ»', () => {
    const html = renderToStaticMarkup(createElement(SystemPage));
    expect(html).toContain('صفر انحدار مكتشَف');
  });
  it('يعرض مبادئ الميثاق ومراجعها بوصفها تطبيقات لا نصوص آيات', () => {
    const html = renderToStaticMarkup(createElement(SystemPage));
    expect(html).toContain('وليست نصوص آيات أو فتاوى');
    for (const p of Object.values(principles)) {
      expect(html).toContain(p.verse);
      expect(html).toContain(p.rule);
    }
  });
  it('يفصل نصوص السنة عن التطبيقات ويربط كل مقتطف بروايته', () => {
    const html = renderToStaticMarkup(createElement(SystemPage));
    expect(html).toContain('id="sunnah"');
    for (const h of sunnah) {
      expect(html).toContain(`«${h.excerpt}»`);
      expect(html).toContain(`تطبيق برمجي: ${h.application}`);
      expect(html).toContain(`/editions/ara-${h.book}/${h.sourceId}.json`);
    }
  });
});

it('يعرض لقطة الحكمة وأدلة البنود دون ادعاء جاهزية الإنتاج', () => {
  const html = renderToStaticMarkup(createElement(SystemPage));
  expect(html).toContain('id="hikmah"');
  expect(html).toContain(`${hikmah.summary.percent}%`);
  expect(html).toContain('وليس جاهزية الإنتاج');
  for (const part of hikmah.sections) expect(html).toContain(part.title);
  expect(html).toContain('tests/hikmahIntent.test.ts');
});

it('قسم القرآن: أرقام من السجل الملتزم ومرجع آية اليوم، لا كتابة يدوية', () => {
  const html = renderToStaticMarkup(createElement(SystemPage));
  expect(html).toContain('id="quran"');
  expect(html).toContain('src/data/surahquran.json');
  expect(html).toContain('docs/evidence/surahquran-capture-2026-12-13.md');
  const t = totals();
  expect(html).toContain(`${t.surahs} سورة · ${t.ayahs} آية`);
  expect(html).toContain(`${t.riwayat} روايات و${t.tafsirBooks} كتب تفسير`);
  expect(html).toContain(verseOfDay(todayISO()).ref);
  expect(html).toContain('python3 tools/surahquran_engine.py --check');
  expect(html).toContain('لا نصوص آيات');
  expect(html).toContain('href="/quran"');
});
