'use client';

import React, { useEffect, useState } from 'react';
import { ArrowLeft, RefreshCw, Search, Sparkles, Trophy } from 'lucide-react';
import type { Language, LiveLeaderboardEntry } from '@/types/arena';

interface LeaderboardViewProps {
  lang: Language;
  onBackToChat: () => void;
  onSelectModelForChat: (modelName: string) => void;
}

interface LeaderboardPayload {
  ok?: boolean;
  source?: string;
  generatedAt?: string;
  ballotCount?: number;
  truncated?: boolean;
  entries?: LiveLeaderboardEntry[];
  error?: string;
}

export default function LeaderboardView({
  lang,
  onBackToChat,
  onSelectModelForChat,
}: LeaderboardViewProps) {
  const ar = lang === 'ar';
  const [query, setQuery] = useState('');
  const [payload, setPayload] = useState<LeaderboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [chartMetric, setChartMetric] = useState<'elo' | 'votes' | 'wins'>('elo');

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/leaderboard', { cache: 'no-store' });
      const data = (await res.json()) as LeaderboardPayload;
      setPayload(res.ok ? data : { ok: false, error: data.error || `http-${res.status}` });
    } catch {
      setPayload({ ok: false, error: 'network-error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    fetch('/api/leaderboard', { cache: 'no-store' })
      .then(async (response) => {
        const data = (await response.json()) as LeaderboardPayload;
        return response.ok ? data : { ok: false, error: data.error || `http-${response.status}` };
      })
      .then((data) => {
        if (!cancelled) setPayload(data);
      })
      .catch(() => {
        if (!cancelled) setPayload({ ok: false, error: 'network-error' });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const normalized = query.trim().toLowerCase();
  const rows = Array.isArray(payload?.entries) ? payload.entries : [];
  const entries = normalized
    ? rows.filter(
        (entry) =>
          entry.name.toLowerCase().includes(normalized) ||
          entry.provider.toLowerCase().includes(normalized) ||
          entry.modelId.toLowerCase().includes(normalized)
      )
    : rows;

  return (
    <main className="flex-1 overflow-y-auto p-6 md:p-10 bg-zinc-50 dark:bg-[#0c0e13] text-zinc-900 dark:text-zinc-100">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex flex-wrap items-center gap-2 text-xs font-semibold text-emerald-500 mb-1">
              <Trophy className="w-4 h-4" />
              <span>CELASAY LIVE BATTLE LEADERBOARD</span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 text-[10px] font-medium">
                {ar ? 'أصوات Battle الحية فقط' : 'Live Battle votes only'}
              </span>
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold">
              {ar ? 'لوحة صدارة النماذج الحية' : 'Live Model Leaderboard'}
            </h1>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {ar
                ? `${payload?.ballotCount ?? 0} بطاقة تصويت موثقة؛ المواجهات القالبية لا تدخل الحساب.`
                : `${payload?.ballotCount ?? 0} persisted ballots; template battles are excluded.`}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 text-xs font-semibold disabled:opacity-50">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              {ar ? 'تحديث' : 'Refresh'}
            </button>
            <button onClick={onBackToChat} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-red-500 hover:bg-brand-red-400 text-white text-xs font-semibold transition">
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{ar ? 'العودة إلى الوكيل' : 'Back to Agent'}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#12151e] p-3 rounded-2xl border border-zinc-200 dark:border-zinc-800">
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Elo K=24 · 95% CI {ar ? 'تقريبي' : 'approximate'}
            {payload?.truncated ? ` · ${ar ? 'النتيجة محدودة بآخر 5000 سجل' : 'limited to 5,000 records'}` : ''}
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute top-2.5 start-3" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={ar ? 'ابحث عن نموذج...' : 'Filter models...'} className="ps-8 pe-3 py-1.5 rounded-xl text-xs bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:outline-none" />
          </div>
        </div>

        {payload?.ok !== false && entries.length > 0 && (
          <section
            aria-labelledby="leaderboard-chart-title"
            className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12151e] p-4 md:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 id="leaderboard-chart-title" className="font-bold text-sm">
                  {ar ? 'مقارنة تفاعلية للنماذج' : 'Interactive model comparison'}
                </h2>
                <p className="text-[11px] text-zinc-500 mt-1">
                  {ar ? 'مبنية فقط على أصوات Battle الحية المحفوظة.' : 'Based only on persisted live Battle votes.'}
                </p>
              </div>
              <div role="group" aria-label={ar ? 'مقياس الرسم البياني' : 'Chart metric'} className="flex gap-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 p-1">
                {(['elo', 'votes', 'wins'] as const).map((metric) => {
                  const label = metric === 'elo'
                    ? 'Elo'
                    : metric === 'votes'
                      ? (ar ? 'الأصوات' : 'Votes')
                      : (ar ? 'الفوز' : 'Wins');
                  return (
                    <button
                      key={metric}
                      type="button"
                      aria-pressed={chartMetric === metric}
                      onClick={() => setChartMetric(metric)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${chartMetric === metric ? 'bg-white dark:bg-zinc-800 text-brand-red-500 shadow-sm' : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100'}`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="overflow-x-auto">
              <svg
                role="img"
                aria-label={ar ? `رسم ${chartMetric === 'elo' ? 'Elo' : chartMetric === 'votes' ? 'الأصوات' : 'الفوز'} للنماذج الحية` : `Live model ${chartMetric} chart`}
                viewBox={`0 0 760 ${entries.slice(0, 8).length * 48 + 12}`}
                className="w-full min-w-[520px] text-zinc-500"
              >
                {(() => {
                  const chartEntries = entries.slice(0, 8);
                  const metricValue = (entry: LiveLeaderboardEntry) => entry[chartMetric];
                  const maxValue = Math.max(1, ...chartEntries.map(metricValue));
                  return chartEntries.map((entry, index) => {
                    const value = metricValue(entry);
                    const y = index * 48 + 22;
                    const barWidth = Math.max(3, (value / maxValue) * 430);
                    return (
                      <g key={entry.modelId} tabIndex={0} className="outline-none focus-visible:opacity-75">
                        <title>{`${entry.name}: ${value} ${chartMetric}`}</title>
                        <text x="0" y={y + 4} fontSize="12" fill="currentColor">{entry.name.slice(0, 24)}</text>
                        <rect x="250" y={y - 12} width="430" height="18" rx="9" fill="currentColor" opacity="0.08" />
                        <rect x="250" y={y - 12} width={barWidth} height="18" rx="9" fill="#e44b5f" />
                        <text x="700" y={y + 3} fontSize="12" fontWeight="700" fill="currentColor">{value}</text>
                      </g>
                    );
                  });
                })()}
              </svg>
            </div>
          </section>
        )}

        {payload?.ok === false ? (
          <div role="alert" className="rounded-2xl border border-red-500/35 bg-red-500/10 p-5 text-sm text-red-400">
            {ar ? 'تعذّر تحميل لوحة الصدارة الحية: ' : 'Could not load live leaderboard: '}
            <span className="font-mono">{payload.error}</span>
          </div>
        ) : loading && !payload ? (
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-8 text-center text-sm text-zinc-500">
            {ar ? 'جارٍ تحميل الأصوات الحية…' : 'Loading live votes…'}
          </div>
        ) : entries.length === 0 ? (
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12151e] p-8 text-center">
            <Trophy className="mx-auto h-8 w-8 text-zinc-500" />
            <div className="mt-3 text-sm font-bold">
              {rows.length > 0
                ? (ar ? 'لا توجد نماذج تطابق البحث' : 'No models match this filter')
                : (ar ? 'لا توجد أصوات Battle حية بعد' : 'No live Battle votes yet')}
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              {rows.length > 0
                ? (ar ? 'جرّب عبارة بحث أخرى.' : 'Try a different search term.')
                : (ar ? 'شغّل مواجهة حية بين مزوّدين مختلفين وصوّت؛ سيُحفظ التصويت ويظهر هنا.' : 'Run a live battle between two providers and vote; the persisted ballot will appear here.')}
            </p>
          </div>
        ) : (
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12151e] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400 bg-zinc-50/70 dark:bg-[#161a26]">
                    <th className="py-3 px-4 text-start">#</th>
                    <th className="py-3 px-4 text-start">{ar ? 'النموذج' : 'Model'}</th>
                    <th className="py-3 px-4 text-start">{ar ? 'المزوّد' : 'Provider'}</th>
                    <th className="py-3 px-4 text-start">Elo</th>
                    <th className="py-3 px-4 text-start">95% CI</th>
                    <th className="py-3 px-4 text-start">{ar ? 'فوز/تعادل/خسارة' : 'W/T/L'}</th>
                    <th className="py-3 px-4 text-start">{ar ? 'الأصوات' : 'Votes'}</th>
                    <th className="py-3 px-4 text-end"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/70">
                  {entries.map((entry) => (
                    <tr key={entry.modelId} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40 transition">
                      <td className="py-3.5 px-4 font-bold text-brand-red-500">{entry.rank}</td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold">{entry.name}</div>
                        <div className="font-mono text-[10px] text-zinc-500">{entry.modelId}</div>
                      </td>
                      <td className="py-3.5 px-4 text-zinc-500 dark:text-zinc-400 text-xs">{entry.provider}</td>
                      <td className="py-3.5 px-4 font-mono font-bold text-emerald-500">{entry.elo}</td>
                      <td className="py-3.5 px-4 font-mono text-xs text-zinc-400" dir="ltr">{entry.ci}</td>
                      <td className="py-3.5 px-4 font-mono text-xs" dir="ltr">{entry.wins}/{entry.ties}/{entry.losses}</td>
                      <td className="py-3.5 px-4 font-mono text-xs">{entry.votes}</td>
                      <td className="py-3.5 px-4 text-end">
                        <button onClick={() => onSelectModelForChat(entry.modelId)} className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-brand-red-500/12 text-brand-red-600 dark:text-brand-red-300 hover:bg-brand-red-500/25 font-medium">
                          <Sparkles className="w-3 h-3" />
                          <span>{ar ? 'جرّبه' : 'Test'}</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
