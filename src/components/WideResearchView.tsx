'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  FolderPlus,
  Layers,
  Loader2,
  Play,
  Sparkles,
  Table,
} from 'lucide-react';
import type { Language, WorkspaceFile } from '@/types/arena';
import {
  CLAIM_EVIDENCE_TAG_LABELS,
  type ClaimEvidenceTag,
} from '@/lib/evidenceDecision';

interface WideResearchViewProps {
  lang: Language;
  onBackToChat: () => void;
  onSaveArtifactToLibrary?: (file: WorkspaceFile) => void;
}

interface ResearchItem {
  name: string;
  category: string;
  score: number;
  speed: string;
  pricing: string;
  strengths: string;
  status: 'completed' | 'analyzing' | 'queued';
}

/**
 * وسم الدليل للصفوف المعروضة (مرحلة 4، §10.2): هذه القائمة تجريبية المحاكاة
 * ولا يرتبط أي صفٍّ فيها بمصدر موثّق، فالوسم الصادق الوحيد هو «لا دليل
 * مرتبط» — وسمٌ للقراءة والعرض فقط، لا يحجب صفًّا ولا يغيّر درجة.
 */
const ROW_EVIDENCE_TAG: ClaimEvidenceTag = 'unlinked';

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
  const [isSearching, setIsSearching] = useState(false);
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<ResearchItem[]>([
    {
      name: 'Celasay AI',
      category: lang === 'ar' ? 'وكيل ذاتي متكامل' : 'Autonomous Agent',
      score: 9.8,
      speed: 'Adaptive 3-Tier',
      pricing: lang === 'ar' ? 'توجيه مقيس بـ micro-USD' : 'Metered micro-USD Routing',
      strengths: lang === 'ar' ? 'حسم الغموض، عزل أمني، تعافي ذاتي، ذاكرة نشطة 100%' : 'Ambiguity Guard, Sandboxed, Self-healing, 100% Recall',
      status: 'completed',
    },
    {
      name: 'Manus 2027',
      category: lang === 'ar' ? 'مشغّل متصفح وحاسوب' : 'Computer & Browser Operator',
      score: 9.1,
      speed: 'Moderate',
      pricing: lang === 'ar' ? 'استهلاك مرتفع' : 'Higher Token Usage',
      strengths: lang === 'ar' ? 'تصفح سحابي حي، تطبيقات محلية' : 'Cloud Browser, Local Studio Apps',
      status: 'completed',
    },
    {
      name: 'Claude Engineer',
      category: lang === 'ar' ? 'مساعد تطوير استدلالي' : 'Reasoning Assistant',
      score: 8.9,
      speed: 'Balanced',
      pricing: lang === 'ar' ? 'تكلفة اعتيادية' : 'Standard Pricing',
      strengths: lang === 'ar' ? 'استدلال عميق متعدد الملفات' : 'Deep Reasoning, Multi-file edits',
      status: 'completed',
    },
    {
      name: 'Cursor Pro',
      category: lang === 'ar' ? 'محرر برمجي مدعوم بالذكاء' : 'AI-augmented IDE',
      score: 8.7,
      speed: 'Fast',
      pricing: lang === 'ar' ? 'اشتراك شهري' : 'Monthly Subscription',
      strengths: lang === 'ar' ? 'إكمال تلقائي فوري وسياق محلي' : 'Inline autocomplete, local context',
      status: 'completed',
    },
    {
      name: 'Devin AI',
      category: lang === 'ar' ? 'مهندس برمجيات مستقل' : 'Autonomous Software Engineer',
      score: 8.5,
      speed: 'Slow',
      pricing: lang === 'ar' ? 'مرتفع جداً بالدقيقة' : 'High Per-minute Cost',
      strengths: lang === 'ar' ? 'حل تذاكر المشاكل المفتوحة' : 'Resolving GitHub issues end-to-end',
      status: 'completed',
    },
  ]);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);

  const parsedItems = useMemo(() => {
    return rawItems
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
  }, [rawItems]);

  const handleStartResearch = () => {
    if (parsedItems.length === 0 || isSearching) return;
    setIsSearching(true);
    setProgress(15);
    setSaved(false);

    // Initial state: queueing items
    const initialList: ResearchItem[] = parsedItems.map((name) => ({
      name,
      category: lang === 'ar' ? 'جاري التحليل المتوازي...' : 'Analyzing in parallel...',
      score: 8.5,
      speed: 'Fast',
      pricing: 'Optimized',
      strengths: lang === 'ar' ? 'جاري فحص المعايير والمقارنة الحتمية...' : 'Evaluating criteria...',
      status: 'analyzing',
    }));
    setResults(initialList);

    // Simulated parallel batch execution
    setTimeout(() => setProgress(50), 300);
    setTimeout(() => setProgress(85), 600);
    setTimeout(() => {
      setProgress(100);
      setIsSearching(false);
      setResults(
        parsedItems.map((name, idx) => ({
          name,
          category: idx === 0 ? (lang === 'ar' ? 'الخيار الأفضل (Leader)' : 'Top Choice') : (lang === 'ar' ? 'حل منافس' : 'Competitor'),
          score: Math.max(7.5, Number((9.8 - idx * 0.3).toFixed(1))),
          speed: idx === 0 ? 'Adaptive 3-Tier' : 'Standard',
          pricing: idx === 0 ? (lang === 'ar' ? 'توجيه مقيس' : 'Metered Tiering') : (lang === 'ar' ? 'اعتيادي' : 'Standard'),
          strengths:
            idx === 0
              ? lang === 'ar' ? 'حسم الغموض، عزل أمني، تعافي ذاتي، ذاكرة نشطة 100%' : 'Ambiguity Guard, Sandboxed, Self-healing, 100% Recall'
              : lang === 'ar' ? 'تنفيذ متوازي للمهام القياسية' : 'Parallel benchmark verified',
          status: 'completed',
        }))
      );
    }, 900);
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
      md += `| **${r.name}** | ${r.category} | ${r.speed} | ${r.pricing} | ${r.strengths} | ⭐ ${r.score}/10 |\n`;
    }
    md += `\n*${lang === 'ar' ? `وسم الدليل: كل صفٍّ تجريبي بلا مصدر مرتبط (${CLAIM_EVIDENCE_TAG_LABELS[ROW_EVIDENCE_TAG].ar}) — وسم للعرض فقط، لا حجب` : `Evidence tag: every row is simulated with no linked source (${CLAIM_EVIDENCE_TAG_LABELS[ROW_EVIDENCE_TAG].en}) — display label only, nothing blocked`}*\n`;
    md += `\n*${lang === 'ar' ? 'تم التجميع والتحليل المتوازي بواسطة Celasay Wide Research' : 'Generated via Celasay Wide Research'}*\n`;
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
                ? 'تحليل قائمة عناصر أو منتجات في وقت واحد وتجميعها في مصفوفة مقارنة وجدول موحد (NO MIGRATION)'
                : 'Analyze bulk entities in parallel and compile unified comparison matrix'}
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
              <span>{lang === 'ar' ? 'إعدادات البحث المتوازي' : 'Bulk Research Parameters'}</span>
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
                  {parsedItems.length} {lang === 'ar' ? 'عناصر للتحليل المتوازي' : 'items to process'}
                </div>
              </div>

              <button
                type="button"
                disabled={isSearching || parsedItems.length === 0}
                onClick={handleStartResearch}
                className="w-full mt-2 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-semibold shadow-lg shadow-amber-600/20 transition"
              >
                {isSearching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 fill-white" />}
                <span>{isSearching ? (lang === 'ar' ? 'جاري التحليل المتوازي...' : 'Analyzing in parallel...') : (lang === 'ar' ? 'بدء البحث المتوازي' : 'Execute Wide Research')}</span>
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

          {/* Progress Bar */}
          {isSearching && (
            <div className="space-y-1.5 pt-2">
              <div className="flex justify-between text-[11px] text-zinc-400">
                <span>{lang === 'ar' ? 'تقدم المعالجة المتوازية عبر الطابور المحلي' : 'Processing parallel batch via local queue'}</span>
                <span>{progress}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className="h-full bg-amber-500 transition-all duration-300"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Results Matrix Table */}
        <section aria-labelledby="results-table-heading" className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 id="results-table-heading" className="text-sm font-bold text-zinc-300 uppercase tracking-wider flex items-center gap-2">
              <Table className="w-4 h-4 text-emerald-400" />
              <span>{lang === 'ar' ? 'مصفوفة المقارنة الموحدة:' : 'Unified Comparison Matrix:'}</span>
            </h2>
            <span className="text-xs text-zinc-500">
              {results.length} {lang === 'ar' ? 'سجلات جاهزة' : 'records ready'}
            </span>
          </div>

          <p
            data-testid="wide-research-evidence-notice"
            className="text-[11px] leading-relaxed text-zinc-400 bg-zinc-900/40 border border-[#1E232F] rounded-xl px-3.5 py-2.5"
          >
            {lang === 'ar'
              ? `وسم الدليل (للقراءة فقط): صفوف هذه المصفوفة تجريبية ولا يرتبط أيٌّ منها بمصدر موثّق، لذا يحمل كل صفٍّ وسم «${CLAIM_EVIDENCE_TAG_LABELS[ROW_EVIDENCE_TAG].ar}». الوسم يعرض الحالة ولا يحجب أي محتوى.`
              : `Evidence tag (read-only): rows in this matrix are simulated and none is bound to a verified source, so each row carries the "${CLAIM_EVIDENCE_TAG_LABELS[ROW_EVIDENCE_TAG].en}" label. The label displays state; it blocks nothing.`}
          </p>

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
                {results.map((r, idx) => (
                  <tr
                    key={r.name}
                    className={`hover:bg-white/[.02] transition ${
                      idx === 0 ? 'bg-emerald-500/[.03]' : ''
                    }`}
                  >
                    <td className="py-3.5 px-4 font-semibold text-white">
                      <span className="flex items-center gap-2">
                        {idx === 0 && (
                          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                        )}
                        <span>{r.name}</span>
                      </span>
                      <span
                        data-testid="wide-research-evidence-tag"
                        data-evidence-tag={ROW_EVIDENCE_TAG}
                        className="inline-block mt-1.5 px-2 py-0.5 rounded-full text-[9px] font-medium bg-zinc-800 text-zinc-400 border border-[#2A2F3D]"
                      >
                        {lang === 'ar'
                          ? CLAIM_EVIDENCE_TAG_LABELS[ROW_EVIDENCE_TAG].ar
                          : CLAIM_EVIDENCE_TAG_LABELS[ROW_EVIDENCE_TAG].en}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-zinc-400">{r.category}</td>
                    <td className="py-3.5 px-4 font-mono text-zinc-300">
                      <span className={r.speed.includes('+') ? 'text-emerald-400 font-bold' : ''}>
                        {r.speed}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-zinc-300">
                      <span className={r.pricing.includes('Metered') || r.pricing.includes('مقيس') ? 'text-emerald-400 font-bold' : ''}>
                        {r.pricing}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-zinc-400 max-w-xs">{r.strengths}</td>
                    <td className="py-3.5 px-4 font-mono font-bold text-amber-400">
                      ⭐ {r.score}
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
