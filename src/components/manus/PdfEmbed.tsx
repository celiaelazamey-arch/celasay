/**
 * PdfEmbed — عنوان «المستند كما هو» داخل الصفحة الأصلية + إحالة للفتح.
 *
 * الشكل المعتمد هو **عنوان** يحمل الصفحة المختارة وعنوانها المستخرج آلياً،
 * وليس إطاراً مضمّناً: متصفحات كثيرة لا تعرض PDF في iframe، والوديعة
 * تُقرأ على أحجام شاشة مختلفة. الفتح في تبويب جديد يمنح القارئ الملف كاملاً
 * بلا أن نبني عارضاً وهمياً يدّعي أنه المستند.
 *
 * بيانات الصفحة تأتي من التقرير المولّد (`manusPdfReport.json`)، وعنوانها
 * يظهر كما استخرجته الأداة بلا تنعيم — لذلك قد يبدو مقصوصاً في حروف
 * الوصل؛ هذا سقف رسمي معلن في `SCOPE_LIMITS` لا خطأ عرض.
 */
'use client';

import React from 'react';
import { ExternalLink, FileText } from 'lucide-react';
import { CHROME } from '@/data/manusTourData';
import { REPORT, pickDocumentPage } from '@/lib/manusDoc';

export default function PdfEmbed({ docHref }: { docHref: string }) {
  const pageIndex = pickDocumentPage(REPORT.pages);
  const page = REPORT.pages.find((row) => row.index === pageIndex) ?? REPORT.pages[0];

  return (
    <div className="rounded-2xl border border-arena-border bg-arena-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid h-10 w-10 place-items-center rounded-xl bg-arena-elevated text-arena-accent-hover">
            <FileText size={18} aria-hidden />
          </span>
          <div>
            <p className="text-xs uppercase tracking-wide text-slate-500">{CHROME.previewLabel}</p>
            <p className="mt-1 text-sm font-semibold text-white">
              صفحة {page.index} من {REPORT.totals.pages} · «{page.heading}»
            </p>
            <p className="mt-1 font-mono text-[11px] text-slate-500">
              chars={page.chars} · draw_ops={page.draw_ops} · kind={page.kind}
            </p>
          </div>
        </div>
        <a
          href={docHref}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex items-center gap-2 rounded-xl border border-arena-border bg-arena-elevated px-4 py-2 text-sm font-medium text-slate-200 transition hover:border-arena-accent hover:text-white"
        >
          <ExternalLink size={15} aria-hidden />
          {CHROME.openDoc}
        </a>
      </div>
      <p className="mt-4 border-t border-arena-border pt-3 text-xs leading-relaxed text-slate-400">
        الصفحة المختارة هي الأعلى درجة (محارف + 2×عمليات رسم)، وهي قاعدة الأداة نفسها
        المُختبرة في <span className="font-mono text-slate-300">src/lib/manusDoc.ts</span>. التقرير
        الكامل في الحزمة، وزر الفتح يوصلك إلى الملف الأصلي لا إلى نسخة معاد رسمها.
      </p>
    </div>
  );
}
