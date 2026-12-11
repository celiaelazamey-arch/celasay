'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeftRight, Code2, Copy, FileDiff, RotateCcw, ShieldCheck, X } from 'lucide-react';
import { compareText, type DiffMode, type DiffRow, type TokenPart } from '@/lib/diffEngine';

const EXAMPLE_OLD = `function greet(name) {
    console.log("Hello, " + name);
    return name;
}

greet("world");`;
const EXAMPLE_NEW = [
  'function greet(name) {',
  '    console.log(`Hello, ${name}!`);',
  '    return name.toUpperCase();',
  '}',
  '',
  'greet("World");',
].join('\n');

function Highlighted({ parts, fallback }: { parts?: TokenPart[]; fallback: string }) {
  if (!parts) return <>{fallback}</>;
  return <>{parts.map((part, index) => part.changed
    ? <span key={index} className="rounded bg-amber-200/80 text-amber-950 dark:bg-amber-400/25 dark:text-amber-100">{part.text}</span>
    : <span key={index}>{part.text}</span>)}</>;
}

function DiffPane({ rows, side, mode }: { rows: DiffRow[]; side: 'old' | 'new'; mode: DiffMode }) {
  return <div className="min-w-0 overflow-auto rounded-xl border border-white/10 bg-[#0d1119] font-mono text-[13px] leading-6" dir="ltr">
    {rows.map((row, index) => {
      const text = side === 'old' ? row.oldLine : row.newLine;
      const number = side === 'old' ? row.oldLineNumber : row.newLineNumber;
      const parts = side === 'old' ? row.oldParts : row.newParts;
      const visible = text !== null;
      const color = row.kind === 'removed' && side === 'old'
        ? 'bg-brand-red-500/15 text-brand-red-100'
        : row.kind === 'added' && side === 'new'
          ? 'bg-emerald-500/15 text-emerald-100'
          : row.kind === 'changed'
            ? 'bg-amber-400/10 text-zinc-100'
            : 'text-zinc-300';
      return <div key={`${index}-${side}`} className={`flex min-h-6 ${color}`}>
        <span className="sticky left-0 w-12 shrink-0 select-none border-r border-white/5 px-2 text-right text-zinc-600 bg-[#0d1119]/90">{number ?? ''}</span>
        <span className="w-6 shrink-0 select-none text-center text-zinc-500">{visible && row.kind !== 'equal' ? (side === 'old' ? '−' : '+') : ' '}</span>
        <pre className="m-0 min-w-0 flex-1 whitespace-pre px-2">{visible && row.kind === 'changed' && mode === 'word'
          ? <Highlighted parts={parts} fallback={text ?? ''} />
          : text ?? ''}</pre>
      </div>;
    })}
  </div>;
}

export default function DiffCheckerPage() {
  const [original, setOriginal] = useState(EXAMPLE_OLD);
  const [modified, setModified] = useState(EXAMPLE_NEW);
  const [mode, setMode] = useState<DiffMode>('line');
  const [ignoreCase, setIgnoreCase] = useState(false);
  const [trimWhitespace, setTrimWhitespace] = useState(false);
  const [copied, setCopied] = useState(false);
  const result = useMemo(() => compareText(original, modified, { ignoreCase, trimLineWhitespace: trimWhitespace }), [original, modified, ignoreCase, trimWhitespace]);

  const clear = () => { setOriginal(''); setModified(''); };
  const swap = () => { setOriginal(modified); setModified(original); };
  const copyDiff = async () => {
    const text = result.rows.map((row) => `${row.kind === 'removed' ? '-' : row.kind === 'added' ? '+' : row.kind === 'changed' ? '~' : ' '} ${row.oldLine ?? row.newLine ?? ''}`).join('\n');
    try { await navigator.clipboard.writeText(text); setCopied(true); window.setTimeout(() => setCopied(false), 1400); } catch { setCopied(false); }
  };

  return <main className="h-dvh overflow-y-auto bg-[#090b10] text-zinc-100" dir="rtl">
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <header className="mb-7 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link href="/" className="rounded-lg border border-white/10 p-2 text-zinc-400 transition hover:bg-white/5 hover:text-white" aria-label="العودة للمساحة"><ArrowLeftRight className="h-4 w-4" /></Link>
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-red-500/12 text-brand-silver-300"><FileDiff className="h-5 w-5" /></div>
          <div><p className="text-xs font-semibold uppercase tracking-[.16em] text-brand-silver-300">CELASAY · DEVELOPER TOOLS</p><h1 className="text-xl font-bold sm:text-2xl">أداة مقارنة الفروق</h1></div>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/5 px-3 py-1.5 text-xs text-emerald-300"><ShieldCheck className="h-4 w-4" /> المقارنة محليًا — لا يُرسل النص</div>
      </header>

      <section className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[.025] p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-black/30 p-1" role="group" aria-label="وضع المقارنة">
            {(['line', 'word'] as const).map((value) => <button key={value} onClick={() => setMode(value)} className={`rounded-lg px-3 py-2 text-sm transition ${mode === value ? 'bg-brand-red-500 text-white shadow' : 'text-zinc-400 hover:text-white'}`}>{value === 'line' ? 'سطر' : 'كلمة'}</button>)}
          </div>
          <label className="flex cursor-pointer items-center gap-2 px-2 text-sm text-zinc-300"><input type="checkbox" checked={ignoreCase} onChange={(event) => setIgnoreCase(event.target.checked)} className="accent-brand-red-500" />تجاهل حالة الأحرف</label>
          <label className="flex cursor-pointer items-center gap-2 px-2 text-sm text-zinc-300"><input type="checkbox" checked={trimWhitespace} onChange={(event) => setTrimWhitespace(event.target.checked)} className="accent-brand-red-500" />تقليم مسافات السطر</label>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={swap} className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-sm text-zinc-300 hover:bg-white/5"><ArrowLeftRight className="h-4 w-4" />تبديل الجانبين</button>
          <button onClick={clear} className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-sm text-zinc-300 hover:bg-white/5"><RotateCcw className="h-4 w-4" />مسح</button>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <label className="min-w-0"><span className="mb-2 flex items-center justify-between text-sm font-semibold text-zinc-200"><span>الأصلي</span><span className="text-xs font-normal text-zinc-500">{original.split('\n').length} سطر</span></span><textarea value={original} onChange={(event) => setOriginal(event.target.value)} spellCheck={false} dir="auto" aria-label="النص الأصلي" placeholder="ألصق النص الأصلي هنا…" className="h-56 w-full resize-y rounded-xl border border-white/10 bg-[#0d1119] p-4 font-mono text-sm leading-6 text-zinc-200 outline-none transition placeholder:text-zinc-600 focus:border-brand-red-500/60" /></label>
        <label className="min-w-0"><span className="mb-2 flex items-center justify-between text-sm font-semibold text-zinc-200"><span>المعدل</span><span className="text-xs font-normal text-zinc-500">{modified.split('\n').length} سطر</span></span><textarea value={modified} onChange={(event) => setModified(event.target.value)} spellCheck={false} dir="auto" aria-label="النص المعدل" placeholder="ألصق النص المعدل هنا…" className="h-56 w-full resize-y rounded-xl border border-white/10 bg-[#0d1119] p-4 font-mono text-sm leading-6 text-zinc-200 outline-none transition placeholder:text-zinc-600 focus:border-brand-red-500/60" /></label>
      </section>

      <section className="mt-7">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-lg font-bold">الفرق</h2><p className="mt-0.5 text-sm text-zinc-400"><span className="text-emerald-400">+{result.added}</span> <span className="text-brand-red-400">−{result.removed}</span> · {result.unchanged} دون تغيير{result.changed ? ` · ${result.changed} معدّلة` : ''}</p></div>
          <button onClick={copyDiff} className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-sm text-zinc-300 hover:bg-white/5"><Copy className="h-4 w-4" />{copied ? 'نُسخ الفرق' : 'نسخ الفرق'}</button>
        </div>
        {result.truncated && <p className="mb-2 rounded-lg bg-amber-500/10 p-3 text-sm text-amber-200">المدخل كبير؛ عُرضت أول 20,000 سطر فقط حفاظًا على أداء المتصفح.</p>}
        <div className="mb-2 grid grid-cols-2 gap-3 text-xs font-semibold text-zinc-400"><span>الأصلي</span><span>المعدل</span></div>
        <div className="grid grid-cols-2 gap-3"><DiffPane rows={result.rows} side="old" mode={mode} /><DiffPane rows={result.rows} side="new" mode={mode} /></div>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-zinc-400"><span><i className="ml-1 inline-block h-2.5 w-2.5 rounded-sm bg-brand-red-500" />محذوف</span><span><i className="ml-1 inline-block h-2.5 w-2.5 rounded-sm bg-emerald-400" />مضاف</span><span><i className="ml-1 inline-block h-2.5 w-2.5 rounded-sm bg-amber-300" />تغيير داخل السطر</span></div>
      </section>
      <footer className="mt-8 flex items-center justify-between border-t border-white/10 pt-4 text-xs text-zinc-500"><span className="flex items-center gap-1.5"><Code2 className="h-3.5 w-3.5" /> أداة تطوير ضمن Celasay</span><button onClick={clear} className="inline-flex items-center gap-1 hover:text-zinc-300"><X className="h-3.5 w-3.5" />مسح المحتوى</button></footer>
    </div>
  </main>;
}
