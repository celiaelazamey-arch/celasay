import hikmah from '../docs/evidence/hikmah.json';
import competitiveEval from '../docs/evidence/competitive-eval.json';
import sunnah from '@/data/sunnah.json';
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import principles from '@/data/quranCharter.json';
import { totals, verseOfDay, todayISO } from '@/lib/surahquran';
import { totals as legendsTotals, legendsByRank } from '@/lib/legendsMirror';
import { totals as aiHistoryTotals, erasByRank as aiHistoryErasByRank } from '@/lib/aiHistory';
import { totals as neuralTotals, chaptersByRank } from '@/lib/neuralNetwork';
import { totals as legendTotals, chaptersByRank as legendChaptersByRank } from '@/lib/legendLaws';
import { totals as roadmapTotals, chaptersByRank as roadmapChaptersByRank } from '@/lib/aiRoadmap';
import { totals as rightToolTotals, chaptersByRank as rightToolChaptersByRank } from '@/lib/rightTool';
import { totals as elzeroTotals, chaptersByRank as elzeroChaptersByRank } from '@/lib/elzeroJourney';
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
    expect(html).toContain('id="review"');
    expect(html).toContain('docs/evidence/constructive-review-report.json');
    expect(html).toContain('تقرير المراجعة القرائية المعتمد');
    // الغليظ والكود المضمَّن يُصيَّران كعقد، لا كعلامات Markdown حرفية.
    // نجمة داخل `tools/*.py` كانت تكسر المطابقة فتبقى `**` ظاهرة للقارئ.
    const review = html.slice(html.indexOf('id="review"'), html.indexOf('id="hikmah"'));
    expect(review).toContain('<strong>');
    expect(review).toContain('<code');
    expect(review).not.toContain('85:**');
    expect(review).not.toContain('**`npm run build`');
    expect(review).not.toContain('<strong></strong>');
    expect(review).toContain('<strong><code class="rounded bg-zinc-100 dark:bg-zinc-800 px-1 text-[11px]">tools/*.py</code> = 40 مقابل 85:</strong>');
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
    expect(existsSync('docs/evidence/constructive-review-report.json')).toBe(true);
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

it('يعرض نتائج تنفيذ الأدوات من دليل التشغيل لا من أسماء وصفوف فقط', () => {
  const raw = JSON.parse(readFileSync('docs/evidence/system-runtime.json', 'utf8')) as {
    summary: { total: number; passed: number; broken: number };
    results: Array<{ tool: string; status: string; proof: string }>;
  };
  const html = renderToStaticMarkup(createElement(SystemPage));
  expect(html).toContain('id="system-runtime"');
  expect(html).toContain(`${raw.summary.passed} / ${raw.summary.total}`);
  expect(raw.results).toHaveLength(6);
  for (const row of raw.results) {
    expect(html).toContain(row.tool);
    expect(row.proof.length).toBeGreaterThan(0);
  }
  expect(html).toContain('سجل تنفيذ محلي مؤرشف');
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

it('قسم مرآة العظماء: دروس من السجل الملتزم بمراسٍ حقيقية، لا اقتباسات بلا رباط', () => {
  const html = renderToStaticMarkup(createElement(SystemPage));
  expect(html).toContain('id="legends"');
  expect(html).toContain('src/data/legendsMirror.json');
  expect(html).toContain('docs/evidence/codingmirror-legends-capture-2026-12-13.md');
  const t = legendsTotals();
  expect(html).toContain(`${t.legends} عظيمًا · ${t.lessons} درسًا`);
  for (const legend of legendsByRank()) {
    expect(html).toContain(legend.lesson.principle);
    expect(html).toContain(legend.lesson.anchor.path);
  }
  expect(html).toContain('python3 tools/legends_mirror.py --check');
  expect(html).toContain('href="/legends"');
  expect(html).toContain('لا سير موثقة');
});

it('قسم سحر بايثون: عصور من السجل الملتزم ومراسي مختبرات حقيقية، وحدود التغطية معلنة', () => {
  const html = renderToStaticMarkup(createElement(SystemPage));
  expect(html).toContain('id="ai-history"');
  expect(html).toContain('src/data/aiHistory.json');
  expect(html).toContain('docs/evidence/afterzero-ai-history-capture-2026-12-13.md');
  const t = aiHistoryTotals();
  expect(html).toContain(`${t.eras} عصرًا · ${t.labs} مختبرًا`);
  for (const era of aiHistoryErasByRank()) {
    expect(html).toContain(era.titleAr);
    expect(html).toContain(era.lab.path);
  }
  expect(html).toContain('python3 tools/ai_history_engine.py --check');
  expect(html).toContain('href="/learn/ai-history"');
  expect(html).toContain('ELIZA (1966)');
});

it('قسم داخل الشبكة العصبية: فصول ملتزَمة ومراسي مختبرات حقيقية، وحدود تغطية معلنة', () => {
  const html = renderToStaticMarkup(createElement(SystemPage));
  expect(html).toContain('id="neural-network"');
  expect(html).toContain('src/data/neuralNetwork.json');
  expect(html).toContain('docs/evidence/gandour-neural-network-capture-2026-12-13.md');
  const t = neuralTotals();
  expect(html).toContain(`${t.chapters} فصول · ${t.labs} مختبرات`);
  for (const chapter of chaptersByRank()) {
    expect(html).toContain(chapter.titleAr);
    expect(html).toContain(chapter.lab.path);
  }
  expect(html).toContain('python3 tools/neural_network_engine.py --check');
  expect(html).toContain('href="/learn/neural-network"');
  expect(html).toContain('ينقطع عند حديث الذكاء الفائق');
});

it('قسم قوانين الأساطير الأربعة: فصول ملتزَمة ومراسي مختبرات حقيقية، وحدود تغطية معلنة', () => {
  const html = renderToStaticMarkup(createElement(SystemPage));
  expect(html).toContain('id="legend-laws"');
  expect(html).toContain('src/data/legendLaws.json');
  expect(html).toContain('docs/evidence/legend-laws-capture-2026-12-13.md');
  const t = legendTotals();
  expect(html).toContain(`${t.chapters} فصول · ${t.labs} مختبرات`);
  for (const chapter of legendChaptersByRank()) {
    expect(html).toContain(chapter.titleAr);
    expect(html).toContain(chapter.lab.path);
  }
  expect(html).toContain('python3 tools/legend_laws_engine.py --check');
  expect(html).toContain('href="/learn/legend-laws"');
  expect(html).toContain('ينقطع في فصل الـ80 ساعة');
});

it('قسم خريطة الطريق: فصول ملتزَمة ومراسي مختبرات حقيقية، وحدود تغطية معلنة', () => {
  const html = renderToStaticMarkup(createElement(SystemPage));
  expect(html).toContain('id="ai-roadmap"');
  expect(html).toContain('src/data/aiRoadmap.json');
  expect(html).toContain('docs/evidence/it-dose-ai-roadmap-capture-2026-12-13.md');
  const t = roadmapTotals();
  expect(html).toContain(`${t.chapters} فصول · ${t.labs} مختبرات`);
  for (const chapter of roadmapChaptersByRank()) {
    expect(html).toContain(chapter.titleAr);
    expect(html).toContain(chapter.lab.path);
  }
  expect(html).toContain('python3 tools/ai_roadmap_engine.py --check');
  expect(html).toContain('href="/learn/ai-roadmap"');
  expect(html).toContain('ينقطع عند فصل المستخدم/المهندس');
});

it('قسم الأداة الصح: فصول ملتزَمة ومراسي مختبرات حقيقية، وحدود تغطية معلنة', () => {
  const html = renderToStaticMarkup(createElement(SystemPage));
  expect(html).toContain('id="right-tool"');
  expect(html).toContain('src/data/rightTool.json');
  expect(html).toContain('docs/evidence/ahmed-mamdoh-right-tool-capture-2026-12-13.md');
  const t = rightToolTotals();
  expect(html).toContain(`${t.chapters} فصول · ${t.labs} مختبرات`);
  for (const chapter of rightToolChaptersByRank()) {
    expect(html).toContain(chapter.titleAr);
    expect(html).toContain(chapter.lab.path);
    expect(chapter.timestampSeconds).toBeNull();
  }
  expect(html).toContain('python3 tools/right_tool_engine.py --check');
  expect(html).toContain('href="/learn/right-tool"');
  expect(html).toContain('ينقطع في منتصف جملة Claude');
});

it('قسم رحلة الزيرو: فصول ملتزَمة ومراسي مختبرات حقيقية، وحدود تغطية معلنة', () => {
  const html = renderToStaticMarkup(createElement(SystemPage));
  expect(html).toContain('id="elzero-journey"');
  expect(html).toContain('src/data/elzeroJourney.json');
  expect(html).toContain('docs/evidence/elzero-journey-capture-2026-12-13.md');
  const t = elzeroTotals();
  expect(html).toContain(`${t.chapters} فصول · ${t.labs} مختبرات`);
  for (const chapter of elzeroChaptersByRank()) {
    expect(html).toContain(chapter.titleAr);
    expect(html).toContain(chapter.lab.path);
  }
  expect(html).toContain('python3 tools/elzero_journey_engine.py --check');
  expect(html).toContain('href="/learn/elzero-journey"');
  expect(html).toContain('ينقطع عند قصة المستثمر السعودي');
});

it('لوحة التقييم التنافسي: أرقام حية من competitive-eval.json بلا حرف مكتوب يدويًّا', () => {
  const html = renderToStaticMarkup(createElement(SystemPage));
  expect(html).toContain('id="competitive-eval"');
  expect(html).toContain('docs/evidence/competitive-eval.json');
  expect(html).toContain('node tools/competitiveEval.mjs');
  const pct = `${Math.round(competitiveEval.meanSuccessRate * 100)}%`;
  expect(html).toContain(pct);
  const first = competitiveEval.runs[0];
  expect(html).toContain(`${first.completed}/${first.total}`);
  expect(html).toContain(competitiveEval.tier);
  // صفر محاولات شبكة في كل دورة — الادعاء المركزي للوحة
  for (const run of competitiveEval.runs) {
    expect(run.blockedEgressAttempts).toBe(0);
  }
  expect(html).toContain('محاولات شبكة محظورة');
  // المهام الفاشلة معلنة بأسمائها من الملف
  for (const task of competitiveEval.tasks.filter((t) => !t.completed)) {
    expect(html).toContain(task.caseId);
  }
  // حدود الادعاء من الملف نفسه تظهر في اللوحة
  for (const limit of competitiveEval.limits) {
    expect(html).toContain(limit.slice(0, 30));
  }
  expect(competitiveEval.cost.usd).toBe(0);
  expect(html).toContain('حدود الادعاء');
});
