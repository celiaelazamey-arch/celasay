'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  FolderPlus,
  Layers,
  Play,
  Sparkles,
  Table,
} from 'lucide-react';
import type { Language, WorkspaceFile } from '@/types/arena';
import {
  CLAIM_EVIDENCE_TAG_LABELS,
  type ClaimEvidenceTag,
} from '@/lib/evidenceDecision';
import { candidateSourcesForItem } from '@/lib/researchCandidates';
import nexusMap from '@/data/nexusMap.json';

interface WideResearchViewProps {
  lang: Language;
  onBackToChat: () => void;
  onSaveArtifactToLibrary?: (file: WorkspaceFile) => void;
}

interface ResearchItem {
  name: string;
  category: string;
  /** null = لم يُدخِل المستخدم درجة بعد — لا تُختلق درجة أبدًا. */
  score: number | null;
  speed: string;
  pricing: string;
  strengths: string;
  status: 'scaffold';
}

/**
 * وسم الدليل للصفوف المعروضة (مرحلة 4، §10.2): الصفوف هياكل فارغة بأسماء
 * من قائمة المستخدم نفسه، بلا أي بيانات مقارنة مُدخلة ولا مصدر مرتبط،
 * فالوسم الصادق هو «لا دليل مرتبط» — وسمٌ للقراءة والعرض فقط.
 */
const ROW_EVIDENCE_TAG: ClaimEvidenceTag = 'unlinked';

/** مسارات الشجرة الحقيقية من الخريطة المولّدة — أساس المرشّحات (موجة 2). */
const REPO_PATHS: string[] = nexusMap.entries.map((entry) => entry.path);

const TEMPLATES = {
  ar: [
    {
      title: 'مقارنة وكلاء البرمجة 2027 (AI Coding Agents)',
      items: ['Celasay AI', 'Manus 2027', 'Claude Engineer', 'Cursor Pro', 'Devin AI'],
      fields: ['السرعة', 'الأمان والعزل', 'التكلفة', 'أبرز ميزة', 'التقييم'],
    },
    {
      title: 'مقارنة قواعد البيانات السحابية (Cloud Databases)',
      items: ['Supabase', 'Neon Postgres', 'PlanetScale', 'Firebase', 'Cloudflare D1'],
      fields: ['نوع البيانات', 'الكمون (Latency)', 'الباقة المجانية', 'الامتثال الأمني', 'التقييم'],
    },
    {
      title: 'مقارنة منصات استضافة الويب (Hosting Platforms)',
      items: ['Vercel', 'Cloudflare Pages', 'Netlify', 'AWS Amplify', 'Render'],
      fields: ['زمن النشر', 'Edge Functions', 'التسعير', 'دعم Next.js', 'التقييم'],
    },
  ],
  en: [
    {
      title: 'AI Coding Agents Benchmark 2027',
      items: ['Celasay AI', 'Manus 2027', 'Claude Engineer', 'Cursor Pro', 'Devin AI'],
      fields: ['Speed', 'Security Isolation', 'Token Cost', 'Key Advantage', 'Rating'],
    },
    {
      title: 'Modern Cloud Databases Comparison',
      items: ['Supabase', 'Neon Postgres', 'PlanetScale', 'Firebase', 'Cloudflare D1'],
      fields: ['Engine', 'Latency', 'Free Tier', 'Compliance', 'Rating'],
    },
    {
      title: 'Frontend Hosting & Deployment Platforms',
      items: ['Vercel', 'Cloudflare Pages', 'Netlify', 'AWS Amplify', 'Render'],
      fields: ['Deploy Time', 'Edge Functions', 'Pricing', 'Next.js Support', 'Rating'],
    },
  ],
};

export default function WideResearchView({
  lang,
  onBackToChat,
  onSaveArtifactToLibrary,
}: WideResearchViewProps) {
  const [topic, setTopic] = useState(
    lang === 'ar' ? 'مقارنة وكلاء البرمجة الذاتية 2027' : '2027 Autonomous Coding Agents Benchmark'
  );
  const [rawItems, setRawItems] = useState(
    'Celasay AI\nManus 2027\nClaude Engineer\nCursor Pro\nDevin AI'
  );
  const [results, setResults] = useState<ResearchItem[]>([]);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);

  const parsedItems = useMemo(() => {
    return rawItems
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
  }, [rawItems]);

  const candidatesByName = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const row of results) {
      if (!map.has(row.name)) map.set(row.name, candidateSourcesForItem(row.name, REPO_PATHS));
    }
    return map;
  }, [results]);

  const handleStartResearch = () => {
    if (parsedItems.length === 0) return;
    setSaved(false);
    // هيكل صادق: صفٌّ فارغ لكل عنصر من قائمة المستخدم — بلا بحث وهمي،
    // بلا درجات، وبلا أي نصٍّ مُختلق. تُملأ الحقول من مصادر المستخدم لاحقًا.
    setResults(
      parsedItems.map((name) => ({
        name,
        category: '',
        score: null,
        speed: '',
        pricing: '',
        strengths: '',
        status: 'scaffold' as const,
      }))
    );
  };

  const handleApplyTemplate = (tmpl: (typeof TEMPLATES)['ar'][0]) => {
    setTopic(tmpl.title);
    setRawItems(tmpl.items.join('\n'));
  };

  const generateMarkdownTable = () => {
    let md = `# ${topic}\n\n`;
    md += `| ${lang === 'ar' ? 'العنصر / المنصة' : 'Item / Platform'} | ${lang === 'ar' ? 'التصنيف' : 'Category'} | ${lang === 'ar' ? 'السرعة' : 'Speed'} | ${lang === 'ar' ? 'التكلفة والوفر' : 'Pricing & Efficiency'} | ${lang === 'ar' ? 'أبرز المزايا' : 'Key Advantages'} | ${lang === 'ar' ? 'التقييم' : 'Score'} |\n`;
    md += '|---|---|---|---|---|---|\n';
    for (const r of results) {
      md += `| **${r.name}** | ${r.category || '—'} | ${r.speed || '—'} | ${r.pricing || '—'} | ${r.strengths || '—'} | ${r.score === null ? '—' : `⭐ ${r.score}/10`} |\n`;
    }
    const candidateLines = results
      .map((r) => ({ name: r.name, candidates: candidateSourcesForItem(r.name, REPO_PATHS) }))
      .filter((r) => r.candidates.length > 0)
      .map((r) => `- ${r.name}: ${r.candidates.join(', ')}`);
    if (candidateLines.length > 0) {
      md += `\n${lang === 'ar' ? 'مرشّحات من شجرة المستودع (ليست أدلة):' : 'Repository-tree candidates (not evidence):'}\n${candidateLines.join('\n')}\n`;
    }
    md += `\n*${lang === 'ar' ? `وسم الدليل: صفوف هيكلية بلا بيانات مُدخلة ولا مصدر مرتبط (${CLAIM_EVIDENCE_TAG_LABELS[ROW_EVIDENCE_TAG].ar}) — تُملأ الحقول من مصادرك أنت قبل أي استنتاج` : `Evidence tag: scaffold rows with no entered data and no linked source (${CLAIM_EVIDENCE_TAG_LABELS[ROW_EVIDENCE_TAG].en}) — fill fields from your own sources before drawing any conclusion`}*\n`;
    md += `\n*${lang === 'ar' ? 'بُني هيكل المقارنة بواسطة Celasay Wide Research — بلا أي بيانات مُدخلة بعد' : 'Comparison scaffold built by Celasay Wide Research — no data entered yet'}*\n`;
    return md;
  };

  const handleCopyMarkdown = () => {
    navigator.clipboard?.writeText(generateMarkdownTable());
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSaveToLibrary = () => {
    const md = generateMarkdownTable();
    const slug = topic.toLowerCase().replace(/[^a-z0-9\u0621-\u064A]+/g, '-').slice(0, 40);
    const newFile: WorkspaceFile = {
      path: `docs/research/${slug || 'wide-research'}.md`,
      content: md,
      originalContent: '',
      language: 'markdown',
      updatedAt: '2026-12-10T12:00:00.000Z',
    };
    onSaveArtifactToLibrary?.(newFile);
    setSaved(true);
  };

  const BackArrow = lang === 'ar' ? ArrowRight : ArrowLeft;

  return (
    <div
      data-testid="wide-research-view"
      className="flex-1 flex flex-col h-full bg-[#0B0D11] text-zinc-100 overflow-y-auto"
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
    >
      {/* Top Header */}
      <header className="sticky top-0 z-20 flex items-center justify-between px-6 py-4 border-b border-[#1E232F] bg-[#0B0D11]/90 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToChat}
            className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/[.06] transition"
            aria-label={lang === 'ar' ? 'العودة للمحادثة' : 'Back to chat'}
          >
            <BackArrow className="w-5 h-5" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <Layers className="w-5 h-5 text-amber-400" />
              <h1 className="text-lg font-bold tracking-tight">
                {lang === 'ar' ? 'البحث الواسع المتوازي (Wide Research)' : 'Wide Research Engine'}
              </h1>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/20">
                Manus-Grade
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              {lang === 'ar'
                ? 'يبني هيكل مقارنة فارغًا من قائمة العناصر التي تكتبها أنت — بلا بيانات مختلقة وبلا درجات (NO MIGRATION)'
                : 'Builds an empty comparison scaffold from the item list you type — no invented data, no scores (NO MIGRATION)'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleCopyMarkdown}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium transition"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>{copied ? (lang === 'ar' ? 'تم النسخ!' : 'Copied!') : (lang === 'ar' ? 'نسخ كـ Markdown' : 'Copy Markdown')}</span>
          </button>

          <button
            type="button"
            onClick={handleSaveToLibrary}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-lg shadow-emerald-600/20 transition"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>{saved ? (lang === 'ar' ? 'حُفظ في المكتبة ✓' : 'Saved to Library ✓') : (lang === 'ar' ? 'حفظ في المكتبة' : 'Save to Library')}</span>
          </button>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-6 md:p-8 space-y-6">
        {/* Input Configuration Card */}
        <div className="p-6 rounded-2xl bg-[#12151C] border border-[#1E232F] space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-zinc-300 uppercase tracking-wider flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400" />
              <span>{lang === 'ar' ? 'إعدادات هيكل المقارنة' : 'Comparison Scaffold Parameters'}</span>
            </span>

            {/* Quick Templates */}
            <div className="hidden sm:flex items-center gap-2 text-xs">
              <span className="text-zinc-500">{lang === 'ar' ? 'نماذج جاهزة:' : 'Templates:'}</span>
              {TEMPLATES[lang].map((tmpl, idx) => (
                <button
                  key={tmpl.title}
                  type="button"
                  onClick={() => handleApplyTemplate(tmpl)}
                  className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-300 transition"
                >
                  {idx + 1}. {tmpl.title.split('(')[0].slice(0, 18)}...
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-1 space-y-3">
              <div>
                <label className="text-xs text-zinc-400 block mb-1">
                  {lang === 'ar' ? 'عنوان المقارنة / الموضوع' : 'Research Topic'}
                </label>
                <input
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-[#0B0D11] border border-[#1E232F] text-xs text-white placeholder-zinc-600 outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="text-xs text-zinc-400 block mb-1">
                  {lang === 'ar' ? 'عدد العناصر المستهدفة' : 'Entity Count'}
                </label>
                <div className="px-3.5 py-2 rounded-xl bg-[#0B0D11] border border-[#1E232F] text-xs text-amber-400 font-mono font-semibold">
                  {parsedItems.length} {lang === 'ar' ? 'عناصر في القائمة' : 'items in list'}
                </div>
              </div>

              <button
                type="button"
                disabled={parsedItems.length === 0}
                onClick={handleStartResearch}
                className="w-full mt-2 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-semibold shadow-lg shadow-amber-600/20 transition"
              >
                <Play className="w-4 h-4 fill-white" />
                <span>{lang === 'ar' ? 'إنشاء هيكل المقارنة' : 'Build comparison scaffold'}</span>
              </button>
            </div>

            <div className="md:col-span-2">
              <label className="text-xs text-zinc-400 block mb-1">
                {lang === 'ar' ? 'قائمة العناصر (عنصر في كل سطر)' : 'Items to Analyze (one per line)'}
              </label>
              <textarea
                rows={6}
                value={rawItems}
                onChange={(e) => setRawItems(e.target.value)}
                placeholder="Item 1&#10;Item 2&#10;Item 3"
                className="w-full px-3.5 py-2 rounded-xl bg-[#0B0D11] border border-[#1E232F] text-xs text-white font-mono placeholder-zinc-600 outline-none focus:border-amber-500 resize-none leading-relaxed"
              />
            </div>
          </div>

        </div>

        {/* Results Matrix Table */}
        <section aria-labelledby="results-table-heading" className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 id="results-table-heading" className="text-sm font-bold text-zinc-300 uppercase tracking-wider flex items-center gap-2">
              <Table className="w-4 h-4 text-emerald-400" />
              <span>{lang === 'ar' ? 'مصفوفة المقارنة الموحدة:' : 'Unified Comparison Matrix:'}</span>
            </h2>
            <span className="text-xs text-zinc-500">
              {results.length} {lang === 'ar' ? 'صفوف هيكلية' : 'scaffold rows'}
            </span>
          </div>

          <p
            data-testid="wide-research-evidence-notice"
            className="text-[11px] leading-relaxed text-zinc-400 bg-zinc-900/40 border border-[#1E232F] rounded-xl px-3.5 py-2.5"
          >
            {lang === 'ar'
              ? `وسم الدليل (للقراءة فقط): صفوف هذه المصفوفة هياكل فارغة بأسماء قائمتك — لم تُدخَل أي بيانات مقارنة بعد، وكل صفٍّ موسوم «${CLAIM_EVIDENCE_TAG_LABELS[ROW_EVIDENCE_TAG].ar}». املأ الحقول من مصادرك قبل أي استنتاج.`
              : `Evidence tag (read-only): rows in this matrix are empty scaffolds named from your list — no comparison data entered yet, and each row carries the "${CLAIM_EVIDENCE_TAG_LABELS[ROW_EVIDENCE_TAG].en}" label. Fill fields from your sources before drawing any conclusion.`}
          </p>

          {results.length === 0 && (
            <p
              data-testid="wide-research-empty-state"
              className="text-[11px] leading-relaxed text-zinc-500 border border-dashed border-[#2A2F3D] rounded-xl px-3.5 py-3"
            >
              {lang === 'ar'
                ? 'لا هيكل بعد: اكتب العناصر في القائمة ثم اضغط «إنشاء هيكل المقارنة». لن تُختلق أي بيانات أو درجات — الصفوف تبدأ فارغة تمامًا وتملؤها من مصادرك أنت.'
                : 'No scaffold yet: type the items, then press "Build comparison scaffold". No data or scores will be invented — rows start completely empty for you to fill from your own sources.'}
            </p>
          )}

          <div className="overflow-x-auto rounded-2xl border border-[#1E232F] bg-[#12151C]">
            <table className="w-full text-start text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#1E232F] bg-zinc-900/50 text-zinc-400">
                  <th className="py-3 px-4 text-start font-semibold">{lang === 'ar' ? 'المنصة / العنصر' : 'Entity'}</th>
                  <th className="py-3 px-4 text-start font-semibold">{lang === 'ar' ? 'التصنيف' : 'Category'}</th>
                  <th className="py-3 px-4 text-start font-semibold">{lang === 'ar' ? 'السرعة والكمون' : 'Speed'}</th>
                  <th className="py-3 px-4 text-start font-semibold">{lang === 'ar' ? 'التكلفة والوفر' : 'Pricing & Efficiency'}</th>
                  <th className="py-3 px-4 text-start font-semibold">{lang === 'ar' ? 'أبرز المزايا' : 'Key Advantages'}</th>
                  <th className="py-3 px-4 text-start font-semibold">{lang === 'ar' ? 'التقييم' : 'Score'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E232F]/70">
                {results.map((r) => (
                  <tr key={r.name} className="hover:bg-white/[.02] transition">
                    <td className="py-3.5 px-4 font-semibold text-white">
                      <span>{r.name}</span>
                      <span
                        data-testid="wide-research-evidence-tag"
                        data-evidence-tag={ROW_EVIDENCE_TAG}
                        className="inline-block mt-1.5 px-2 py-0.5 rounded-full text-[9px] font-medium bg-zinc-800 text-zinc-400 border border-[#2A2F3D]"
                      >
                        {lang === 'ar'
                          ? CLAIM_EVIDENCE_TAG_LABELS[ROW_EVIDENCE_TAG].ar
                          : CLAIM_EVIDENCE_TAG_LABELS[ROW_EVIDENCE_TAG].en}
                      </span>
                      {(candidatesByName.get(r.name)?.length ?? 0) > 0 && (
                        <span
                          data-testid="wide-research-candidate-sources"
                          className="block mt-1 text-[9px] font-mono font-normal text-zinc-500"
                        >
                          {lang === 'ar' ? 'مرشّحات من الشجرة (ليست أدلة): ' : 'Tree candidates (not evidence): '}
                          <span dir="ltr" className="inline-block">
                            {(candidatesByName.get(r.name) ?? []).join(' · ')}
                          </span>
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-zinc-400">{r.category || '—'}</td>
                    <td className="py-3.5 px-4 font-mono text-zinc-300">{r.speed || '—'}</td>
                    <td className="py-3.5 px-4 font-mono text-zinc-300">{r.pricing || '—'}</td>
                    <td className="py-3.5 px-4 text-zinc-400 max-w-xs">{r.strengths || '—'}</td>
                    <td className="py-3.5 px-4 font-mono font-bold text-amber-400">
                      {r.score === null ? '—' : `⭐ ${r.score}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
