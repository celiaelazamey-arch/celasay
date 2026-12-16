'use client';

import React from 'react';
import { ShieldCheck, ShieldAlert, PenTool, Layers, CircleAlert } from 'lucide-react';
import type { CouncilRecord, CouncilSeat, Language } from '@/types/arena';

/**
 * لوحة «المجلس الاستشاري» — ثلاث بطاقات ونتيجة واحدة معلنة السبب.
 *
 * قرارات العرض الثلاثة:
 * 1. **القرار في الأعلى لا في الأسفل.** المستخدم يقرأ الحكم أولًا ثم التفاصيل؛
 *    عكس الترتيب يجعل القرار مفاجأة بعد ثلاث شاشات.
 * 2. **وسم المصدر على كل بطاقة.** رأي من قالب لا يُعرض بثقة رأي من نموذج؛
 *    الشفافية هنا سطر لا صفحة.
 * 3. **الاعتراض المانع بلون مختلف عن الشرط.** خلطهما يجعل كل ملاحظة تبدو
 *    حاجزًا، فيتوقف المستخدم عن القراءة.
 */

interface CouncilPanelProps {
  council: CouncilRecord;
  lang: Language;
}

const SEAT_ICON: Record<CouncilSeat, React.ComponentType<{ className?: string }>> = {
  architect: Layers,
  auditor: ShieldAlert,
  designer: PenTool,
};

const VERDICT_STYLE: Record<CouncilRecord['decision'], string> = {
  proceed: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  'proceed-with-conditions': 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400',
  blocked: 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-400',
  incomplete: 'border-zinc-400/40 bg-zinc-500/10 text-zinc-600 dark:text-zinc-300',
};

const VERDICT_LABEL: Record<CouncilRecord['decision'], { ar: string; en: string }> = {
  proceed: { ar: 'يُنفَّذ', en: 'Proceed' },
  'proceed-with-conditions': { ar: 'يُنفَّذ بشروط', en: 'Proceed with conditions' },
  blocked: { ar: 'موقوف', en: 'Blocked' },
  incomplete: { ar: 'غير مكتمل', en: 'Incomplete' },
};

export default function CouncilPanel({ council, lang }: CouncilPanelProps) {
  const ar = lang === 'ar';
  const verdict = VERDICT_LABEL[council.decision];

  return (
    <div className="space-y-3 pt-2" data-testid="council-panel">
      {/* وسم صدق [8]: المجلس استشاري — توصية لا تنفيذ (CELIA-ENGINEERING-LAWS §4). */}
      <div
        data-testid="council-scope"
        className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 px-3 py-2 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-400"
      >
        {ar
          ? 'المجلس استشاري: توصية معلّلة للمستخدم فقط — لا يُنفَّذ شيء تلقائياً ولا تُمنح سلطة تنفيذ (docs/CELIA-ENGINEERING-LAWS-AR.md §4).'
          : 'The council is advisory: a reasoned recommendation to the user only — nothing executes automatically and it holds no execution authority (docs/CELIA-ENGINEERING-LAWS-AR.md §4).'}
      </div>
      <div className={`rounded-xl border px-3.5 py-3 ${VERDICT_STYLE[council.decision]}`}>
        <div className="flex items-center gap-2 font-bold text-sm">
          <ShieldCheck className="w-4 h-4" />
          <span>{ar ? `قرار المجلس: ${verdict.ar}` : `Council decision: ${verdict.en}`}</span>
        </div>
        <p className="mt-1.5 text-[12px] leading-relaxed">{council.rationale}</p>
        <p className="mt-1.5 text-[11px] opacity-80">
          {ar
            ? `آراء من نموذج حقيقي: ${council.liveSeats} · من قالب موسوم: ${council.simulatedSeats}`
            : `Live-model opinions: ${council.liveSeats} · labelled templates: ${council.simulatedSeats}`}
        </p>
        {council.routing && council.routing.length > 0 && (
          <p className="mt-1 text-[10px] opacity-70 font-mono" dir="ltr">
            {council.routing.map((r) => `${r.seat}:${r.modelId}${r.routed ? '' : ' (auto)'}`).join(' · ')}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {council.opinions.map((opinion) => {
          const Icon = SEAT_ICON[opinion.seat] ?? CircleAlert;
          const name = ar ? opinion.seatNameAr : opinion.seatNameEn;
          const note = ar ? opinion.noteAr : opinion.noteEn;
          return (
            <article
              key={opinion.seat}
              data-seat={opinion.seat}
              className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0e1118] p-3.5 space-y-2"
            >
              <header className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-red-500">
                  <Icon className="w-3.5 h-3.5" />
                  {name}
                </span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded ${
                    opinion.simulated
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {opinion.simulated ? (ar ? 'قالب' : 'template') : (ar ? 'نموذج حقيقي' : 'live model')}
                </span>
              </header>
              <p className="text-[12px] leading-relaxed whitespace-pre-wrap">{opinion.content}</p>
              {note && <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{note}</p>}
              <p className="text-[10px] text-zinc-400 dark:text-zinc-500 font-mono" dir="ltr">
                {opinion.source}
              </p>
            </article>
          );
        })}
      </div>
    </div>
  );
}
