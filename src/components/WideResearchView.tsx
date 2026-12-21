'use client';

import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Copy, FolderPlus, Layers, Table } from 'lucide-react';
import type { Language, WorkspaceFile } from '@/types/arena';

interface WideResearchViewProps {
  lang: Language;
  onBackToChat: () => void;
  onSaveArtifactToLibrary?: (file: WorkspaceFile) => void;
}

const TEMPLATES = {
  ar: [
    { title: 'وكلاء البرمجة', topic: 'مقارنة وكلاء البرمجة', items: ['Celasay AI', 'Manus', 'Claude', 'Cursor', 'Devin'], fields: ['القدرات', 'السرعة', 'التكلفة', 'الخصوصية'] },
    { title: 'قواعد البيانات', topic: 'مقارنة قواعد البيانات السحابية', items: ['Supabase', 'Neon', 'PlanetScale', 'Firebase'], fields: ['نوع البيانات', 'الكمون', 'الباقة المجانية', 'الأمان'] },
    { title: 'الاستضافة', topic: 'مقارنة منصات استضافة الويب', items: ['Vercel', 'Cloudflare Pages', 'Netlify', 'Render'], fields: ['زمن النشر', 'التسعير', 'دعم Next.js', 'القيود'] },
  ],
  en: [
    { title: 'Coding agents', topic: 'Coding agents comparison', items: ['Celasay AI', 'Manus', 'Claude', 'Cursor', 'Devin'], fields: ['Capabilities', 'Speed', 'Cost', 'Privacy'] },
    { title: 'Databases', topic: 'Cloud databases comparison', items: ['Supabase', 'Neon', 'PlanetScale', 'Firebase'], fields: ['Engine', 'Latency', 'Free tier', 'Security'] },
    { title: 'Hosting', topic: 'Web hosting platforms comparison', items: ['Vercel', 'Cloudflare Pages', 'Netlify', 'Render'], fields: ['Deploy time', 'Pricing', 'Next.js support', 'Limits'] },
  ],
} as const;

export default function WideResearchView({ lang, onBackToChat, onSaveArtifactToLibrary }: WideResearchViewProps) {
  const ar = lang === 'ar';
  const [topic, setTopic] = useState(ar ? 'مقارنة وكلاء البرمجة' : 'Coding agents comparison');
  const [rawItems, setRawItems] = useState('Celasay AI\nManus\nClaude\nCursor\nDevin');
  const [rawCriteria, setRawCriteria] = useState(ar ? 'القدرات\nالسرعة\nالتكلفة\nالخصوصية' : 'Capabilities\nSpeed\nCost\nPrivacy');
  const [rows, setRows] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);

  const items = useMemo(
    () => [...new Set(rawItems.split('\n').map((value) => value.trim()).filter(Boolean))].slice(0, 20),
    [rawItems]
  );
  const criteria = useMemo(
    () => [...new Set(rawCriteria.split('\n').map((value) => value.trim()).filter(Boolean))].slice(0, 8),
    [rawCriteria]
  );
  const matrixReady = rows.length > 0 && criteria.length > 0;
  const BackArrow = ar ? ArrowRight : ArrowLeft;

  const applyTemplate = (template: (typeof TEMPLATES)['ar'][number] | (typeof TEMPLATES)['en'][number]) => {
    setTopic(template.topic);
    setRawItems(template.items.join('\n'));
    setRawCriteria(template.fields.join('\n'));
    setRows([]);
    setSaved(false);
  };

  const buildDraft = () => {
    if (items.length === 0 || criteria.length === 0) return;
    setRows(items);
    setSaved(false);
  };

  const markdown = () => {
    const columns = [ar ? 'العنصر' : 'Item', ...criteria];
    const lines = [`# ${topic.trim() || (ar ? 'مصفوفة مقارنة' : 'Comparison matrix')}`, '', `| ${columns.join(' | ')} |`, `| ${columns.map(() => '---').join(' | ')} |`];
    for (const row of rows) lines.push(`| ${row.replaceAll('|', '\\|')} | ${criteria.map(() => ' ').join(' | ')} |`);
    lines.push('', ar
      ? '> مسودة فارغة أُنشئت محليًا. لم يُجرَ بحث أو تحقق من البيانات.'
      : '> Blank draft generated locally. No research or data verification was performed.');
    return `${lines.join('\n')}\n`;
  };

  const copyDraft = async () => {
    if (!matrixReady) return;
    if (!navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(markdown());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const saveDraft = () => {
    if (!matrixReady || !onSaveArtifactToLibrary) return;
    const slug = topic.toLowerCase().replace(/[^a-z0-9\u0621-\u064A]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
    const file: WorkspaceFile = {
      path: `docs/research/${slug || 'comparison-matrix'}.md`,
      content: markdown(),
      originalContent: '',
      language: 'markdown',
      updatedAt: new Date().toISOString(),
    };
    onSaveArtifactToLibrary(file);
    setSaved(true);
  };

  return (
    <div data-testid="wide-research-view" className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[#0B0D11] text-zinc-100" dir={ar ? 'rtl' : 'ltr'}>
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[#1E232F] bg-[#0B0D11]/95 px-4 py-3 backdrop-blur-md sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <button type="button" onClick={onBackToChat} className="shrink-0 rounded-xl p-2 text-zinc-400 transition hover:bg-white/[.06] hover:text-white" aria-label={ar ? 'العودة للمحادثة' : 'Back to chat'}>
            <BackArrow className="h-5 w-5" aria-hidden="true" />
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Layers className="h-5 w-5 text-amber-400" aria-hidden="true" />
              <h1 className="text-base font-bold sm:text-lg">{ar ? 'مخطط البحث والمقارنة' : 'Research & comparison planner'}</h1>
              <span className="rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                {ar ? 'مسودة محلية' : 'Local draft'}
              </span>
            </div>
            <p className="mt-1 text-xs leading-5 text-zinc-400">
              {ar ? 'أنشئ هيكل مقارنة قابلًا للتعبئة. لا يجلب هذا العرض بيانات ولا ينفّذ بحثًا تلقائيًا.' : 'Create a fillable comparison scaffold. This view does not fetch data or run research.'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" disabled={!matrixReady} onClick={() => void copyDraft()} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-white/[.06] disabled:cursor-not-allowed disabled:opacity-45">
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{copied ? (ar ? 'نُسخت المسودة' : 'Draft copied') : (ar ? 'نسخ Markdown' : 'Copy Markdown')}</span>
          </button>
          <button type="button" disabled={!matrixReady || !onSaveArtifactToLibrary} onClick={saveDraft} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-45">
            <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{saved ? (ar ? 'حُفظت المسودة' : 'Draft saved') : (ar ? 'حفظ المسودة' : 'Save draft')}</span>
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-5 p-4 sm:p-6 lg:p-8">
        <section aria-labelledby="research-config-heading" className="space-y-4 rounded-2xl border border-[#252a35] bg-[#12151C] p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="research-config-heading" className="flex items-center gap-2 text-sm font-bold text-zinc-200">
              <Table className="h-4 w-4 text-amber-400" aria-hidden="true" />
              {ar ? 'إعداد مسودة المقارنة' : 'Configure a comparison draft'}
            </h2>
            <div className="flex flex-wrap items-center gap-2" aria-label={ar ? 'قوالب المسودة' : 'Draft templates'}>
              <span className="text-[11px] text-zinc-500">{ar ? 'قوالب:' : 'Templates:'}</span>
              {TEMPLATES[lang].map((template) => (
                <button key={template.title} type="button" onClick={() => applyTemplate(template)} className="min-h-8 rounded-lg border border-zinc-700 px-2.5 py-1 text-[11px] text-zinc-300 transition hover:border-amber-500/50 hover:text-white">
                  {template.title}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <label className="block space-y-1.5 text-xs font-medium text-zinc-300">
              <span>{ar ? 'موضوع المقارنة' : 'Comparison topic'}</span>
              <input value={topic} onChange={(event) => setTopic(event.target.value)} className="min-h-10 w-full rounded-lg border border-zinc-700 bg-[#0B0D11] px-3 py-2 text-sm text-white outline-none focus:border-amber-500" />
            </label>
            <label className="block space-y-1.5 text-xs font-medium text-zinc-300">
              <span>{ar ? 'العناصر — عنصر واحد في كل سطر، حتى 20' : 'Items — one per line, up to 20'}</span>
              <textarea value={rawItems} onChange={(event) => setRawItems(event.target.value)} rows={5} className="w-full rounded-lg border border-zinc-700 bg-[#0B0D11] px-3 py-2 font-mono text-sm text-white outline-none focus:border-amber-500" />
            </label>
            <label className="block space-y-1.5 text-xs font-medium text-zinc-300 lg:col-span-2">
              <span>{ar ? 'معايير المقارنة — معيار واحد في كل سطر، حتى 8' : 'Comparison criteria — one per line, up to 8'}</span>
              <textarea value={rawCriteria} onChange={(event) => setRawCriteria(event.target.value)} rows={3} className="w-full rounded-lg border border-zinc-700 bg-[#0B0D11] px-3 py-2 font-mono text-sm text-white outline-none focus:border-amber-500" />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[.06] pt-4">
            <p className="text-xs text-zinc-400" aria-live="polite">
              {items.length} {ar ? 'عنصرًا' : 'items'} · {criteria.length} {ar ? 'معايير' : 'criteria'}
              {(items.length === 20 || criteria.length === 8) && <span className="ms-2 text-amber-300">{ar ? 'طُبّق الحد الأقصى للعرض' : 'Display limit reached'}</span>}
            </p>
            <button type="button" disabled={!items.length || !criteria.length} onClick={buildDraft} className="min-h-10 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-amber-500 disabled:cursor-not-allowed disabled:opacity-45">
              {ar ? 'إنشاء مصفوفة فارغة' : 'Create blank matrix'}
            </button>
          </div>
        </section>

        <section aria-labelledby="results-table-heading" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="results-table-heading" className="text-sm font-bold text-zinc-200">{ar ? 'مصفوفة المقارنة' : 'Comparison matrix'}</h2>
            <span className="text-xs text-zinc-500">{rows.length} {ar ? 'صفوف في المسودة' : 'draft rows'}</span>
          </div>
          {rows.length ? (
            <div className="overflow-x-auto rounded-xl border border-[#252a35] bg-[#12151C]">
              <table className="w-full min-w-[36rem] border-collapse text-start text-xs">
                <caption className="sr-only">{ar ? 'مصفوفة مقارنة فارغة قابلة للتعبئة' : 'Blank fillable comparison matrix'}</caption>
                <thead className="bg-white/[.04] text-zinc-300">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-start font-semibold">{ar ? 'العنصر' : 'Item'}</th>
                    {criteria.map((criterion) => <th scope="col" key={criterion} className="px-4 py-3 text-start font-semibold">{criterion}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[.06]">
                  {rows.map((row) => (
                    <tr key={row}>
                      <th scope="row" className="px-4 py-3 text-start font-semibold text-white">{row}</th>
                      {criteria.map((criterion) => <td key={criterion} className="px-4 py-3 text-zinc-600"><span aria-label={ar ? 'حقل فارغ' : 'Blank field'}>—</span></td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-zinc-700 px-5 py-10 text-center">
              <Table className="mx-auto h-6 w-6 text-zinc-500" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium text-zinc-300">{ar ? 'لم تُنشأ مصفوفة بعد' : 'No matrix yet'}</p>
              <p className="mt-1 text-xs text-zinc-500">{ar ? 'أدخل العناصر والمعايير ثم أنشئ مسودة فارغة لتعبئتها بنفسك.' : 'Add items and criteria, then create a blank draft to fill in yourself.'}</p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
