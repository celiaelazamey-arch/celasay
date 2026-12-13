import React from 'react';
import Link from 'next/link';
import { legendsMirror, legendsByRank, totals } from '@/lib/legendsMirror';

/**
 * صفحة «مرآة العظماء» — ما يأخذه النظام من مقال «أعظم المبرمجين في العالم».
 *
 * قاعدتا الصفحة أختا قاعدتَي /system:
 * 1. لا رقم بلا ملف — كل اسم وادعاء هنا من لقطة المقال الملتزَمة، وكل درس
 *    مربوط بملف حقيقي في هذه الشجرة وبوابة --check تثبت مرساته.
 * 2. الغياب يُعلَن — طبقتان معلنَتَان لا مخلوطتان: «كما نشره المقال» (ادعاءات
 *    بتاريخها، بما فيها ما هو محل نظر تحريري) و«تطبيقنا الهندسي» (اجتهاد
 *    بشري مُختبَر بمرساة، لا قول عن العظيم ولا سيرة موثقة).
 */

export const dynamic = 'force-dynamic';

const CARD =
  'rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12151e] p-5 space-y-3';
const MUTED = 'text-[11px] text-zinc-500 dark:text-zinc-400';
const PILL =
  'text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold';

function LegendCard({ legend }: { legend: ReturnType<typeof legendsByRank>[number] }) {
  return (
    <article className={CARD}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">
          <bdi dir="ltr" className="text-zinc-400">
            {legend.rank}.
          </bdi>{' '}
          {legend.nameAr}
        </h2>
        <span className="text-xs text-zinc-500 dark:text-zinc-400" dir="ltr">
          {legend.nameEn}
        </span>
      </header>

      <div>
        <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400">كما نشره المقال (2021)</p>
        <ul className="mt-1 space-y-1">
          {legend.publishedClaims.map((claim) => (
            <li key={claim} className="text-sm leading-6 text-zinc-600 dark:text-zinc-300">
              · {claim}
            </li>
          ))}
        </ul>
      </div>

      <div className="rounded-xl bg-emerald-950/40 border border-emerald-700/40 p-3">
        <p className="text-xs font-bold text-emerald-300">تطبيقنا الهندسي (اجتهاد مُختبَر)</p>
        <p className="mt-1 text-sm font-semibold">{legend.lesson.principle}</p>
        <p className="mt-1 text-sm leading-6 text-emerald-100/90">{legend.lesson.application}</p>
        <p className={`${MUTED} mt-2 flex flex-wrap items-center gap-2`}>
          <span className={PILL}>مطبَّق</span>
          مرساة الدرس: <code className="text-[10px] break-all">{legend.lesson.anchor.path}</code>
        </p>
      </div>

      <a
        href={legend.sourceUrl}
        target="_blank"
        rel="noreferrer"
        className="text-xs underline text-zinc-500 dark:text-zinc-400"
      >
        مراجعة ادعاءات المصدر في المقال
      </a>
    </article>
  );
}

export default function LegendsPage() {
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
            مرآة العظماء · ما يتعلّمه النظام من أعظم المبرمجين
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
            {t.legends} عظيمًا من مقال «{legendsMirror.meta.sourceTitle}» ({t.sourcePublished})،
            و{t.lessons} درسًا هندسيًا كلٌّ مرساته ملف حقيقي في هذه الشجرة. طبقتان معلنَتان:{' '}
            <b>الادعاء كما نشره المقال</b> بتاريخه، و<b>التطبيق الهندسي</b> اجتهاد بشري
            مُختبَر — لا سير موثقة ولا حقائق مُتحقَّقة. المصدر:{' '}
            <code className="text-[10px]">{legendsMirror.meta.captureEvidence}</code> ({t.capturedAt}).
          </p>
        </header>

        {legendsByRank().map((legend) => (
          <LegendCard key={legend.id} legend={legend} />
        ))}

        <footer
          className={`${MUTED} leading-relaxed border-t border-zinc-200 dark:border-zinc-800 pt-4 space-y-2`}
        >
          <p>
            حدود معلنة: ادعاءات المقال تُنقل كما نُشرت بما فيها ما هو محل نظر تحريري
            (نسبة «90% من التطبيقات بلغة C»، و«أول لغة OOP»، وصياغات متأخرة عن 2021) —
            ملاحظات التحرير في <code className="text-[10px]">docs/LEGENDS-MIRROR-AR.md</code>{' '}
            ولا تُدمج في الادعاءات صامتة.
          </p>
          <p>
            البوابة: <code className="text-[10px]">python3 tools/legends_mirror.py --check</code>{' '}
            — تعيد بناء السجل من اللقطة بايتًا ببايت، وتفحص أن كل درس مربوط بملف وعلامة
            «مطبَّق». التحديث من الحيّ:{' '}
            <code className="text-[10px]">{legendsMirror.meta.updateCommand}</code> (يحتاج شبكة إلى
            codingmirror.com، وهو مسار غير مُختبَر في بيئة البناء).
          </p>
        </footer>
      </div>
    </main>
  );
}
