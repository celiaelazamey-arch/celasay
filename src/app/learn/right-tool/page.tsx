import React from 'react';
import Link from 'next/link';
import { rightTool, chaptersByRank, totals, type RightToolChapter } from '@/lib/rightTool';

/**
 * صفحة مسار «الأداة الصح في المكان الصح» — حلقة أحمد ممدوح
 * «وفّر 5 سنين من عمرك كانت هتضيع مع الأدوات الخطأ»، فصلًا بفصل مع
 * مختبر بايثون حي لكل محور من محاور الأجندة الخمسة المعلنة.
 *
 * قاعدتا الصفحة أختا المسارات السابقة في النظام:
 * 1. لا رقم بلا ملف — الفصول والمختبرات من السجل الملتزَم، وبوابة
 *    --check تثبت مرساة كل مختبر على الشجرة الحيّة.
 * 2. الغياب يُعلَن — كل فصل موسوم بمستوى مصدره (النص المفرّغ ينقطع
 *    في منتصف Claude)، والحلقة بلا فصول زمنية منشورة فلا يُخترع ختم،
 *    وإفصاح الوصف عن الروابط التابعة مسجَّل في اللقطة.
 */

export const dynamic = 'force-dynamic';

const CARD =
  'rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12151e] p-5 space-y-3';
const MUTED = 'text-[11px] text-zinc-500 dark:text-zinc-400';
const PILL =
  'text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold';
const LEVEL_PILL: Record<RightToolChapter['sourceLevel'], string> = {
  transcript:
    'text-[10px] px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-600 dark:text-sky-400 font-semibold',
  description:
    'text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 font-semibold',
  background:
    'text-[10px] px-2 py-0.5 rounded-full bg-zinc-500/15 text-zinc-600 dark:text-zinc-400 font-semibold',
};

function ChapterCard({ chapter }: { chapter: RightToolChapter }) {
  return (
    <article className={CARD}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">
          <bdi dir="ltr" className="text-zinc-400">
            {chapter.rank}.
          </bdi>{' '}
          {chapter.titleAr}{' '}
          <span className="text-sm text-zinc-500 dark:text-zinc-400">
            (بلا ختم زمني منشور)
          </span>
        </h2>
        <span className={LEVEL_PILL[chapter.sourceLevel]}>المصدر: {chapter.sourceLevelAr}</span>
      </header>
      <p className="text-xs text-zinc-500 dark:text-zinc-400" dir="ltr">
        {chapter.titleEn}
      </p>

      <div>
        <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400">ما تقوله الحلقة</p>
        <p className="mt-1 text-sm leading-7 text-zinc-600 dark:text-zinc-300">{chapter.videoSays}</p>
      </div>

      <div className="rounded-xl bg-amber-950/30 border border-amber-700/40 p-3">
        <p className="text-xs font-bold text-amber-600 dark:text-amber-300">السر البرمجي</p>
        <p className="mt-1 text-sm leading-7">{chapter.secret}</p>
      </div>

      <div className="rounded-xl bg-emerald-950/40 border border-emerald-700/40 p-3">
        <p className="text-xs font-bold text-emerald-300">المختبر الحي — شغّله بنفسك</p>
        <p className="mt-1 text-sm font-semibold">{chapter.lab.labelAr}</p>
        <p className="mt-1 text-sm leading-6 text-emerald-100/90">{chapter.lab.proves}</p>
        <p className={`${MUTED} mt-2 flex flex-wrap items-center gap-2`}>
          <span className={PILL}>مطبَّق</span>
          <code className="text-[10px] break-all" dir="ltr">
            {chapter.lab.command}
          </code>
        </p>
      </div>

      <p className="text-xs leading-6 text-zinc-500 dark:text-zinc-400">
        <b>حدّ المعلومة:</b> {chapter.limit}
      </p>
    </article>
  );
}

const LEARNING_PATH = [
  'ابدأ من أطروحة الحلقة: المشكلة أداة خاطئة لمهمة خاطئة — اكتب دالة الاختيار قبل لمس أي أداة',
  'اقرأ كل فصل مع وسم مصدره؛ فصلان فقط «نص مفرّغ في اللقطة» والبقية من وصف الفيديو وأجندته المعلنة',
  'شغّل مختبر التوجيه: كاميرا مجانية وسياق Google يقرران الأداة قبل الذوق',
  'درّب البرومبت بالخانات الثلاث (موضوع محدد، جمهور، غرض) — وامضِ قائمة تحقق بعد كل تلخيص',
  'اقرأ «حدّ المعلومة» — أرقام الادعاءات مسجلة بوسوم أساسها وإفصاح الروابط التابعة في اللقطة',
];

export default function RightToolPage() {
  const t = totals();
  return (
    <main
      dir="rtl"
      className="min-h-screen bg-zinc-50 dark:bg-[#0b0d12] text-zinc-900 dark:text-zinc-100 p-6 md:p-12"
    >
      <div className="max-w-4xl mx-auto space-y-8">
        <header className="space-y-3">
          <Link href="/learn/ai-roadmap" className="text-xs text-brand-red-500 hover:underline">
            ← المسار السابق: خريطة الطريق إلى مهندس ذكاء اصطناعي
          </Link>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight">
            سحر بايثون · الأداة الصح في المكان الصح
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
            مسار عملي من حلقة «{rightTool.meta.sourceTitle}» — قناة {rightTool.meta.channel}،
            رُفعت {rightTool.meta.uploadedAt} ومدتها <bdi dir="ltr">{t.duration}</bdi>.{' '}
            {t.chapters} فصول بترتيب أجندة النقاط الخمس المعلنة، وستة مختبرات بايثون قياسية ({t.transcriptChapters}{' '}
            فصول موسومة «نص مفرّغ في اللقطة»). السجل من لقطة{' '}
            <code className="text-[10px]">{rightTool.meta.captureEvidence}</code> ({t.capturedAt}).
          </p>
          <p className="text-sm leading-relaxed">
            <a
              href={rightTool.meta.source}
              target="_blank"
              rel="noreferrer"
              className="underline text-brand-red-500"
            >
              شاهد الحلقة على يوتيوب أولًا
            </a>{' '}
            ثم عد وشغّل مختبر كل محور — التوجيه والبرومبت والتغطية تُفهم بالكود لا بالحفظ.
            ملحوظة قبليّة: {rightTool.meta.prerequisite}
          </p>
          <p className={`${MUTED} leading-relaxed`}>
            تغطية النص المفرّغ محدودة معلنة: {rightTool.meta.transcriptCoverage}.
          </p>
        </header>

        <section className={CARD} aria-label="طريق التعلم">
          <h2 className="text-base font-bold">طريق التعلم — خمس خطوات لكل فصل</h2>
          <ol className="space-y-1">
            {LEARNING_PATH.map((step, i) => (
              <li key={step} className="text-sm leading-6 text-zinc-600 dark:text-zinc-300">
                <bdi dir="ltr" className="text-zinc-400">
                  {i + 1}.
                </bdi>{' '}
                {step}
              </li>
            ))}
          </ol>
        </section>

        {chaptersByRank().map((chapter) => (
          <ChapterCard key={chapter.id} chapter={chapter} />
        ))}

        <section className={CARD} aria-label="فهرس المختبرات">
          <h2 className="text-base font-bold">فهرس المختبرات — {t.labs} مختبرًا بلا اعتماديات</h2>
          <ul className="space-y-1">
            {rightTool.labs.map((lab) => (
              <li key={lab.id} className="text-sm leading-6 text-zinc-600 dark:text-zinc-300">
                <b>{lab.labelAr}</b> — {lab.proves}
                <br />
                <code className="text-[10px] break-all" dir="ltr">
                  {lab.command}
                </code>
              </li>
            ))}
          </ul>
        </section>

        <footer
          className={`${MUTED} leading-relaxed border-t border-zinc-200 dark:border-zinc-800 pt-4 space-y-2`}
        >
          <p>
            حدود معلنة: النص المفرّغ المُستَرجَع ينقطع في منتصف جملة Claude؛ الفصول من
            «العروض التقديمية» موسومة «وصف الفيديو» اعتمادًا على أجندة الحلقة المعلنة ووصفه.
            الحلقة لم تنشر فصولًا زمنية فلا ختم زمنيًّا في أي بطاقة. أرقام الادعاءات
            (40–50%، خمسة أضعاف، الأسعار والحدود) مسجلة كما قالها المتحدث لحظة التسجيل،
            ووصف الفيديو نفسه يفصح عن روابط تابعة وإخلاء مسؤولية تعليمي — والمسار لا يوصي
            بأي أداة ولا يتحقق من مواصفاتها الحية.
          </p>
          <p>
            البوابة: <code className="text-[10px]">{rightTool.meta.checkCommand}</code> — تعيد
            بناء السجل من اللقطة بايتًا ببايت وتفحص مرساة كل مختبر. التحديث:{' '}
            {rightTool.meta.updateNote}. المنهج الكامل والتمارين في{' '}
            <code className="text-[10px]">docs/RIGHT-TOOL-PYTHON-MAGIC-AR.md</code>.
          </p>
          <p>
            التتمة الخامسة:{' '}
            <Link href="/learn/elzero-journey" className="underline">
              رحلة الزيرو: نجاح بلا شهادة
            </Link>{' '}
            — بودكاست بترولي كاملًا (دخول ببلاش، بحث، أتمتة، وذكاء بلا وساطة سطحية).
          </p>
          <p>
            كل المسارات في نظامٍ واحد:{' '}
            <Link href="/learn" className="underline">
              فهرس نظام التعلم
            </Link>
            .
          </p>
        </footer>
      </div>
    </main>
  );
}
