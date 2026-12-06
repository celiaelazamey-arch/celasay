'use client';

import React, { useState } from 'react';
import { Trophy, Search, ArrowLeft, Sparkles } from 'lucide-react';
import { LEADERBOARD_DATA } from '@/data/arenaData';
import { Language } from '@/types/arena';

interface LeaderboardViewProps {
  lang: Language;
  onBackToChat: () => void;
  onSelectModelForChat: (modelName: string) => void;
}

type CategoryKey = 'agent' | 'coding' | 'overall' | 'vision' | 'arabic';

export default function LeaderboardView({
  lang,
  onBackToChat,
  onSelectModelForChat,
}: LeaderboardViewProps) {
  const [category, setCategory] = useState<CategoryKey>('agent');
  const [query, setQuery] = useState('');
  const [openWeightOnly, setOpenWeightOnly] = useState(false);

  const categories: { key: CategoryKey; labelAr: string; labelEn: string }[] = [
    { key: 'agent', labelAr: 'الوكلاء المستقلون (Agent)', labelEn: 'Agentic Coding' },
    { key: 'coding', labelAr: 'البرمجة (Coding)', labelEn: 'WebDev & Coding' },
    { key: 'overall', labelAr: 'التصنيف العام', labelEn: 'Overall' },
    { key: 'arabic', labelAr: 'اللغة العربية', labelEn: 'Arabic' },
    { key: 'vision', labelAr: 'الرؤية البصرية', labelEn: 'Vision' },
  ];

  const sorted = [...LEADERBOARD_DATA]
    .filter((m) => (!openWeightOnly ? true : m.isOpenWeight))
    .filter(
      (m) =>
        m.name.toLowerCase().includes(query.toLowerCase()) ||
        m.provider.toLowerCase().includes(query.toLowerCase())
    )
    .sort((a, b) => b.scores[category] - a.scores[category]);

  return (
    <main className="flex-1 overflow-y-auto p-6 md:p-10 bg-zinc-50 dark:bg-[#0c0e13] text-zinc-900 dark:text-zinc-100">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-amber-500 mb-1">
              <Trophy className="w-4 h-4" />
              <span>FRONTIER MODEL LEADERBOARD</span>
              <span className="px-2 py-0.5 rounded-full bg-zinc-200/70 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 text-[10px] font-medium">
                {lang === 'ar'
                  ? 'لقطة بيانات تجريبية ثابتة'
                  : 'Static demo snapshot'}
              </span>
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold">
              {lang === 'ar'
                ? 'لوحة صدارة نماذج الذكاء الاصطناعي'
                : 'AI Model Leaderboard'}
            </h1>
          </div>

          <button
            onClick={onBackToChat}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'العودة إلى الوكيل' : 'Back to Agent'}</span>
          </button>
        </div>

        {/* Category Pills & Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#12151e] p-3 rounded-2xl border border-zinc-200 dark:border-zinc-800">
          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat.key}
                onClick={() => setCategory(cat.key)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                  category === cat.key
                    ? 'bg-indigo-600 text-white'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
              >
                {lang === 'ar' ? cat.labelAr : cat.labelEn}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs cursor-pointer text-zinc-600 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={openWeightOnly}
                onChange={(e) => setOpenWeightOnly(e.target.checked)}
                className="rounded accent-indigo-600"
              />
              <span>{lang === 'ar' ? 'مفتوح المصدر فقط' : 'Open-Weight Only'}</span>
            </label>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute top-2.5 start-3" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={lang === 'ar' ? 'ابحث عن نموذج...' : 'Filter models...'}
                className="ps-8 pe-3 py-1.5 rounded-xl text-xs bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Leaderboard Table */}
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12151e] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400 bg-zinc-50/70 dark:bg-[#161a26]">
                  <th className="py-3 px-4 text-start">#</th>
                  <th className="py-3 px-4 text-start">
                    {lang === 'ar' ? 'النموذج' : 'Model'}
                  </th>
                  <th className="py-3 px-4 text-start">
                    {lang === 'ar' ? 'المزود' : 'Organization'}
                  </th>
                  <th className="py-3 px-4 text-start">
                    {lang === 'ar' ? 'التقييم (Elo)' : 'Score (Elo)'}
                  </th>
                  <th className="py-3 px-4 text-start">95% CI</th>
                  <th className="py-3 px-4 text-start">
                    {lang === 'ar' ? 'الأصوات' : 'Votes'}
                  </th>
                  <th className="py-3 px-4 text-start">
                    {lang === 'ar' ? 'الترخيص' : 'License'}
                  </th>
                  <th className="py-3 px-4 text-end"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/70">
                {sorted.map((entry, index) => {
                  const score = entry.scores[category];
                  return (
                    <tr
                      key={entry.name}
                      className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40 transition"
                    >
                      <td className="py-3.5 px-4 font-bold text-indigo-500">
                        {index + 1}
                      </td>
                      <td className="py-3.5 px-4 font-semibold">{entry.name}</td>
                      <td className="py-3.5 px-4 text-zinc-500 dark:text-zinc-400 text-xs">
                        {entry.provider}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-emerald-500">
                            {score}
                          </span>
                          <div className="w-24 h-1.5 bg-zinc-200 dark:bg-zinc-800 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-indigo-500 rounded-full"
                              style={{
                                width: `${Math.min(100, Math.max(25, (score - 1300) * 0.7))}%`,
                              }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-zinc-400" dir="ltr">
                        {entry.ci}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs">
                        {entry.votes.toLocaleString()}
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${
                            entry.isOpenWeight
                              ? 'bg-emerald-500/15 text-emerald-500'
                              : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400'
                          }`}
                        >
                          {entry.license}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-end">
                        <button
                          onClick={() => onSelectModelForChat(entry.name)}
                          className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-500/25 font-medium"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>{lang === 'ar' ? 'جرّبه' : 'Test'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </main>
  );
}
