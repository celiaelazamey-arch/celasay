import React from 'react';
import Link from 'next/link';
import SecondaryPageShell from '@/components/SecondaryPageShell';
import { neuralNetwork, chaptersByRank, totals, type NeuralChapter } from '@/lib/neuralNetwork';

/**
 * صفحة مسار «الشبكة العصبية» — الحلقة الثالثة من «عقل في ضيافة الغندور»
 * (وايدبوت)، فصلًا بفصل مع مختبر بايثون حي لكل فصل.
 *
 * قاعدتا الصفحة أختا /learn/ai-history:
 * 1. لا رقم بلا ملف — الفصول والمختبرات من السجل الملتزَم، وبوابة
 *    --check تثبت مرساة كل مختبر على الشجرة الحيّة.
 * 2. الغياب يُعلَن — كل فصل موسوم بمستوى مصدره (النص المفرّغ ينقطع عند
 *    الذكاء الفائق)، ومتطلب قبلي معلن: مسار الجزء الأول.
 */

export const dynamic = 'force-dynamic';

const CARD =
  'rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12151e] p-5 space-y-3';
const MUTED = 'text-[11px] text-zinc-500 dark:text-zinc-400';
const PILL =
  'text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold';
const LEVEL_PILL: Record<NeuralChapter['sourceLevel'], string> = {
  transcript:
    'text-[10px] px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-600 dark:text-sky-400 font-semibold',
  description:
    'text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 font-semibold',
  background:
    'text-[10px] px-2 py-0.5 rounded-full bg-zinc-500/15 text-zinc-600 dark:text-zinc-400 font-semibold',
};

function ChapterCard({ chapter }: { chapter: NeuralChapter }) {
  return (
    <article className={CARD}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">
          <bdi dir="ltr" className="text-zinc-400">
            {chapter.rank}.
          </bdi>{' '}
          {chapter.titleAr}{' '}
          <span className="text-sm text-zinc-500 dark:text-zinc-400" dir="ltr">
            ({chapter.timestampLabel})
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
  'ابدأ من المسار التمهيدي /learn/ai-history إن لم تبنِ العصبونة والبيرسيبترون والانتشار الخلفي بعد',
  'شاهد افتتاح الحلقة (00:00) واسأل: رصدت السيارة شيئًا — لماذا لم تعرف ما هو؟',
  'اقرأ كل فصل مع وسم مصدره وطابعه الزمني من وصف الفيديو الرسمي',
  'شغّل مختبر الفصل وشاهد التوزيع والقرار والخطأ بأرقامهم لا بانطباعهم',
  'اقرأ «حدّ المعلومة» — خاصة أين تنقطع التغطية وأين يبدأ التبسيط',
];

export default function NeuralNetworkPage() {
  const t = totals();
  return (
    <SecondaryPageShell current="learn" currentPath="/learn/neural-network">
      <div className="space-y-8">
        <header className="space-y-3">
          <Link href="/learn/ai-history" className="text-xs text-brand-red-500 hover:underline">
            ← المسار التمهيدي: كيف بدأ الذكاء الاصطناعي؟
          </Link>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight">
            سحر بايثون · داخل الشبكة العصبية
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
            مسار عملي من الحلقة الثالثة «{neuralNetwork.meta.sourceTitle}» — قناة{' '}
            {neuralNetwork.meta.channel}، رُفعت {neuralNetwork.meta.uploadedAt} ومدتها{' '}
            <bdi dir="ltr">{t.duration}</bdi>. {t.chapters} فصول بفواصل وصفها الرسمية، وستة
            مختبرات بايثون قياسية ({t.transcriptChapters} فصول موسومة «نص مفرّغ في اللقطة»).
            السجل من لقطة <code className="text-[10px]">{neuralNetwork.meta.captureEvidence}</code>{' '}
            ({t.capturedAt}).
          </p>
          <p className="text-sm leading-relaxed">
            <a
              href={neuralNetwork.meta.source}
              target="_blank"
              rel="noreferrer"
              className="underline text-brand-red-500"
            >
              شاهد الحلقة على يوتيوب أولًا
            </a>{' '}
            ثم عد وشغّل مختبر كل فصل — الرؤية والقرار والخطأ تُفهم بالتشغيل لا بالحكاية. المتطلب
            القبلي: {neuralNetwork.meta.prerequisite}
          </p>
          <p className={`${MUTED} leading-relaxed`}>
            تغطية النص المفرّغ محدودة معلنة: {neuralNetwork.meta.transcriptCoverage}.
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
            {neuralNetwork.labs.map((lab) => (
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
            حدود معلنة: النص المفرّغ المُستَرجَع ينقطع عند حديث الذكاء الفائق؛ الفصول من 08:46
            موسومة «وصف الفيديو» اعتمادًا على فصول الوصف الرسمي. المختبرات مبادئ مصغّرة مشغّلة —
            مصنّف رؤية تعليمي لا منطق سيارة حقيقي، وتصنيف النماذج الحديثة بين الضيق والعام نقاش
            مفتوح تعلنه الحلقة نفسها.
          </p>
          <p>
            البوابة: <code className="text-[10px]">{neuralNetwork.meta.checkCommand}</code> —
            تعيد بناء السجل من اللقطة بايتًا ببايت وتفحص مرساة كل مختبر. التحديث:{' '}
            {neuralNetwork.meta.updateNote}. المنهج الكامل والتمارين في{' '}
            <code className="text-[10px]">docs/NEURAL-NETWORK-PYTHON-MAGIC-AR.md</code>.
          </p>
          <p>
            التتمة الثانية:{' '}
            <Link href="/learn/legend-laws" className="underline">
              قوانين أساطير البرمجة الأربعة
            </Link>{' '}
            — حلقة «هل تتوقف عن تعلم البرمجة؟» بمنهج بوابة الإجماع والتدقيق الجنائي ومختبراتها
            الستة على هذا الأساس نفسه.
          </p>
          <p>
            كل المسارات في نظامٍ واحد: <Link href="/learn" className="underline">فهرس نظام التعلم</Link>.
          </p>
        </footer>
      </div>
    </SecondaryPageShell>
  );
}
