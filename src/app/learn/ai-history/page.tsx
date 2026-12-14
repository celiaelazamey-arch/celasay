import React from 'react';
import Link from 'next/link';
import { aiHistory, erasByRank, totals, type AiHistoryEra } from '@/lib/aiHistory';

/**
 * صفحة مسار «سحر بايثون» — تاريخ الذكاء الاصطناعي من وثائقي «ما بعد الصفر»
 * (الجزء الأول)، كل عصر مربوط بمختبر بايثون قابل للتشغيل في الشجرة.
 *
 * قاعدتا الصفحة أختا قاعدتَي /system و/legends:
 * 1. لا رقم بلا ملف — كل عصر ومختبر هنا من السجل الملتزَم aiHistory.json،
 *    وبوابة --check تثبت مرساة كل مختبر على الشجرة الحيّة.
 * 2. الغياب يُعلَن — كل عصر موسوم بمستوى مصدره لأن النص المفرّغ
 *    المُستَرجَع ينقطع عند ELIZA (1966)؛ لا ندّعي تغطية كاملة.
 */

export const dynamic = 'force-dynamic';

const CARD =
  'rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12151e] p-5 space-y-3';
const MUTED = 'text-[11px] text-zinc-500 dark:text-zinc-400';
const PILL =
  'text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold';
const LEVEL_PILL: Record<AiHistoryEra['sourceLevel'], string> = {
  transcript:
    'text-[10px] px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-600 dark:text-sky-400 font-semibold',
  description:
    'text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 font-semibold',
  background:
    'text-[10px] px-2 py-0.5 rounded-full bg-zinc-500/15 text-zinc-600 dark:text-zinc-400 font-semibold',
};

function EraCard({ era }: { era: AiHistoryEra }) {
  return (
    <article className={CARD}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">
          <bdi dir="ltr" className="text-zinc-400">
            {era.rank}.
          </bdi>{' '}
          {era.titleAr}{' '}
          <span className="text-sm text-zinc-500 dark:text-zinc-400" dir="ltr">
            ({era.yearLabel})
          </span>
        </h2>
        <span className={LEVEL_PILL[era.sourceLevel]}>المصدر: {era.sourceLevelAr}</span>
      </header>
      <p className="text-xs text-zinc-500 dark:text-zinc-400" dir="ltr">
        {era.titleEn}
      </p>

      <div>
        <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400">ما يقوله الفيديو</p>
        <p className="mt-1 text-sm leading-7 text-zinc-600 dark:text-zinc-300">{era.videoSays}</p>
      </div>

      <div className="rounded-xl bg-amber-950/30 border border-amber-700/40 p-3">
        <p className="text-xs font-bold text-amber-600 dark:text-amber-300">السر البرمجي</p>
        <p className="mt-1 text-sm leading-7">{era.secret}</p>
      </div>

      <div className="rounded-xl bg-emerald-950/40 border border-emerald-700/40 p-3">
        <p className="text-xs font-bold text-emerald-300">المختبر الحي — شغّله بنفسك</p>
        <p className="mt-1 text-sm font-semibold">{era.lab.labelAr}</p>
        <p className="mt-1 text-sm leading-6 text-emerald-100/90">{era.lab.proves}</p>
        <p className={`${MUTED} mt-2 flex flex-wrap items-center gap-2`}>
          <span className={PILL}>مطبَّق</span>
          <code className="text-[10px] break-all" dir="ltr">
            {era.lab.command}
          </code>
        </p>
      </div>

      <p className="text-xs leading-6 text-zinc-500 dark:text-zinc-400">
        <b>حدّ المعلومة:</b> {era.limit}
      </p>
    </article>
  );
}

const LEARNING_PATH = [
  'شاهد الوثائقي واسمع السؤال الكبير: هل تفهم الآلة ما تقوله؟',
  'اقرأ كل عصر من البطاقات أدناه مع وسم مصدره الصريح',
  'شغّل مختبر العصر بنفس الأمر المكتوب وشاهد البرهان بأرقامه',
  'قارن السر البرمجي بما رأيته في المخرجات — لا تصدّق بلا تشغيل',
  'اقرأ «حدّ المعلومة» قبل أي عصر تالي: ما لا يثبته المختبر لا يُدّعى',
];

const SECRETS = [
  ['الوزن (weight)', 'الرقم الذي يعدّله التدريب فيقرر قوة كل إشارة'],
  ['الخطأ / الخسارة (loss)', 'مسافة قابلة للقياس بين التوقع والصحيح تُصغّر عمدًا'],
  ['التدرج (gradient)', 'اتجاه تصحيح كل وزن بحسب حصته من الخطأ'],
  ['التمثيل (representation)', 'تحويل المدخل إلى أرقام تتعلم المنظومة عليها'],
  ['البحث (search)', 'توليد البدائل وتقليمها حين تكون القواعد مغلقة'],
  ['الانتباه (attention)', 'أوزان صلة ديناميكية بين الرموز داخل السياق نفسه'],
  ['التوقع التالي (next-token)', 'تدريب النموذج على «ما التالي؟» فيصير التوليد سلاسل قرارات صغيرة'],
  ['الشتاء (AI winter)', 'انهيار التمويل والثقة حين يسبق السردُ القدرةَ المقاسة'],
] as const;

export default function AiHistoryPage() {
  const t = totals();
  return (
    <main
      dir="rtl"
      className="min-h-screen bg-zinc-50 dark:bg-[#0b0d12] text-zinc-900 dark:text-zinc-100 p-6 md:p-12"
    >
      <div className="max-w-4xl mx-auto space-y-8">
        <header className="space-y-3">
          <Link href="/system" className="text-xs text-brand-red-500 hover:underline">
            ← حالة الحراس
          </Link>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight">
            سحر بايثون · كيف بدأ الذكاء الاصطناعي؟
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
            مسار تعليمي نظامي من وثائقي «{aiHistory.meta.sourceTitle}» — قناة{' '}
            {aiHistory.meta.channel}، رُفع {aiHistory.meta.uploadedAt} ومدته{' '}
            <bdi dir="ltr">{t.duration}</bdi>. {t.eras} عصرًا تاريخيًا، كلٌّ منها مبنيٌّ بمختبر
            بايثون قياسي قابل للتشغيل ({t.labs} مختبرات)، و{t.transcriptEras} عصور موسومة «نص
            مفرّغ في اللقطة». السجل من لقطة{' '}
            <code className="text-[10px]">{aiHistory.meta.captureEvidence}</code> ({t.capturedAt}).
          </p>
          <p className="text-sm leading-relaxed">
            <a
              href={aiHistory.meta.source}
              target="_blank"
              rel="noreferrer"
              className="underline text-brand-red-500"
            >
              شاهد الوثائقي على يوتيوب أولًا
            </a>{' '}
            ثم عد هنا وشغّل كل مختبر بعصره — المعرفة التي لا تُشغَّل لا تُصدَّق.
          </p>
          <p className={`${MUTED} leading-relaxed`}>
            تغطية النص المفرّغ محدودة معلنة: {aiHistory.meta.transcriptCoverage}.
          </p>
        </header>

        <section className={CARD} aria-label="طريق التعلم">
          <h2 className="text-base font-bold">طريق التعلم — خمس خطوات لكل عصر</h2>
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

        {erasByRank().map((era) => (
          <EraCard key={era.id} era={era} />
        ))}

        <section className={CARD} aria-label="قاموس الأسرار البرمجية">
          <h2 className="text-base font-bold">قاموس الأسرار البرمجية — من المختبرات</h2>
          <ul className="space-y-1">
            {SECRETS.map(([term, meaning]) => (
              <li key={term} className="text-sm leading-6 text-zinc-600 dark:text-zinc-300">
                <b>{term}</b> — {meaning}
              </li>
            ))}
          </ul>
        </section>

        <section className={CARD} aria-label="فهرس المختبرات">
          <h2 className="text-base font-bold">فهرس المختبرات — {t.labs} مختبرًا بلا اعتماديات</h2>
          <ul className="space-y-1">
            {aiHistory.labs.map((lab) => (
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
            حدود معلنة: النص المفرّغ المُستَرجَع ينقطع عند ELIZA (1966)؛ العصور اللاحقة موسومة
            «وصف الفيديو» أو «خلفية قياسية» ولا تُقدَّم كنص مفرّغ. المختبرات تثبت مبادئ مصغّرة
            قابلة للتشغيل، لا نماذج إنتاج ولا ادعاء فهم آلي — وسؤال «هل تفهم؟» هو موضوع الجزء
            الثاني المعلن في الوثائقي نفسه، لا محسوم هنا.
          </p>
          <p>
            البوابة: <code className="text-[10px]">{aiHistory.meta.checkCommand}</code> — تعيد
            بناء السجل من اللقطة بايتًا ببايت وتفحص مرساة كل مختبر. التحديث: {aiHistory.meta.updateNote}.
            المنهج الكامل والتمارين في <code className="text-[10px]">docs/AI-HISTORY-PYTHON-MAGIC-AR.md</code>.
          </p>
          <p>
            التتمة: <Link href="/learn/neural-network" className="underline">داخل الشبكة العصبية</Link>{' '}
            — الحلقة الثالثة للغندور (الرؤية والقرار والخطأ والبيانات) بمختبراتها الستة على هذا
            الأساس نفسه.
          </p>
          <p>
            كل المسارات في نظامٍ واحد: <Link href="/learn" className="underline">فهرس نظام التعلم</Link>.
          </p>
        </footer>
      </div>
    </main>
  );
}
