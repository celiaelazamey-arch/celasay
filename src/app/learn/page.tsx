import React from 'react';
import Link from 'next/link';
import { aiHistory, totals as aiHistoryTotals } from '@/lib/aiHistory';
import { neuralNetwork, totals as neuralTotals } from '@/lib/neuralNetwork';
import { legendLaws, totals as legendTotals } from '@/lib/legendLaws';
import { aiRoadmap, totals as aiRoadmapTotals } from '@/lib/aiRoadmap';
import { rightTool, totals as rightToolTotals } from '@/lib/rightTool';
import { elzeroJourney, totals as elzeroTotals } from '@/lib/elzeroJourney';

/**
 * صفحة تكامل نظام التعلم «سحر بايثون» — مدخل واحد يربط المسارات الستة
 * بوصفها نظامًا واحدًا داخل المنصة:
 *
 *   ١ /learn/ai-history — تاريخ الذكاء الاصطناعي (الجزء الأول)
 *   ٢ /learn/neural-network — داخل الشبكة العصبية (الجزء الثاني)
 *   ٣ /learn/legend-laws — قوانين أساطير البرمجة (الجزء الثالث)
 *   ٤ /learn/ai-roadmap — خريطة الطريق إلى AI Engineer (الجزء الرابع)
 *   ٥ /learn/right-tool — الأداة الصح في المكان الصح (الجزء الخامس)
 *   ٦ /learn/elzero-journey — رحلة الزيرو: نجاح بلا شهادة (الجزء السادس)
 *
 * قاعدة الصفحة كأخواتها: لا رقم بلا ملف — كل عدد ومدة وقناة هنا من
 * سجلات المسارات الستة الحية (totals/meta)، وبوابات --check الست
 * تثبت أن الأرقام مطابقة للقطاتها الملتزَمة.
 */

export const dynamic = 'force-dynamic';

const CARD =
  'rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12151e] p-5 space-y-3';
const MUTED = 'text-[11px] text-zinc-500 dark:text-zinc-400';
const OPEN =
  'inline-block text-sm font-bold underline text-brand-red-500 hover:text-brand-red-600';

export default function LearnHubPage() {
  const t1 = aiHistoryTotals();
  const t2 = neuralTotals();
  const t3 = legendTotals();
  const t4 = aiRoadmapTotals();
  const t5 = rightToolTotals();
  const t6 = elzeroTotals();

  const paths = [
    {
      step: '١',
      href: '/learn/ai-history',
      nameAr: 'كيف بدأ الذكاء الاصطناعي؟',
      relationAr: 'المسار التمهيدي — التأسيس: من العصبونة الأولى إلى سؤال «هل تفهم الآلة؟»',
      register: aiHistory,
      units: t1.eras,
      unitsLabel: 'عصرًا',
      labs: t1.labs,
      transcriptUnits: t1.transcriptEras,
      duration: t1.duration,
      capturedAt: t1.capturedAt,
    },
    {
      step: '٢',
      href: '/learn/neural-network',
      nameAr: 'داخل الشبكة العصبية',
      relationAr: 'التتمة الأولى — فتح الصندوق: الرؤية والقرار والتعلم والخطأ والبيانات',
      relationNoteAr: neuralNetwork.meta.prerequisite,
      register: neuralNetwork,
      units: t2.chapters,
      unitsLabel: 'فصول',
      labs: t2.labs,
      transcriptUnits: t2.transcriptChapters,
      duration: t2.duration,
      capturedAt: t2.capturedAt,
    },
    {
      step: '٣',
      href: '/learn/legend-laws',
      nameAr: 'قوانين أساطير البرمجة الأربعة',
      relationAr: 'التتمة الثانية — منهج ما وراء الآلة: بوابة الإجماع والتدقيق الجنائي',
      relationNoteAr: legendLaws.meta.prerequisite,
      register: legendLaws,
      units: t3.chapters,
      unitsLabel: 'فصول',
      labs: t3.labs,
      transcriptUnits: t3.transcriptChapters,
      duration: t3.duration,
      capturedAt: t3.capturedAt,
    },
    {
      step: '٤',
      href: '/learn/ai-roadmap',
      nameAr: 'خريطة الطريق إلى مهندس ذكاء اصطناعي',
      relationAr: 'التتمة الثالثة — خطة عملية: من التعريف والرياضيات إلى البورتفوليو وسوق العمل',
      relationNoteAr: aiRoadmap.meta.prerequisite,
      register: aiRoadmap,
      units: t4.chapters,
      unitsLabel: 'فصول',
      labs: t4.labs,
      transcriptUnits: t4.transcriptChapters,
      duration: t4.duration,
      capturedAt: t4.capturedAt,
    },
    {
      step: '٥',
      href: '/learn/right-tool',
      nameAr: 'الأداة الصح في المكان الصح',
      relationAr: 'التتمة الرابعة — دليل أدوات: توجيه المهمة للأداة وبرومبت محدد وقائمة تحقق بعد التلخيص',
      relationNoteAr: rightTool.meta.prerequisite,
      register: rightTool,
      units: t5.chapters,
      unitsLabel: 'فصول',
      labs: t5.labs,
      transcriptUnits: t5.transcriptChapters,
      duration: t5.duration,
      capturedAt: t5.capturedAt,
    },
    {
      step: '٦',
      href: '/learn/elzero-journey',
      nameAr: 'رحلة الزيرو: نجاح بلا شهادة',
      relationAr: 'التتمة الخامسة — رحلة مهنية: من دخول ببلاش ومهارة بحث إلى أتمتة وذكاء بلا وساطة سطحية',
      relationNoteAr: elzeroJourney.meta.prerequisite,
      register: elzeroJourney,
      units: t6.chapters,
      unitsLabel: 'فصول',
      labs: t6.labs,
      transcriptUnits: t6.transcriptChapters,
      duration: t6.duration,
      capturedAt: t6.capturedAt,
    },
  ];

  const totalLabs = paths.reduce((sum, p) => sum + p.labs, 0);

  return (
    <main
      dir="rtl"
      className="min-h-screen bg-zinc-50 dark:bg-[#0b0d12] text-zinc-900 dark:text-zinc-100 p-6 md:p-12"
    >
      <div className="max-w-4xl mx-auto space-y-8">
        <header className="space-y-3">
          <Link href="/system" className="text-xs text-brand-red-500 hover:underline">
            ← حالة النظام والبوابات في /system
          </Link>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight">
            سحر بايثون · نظام التعلم الموحّد
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
            ستة مسارات تعليمية من ست حلقات يوتيوب، مدمجة هنا في نظامٍ واحد داخل المنصة:
            لقطة موثّقة بحدودها ← محرك بايثون قياسي ← سجل JSON ملتزَم ← مختبرات تُشغَّل
            فتثبت كل فصل ← صفحة تعليمية موسومة المصدر. المجموع حتى الآن: {totalLabs} مختبرًا
            حيًّا. كل عدد في هذه الصفحة يُقرأ من سجلات المسارات نفسها لا يُكتب يدويًّا.
          </p>
        </header>

        <section aria-label="مسارات النظام" className="space-y-4">
          {paths.map((path) => (
            <article key={path.href} className={CARD}>
              <header className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-bold">
                  <bdi dir="ltr" className="text-zinc-400">
                    {path.step}.
                  </bdi>{' '}
                  {path.nameAr}
                </h2>
                <span className={MUTED}>
                  الحلقة:{' '}
                  <a
                    href={path.register.meta.source}
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    {path.register.meta.sourceTitle}
                  </a>
                </span>
              </header>
              <p className="text-sm leading-7 text-zinc-600 dark:text-zinc-300">
                {path.relationAr}
                {'relationNoteAr' in path && path.relationNoteAr ? (
                  <>
                    <br />
                    <span className={MUTED}>{path.relationNoteAr}</span>
                  </>
                ) : null}
              </p>
              <p className={`${MUTED} leading-relaxed`}>
                القناة: {path.register.meta.channel} · المدة:{' '}
                <bdi dir="ltr">{path.duration}</bdi> · الوحدات: {path.units}{' '}
                {path.unitsLabel} · المختبرات: {path.labs} · موسومة «نص مفرّغ في اللقطة»:{' '}
                {path.transcriptUnits} · اللقطة: <bdi dir="ltr">{path.capturedAt}</bdi>
              </p>
              <p>
                <Link href={path.href} className={OPEN}>
                  افتح المسار كاملًا
                </Link>
              </p>
            </article>
          ))}
        </section>

        <section className={CARD} aria-label="كيف يعمل النظام">
          <h2 className="text-base font-bold">كيف يعمل النظام — سلسلة صدق واحدة لكل مسار</h2>
          <ol className="space-y-1 text-sm leading-6 text-zinc-600 dark:text-zinc-300">
            <li>١. لقطة الحلقة في docs/evidence/ بحدود تغطيتها المعلنة (أين ينقطع النص المفرّغ).</li>
            <li>٢. محرك بايثون قياسي يحوّل اللقطة إلى سجل JSON — بلا شبكة وبلا اعتماديات.</li>
            <li>٣. مختبرات تشغيلية لكل فصل: التشغيل برهانُ الفصل لا حكايته.</li>
            <li>٤. بوابة --check تعيد بناء كل سجل بايتًا ببايت وتفحص مرساة كل مختبر في الشجرة الحية.</li>
          </ol>
          <p className={`${MUTED} leading-relaxed pt-2`}>
            بوابات المسارات الستة:{' '}
            <code className="text-[10px] break-all" dir="ltr">
              {aiHistory.meta.checkCommand}
            </code>{' '}
            ·{' '}
            <code className="text-[10px] break-all" dir="ltr">
              {neuralNetwork.meta.checkCommand}
            </code>{' '}
            ·{' '}
            <code className="text-[10px] break-all" dir="ltr">
              {legendLaws.meta.checkCommand}
            </code>{' '}
            ·{' '}
            <code className="text-[10px] break-all" dir="ltr">
              {aiRoadmap.meta.checkCommand}
            </code>{' '}
            ·{' '}
            <code className="text-[10px] break-all" dir="ltr">
              {rightTool.meta.checkCommand}
            </code>{' '}
            ·{' '}
            <code className="text-[10px] break-all" dir="ltr">
              {elzeroJourney.meta.checkCommand}
            </code>
          </p>
        </section>

        <footer
          className={`${MUTED} leading-relaxed border-t border-zinc-200 dark:border-zinc-800 pt-4 space-y-2`}
        >
          <p>
            حدود معلنة على مستوى النظام: تغطية النص المفرّغ محدودة في المسارات الستة
            (مرقّمة لكل مسار في بطاقته أعلاه) وكل فصل موسوم بمستوى مصدره داخل صفحته — «نص
            مفرّغ في اللقطة» أو «وصف الفيديو» أو «خلفية قياسية» — والمختبرات مبادئ مصغّرة
            مشغّلة لا ادعاء فهم آلي ولا إعادة بناء لأي نظام إنتاج.
          </p>
          <p>
            التحديث: {legendLaws.meta.updateNote}. بطاقات البوابات والأعداد الحية مجمعة أيضًا
            في <Link href="/system" className="underline">صفحة حالة النظام</Link>.
          </p>
        </footer>
      </div>
    </main>
  );
}
