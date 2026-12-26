import React from 'react';
import {
  evidenceSummary,
  formatValue,
  isConcerning,
  PANEL_PATH,
  type AutonomyPanelData,
} from '@/lib/autonomyPanel';

/**
 * لوحة الاستقلال — عرضٌ لستة أرقام مقيسة، لا شعار «مشروع يعمل بمفرده».
 *
 * ما تفعله الصفحة: تعرض لكل مؤشر قيمته وحكمه وأدلته. ما لا تفعله: لا تجمعها
 * في درجة واحدة، ولا تخفي مؤشرًا صفرًا. الصفر هنا خبر، لا عيب يُخبَّأ.
 */

const CARD =
  'rounded-2xl border border-zinc-200 dark:border-arena-border bg-white dark:bg-arena-surface p-4 space-y-2';
const MUTED = 'text-[11px] text-zinc-500 dark:text-zinc-400';
const MONO = 'tabular-nums font-black text-2xl tracking-tight';

export default function AutonomyPanel({
  panel,
  missing,
}: {
  panel: AutonomyPanelData | null;
  missing?: string | null;
}) {
  if (!panel) {
    return (
      <section
        id="autonomy"
        aria-labelledby="autonomy-title"
        className={CARD}
        data-autonomy-state="missing"
      >
        <h2 id="autonomy-title" className="text-lg font-bold">
          لوحة الاستقلال · هل يعمل المشروع بغياب صاحبه؟
        </h2>
        <p className="text-sm text-brand-red-500">
          الملف غير مقيس أو مفقود: <bdi className="font-mono">{missing ?? PANEL_PATH}</bdi>
        </p>
        <p className={MUTED}>
          لا تُعرض أصفار بديلة. الغياب يُعلَن، ويُعاد التوليد بـ
          <bdi className="font-mono"> node tools/autonomyPanel.mjs --write</bdi>.
        </p>
      </section>
    );
  }

  return (
    <section id="autonomy" aria-labelledby="autonomy-title" className="space-y-3" data-autonomy-state="measured">
      <div className="space-y-1">
        <h2 id="autonomy-title" className="text-lg font-bold">
          لوحة الاستقلال · هل يعمل المشروع بغياب صاحبه؟
        </h2>
        {panel._why ? <p className={MUTED}>{panel._why}</p> : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {panel.indicators.map((indicator) => (
          <article
            key={indicator.id}
            className={CARD}
            data-indicator={indicator.id}
            aria-label={indicator.label}
          >
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold">{indicator.label}</h3>
              {isConcerning(indicator) ? (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-brand-red-500/15 text-brand-red-500 font-semibold">
                  صفر
                </span>
              ) : null}
            </div>
            <p className={MONO}>{formatValue(indicator)}</p>
            <p className="text-xs text-zinc-700 dark:text-zinc-300">{indicator.verdict}</p>
            <p className={MUTED}>{indicator.detail}</p>
            <details className="text-[11px] text-zinc-500 dark:text-zinc-400">
              <summary className="cursor-pointer select-none">
                الأدلة · <bdi className="font-mono">{evidenceSummary(indicator)}</bdi>
              </summary>
              <ul className="mt-1 space-y-0.5">
                {indicator.evidence.map((entry) => (
                  <li key={entry} className="font-mono break-all">
                    {entry}
                  </li>
                ))}
              </ul>
            </details>
          </article>
        ))}
      </div>

      {panel._noComposite ? (
        <p className={MUTED}>
          {panel._noComposite} المصدر: <bdi className="font-mono">{PANEL_PATH}</bdi>
          {panel._method ? ` — ${panel._method}` : null}
        </p>
      ) : null}
    </section>
  );
}
