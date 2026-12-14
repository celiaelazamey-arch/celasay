'use client';

import React, { useCallback, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  Copy,
  CopyCheck,
  FileText,
  LayoutGrid,
  PanelsTopLeft,
  Maximize2,
  Quote,
  Search,
  Share2,
  Star,
  TriangleAlert,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import ZoneMap from '@/components/manus/ZoneMap';
import ComposerFigure from '@/components/manus/ComposerFigure';

/**
 * عنوان المستند يحمل حالة تفاعلية (تنزيل نسخة المراجعة) — يُحمَّل في حزمة
 * عميل صغيرة ومعزولة، فلا يجرّ صفحة ثابتة بكاملها إلى المتصفح.
 */
const PdfEmbed = dynamic(() => import('@/components/manus/PdfEmbed'), {
  loading: () => <div className="h-28 animate-pulse rounded-2xl border border-arena-border bg-arena-surface" />,
});
import {
  ARCHITECTURE,
  COMPONENT_ROWS,
  ENVIRONMENT_NOTES,
  GROUP_LABELS,
  LIVE_UPDATE_2026,
  LIVE_UPDATE_CAPTURED_AT,
  LIVE_UPDATE_EVIDENCE,
  LIVE_UPDATE_SCOPE,
  PAGE_KINDS,
  REPORT,
  SCOPE_LIMITS,
  SOURCE_PDF,
  TOOL_COMMAND,
  UNVERIFIED_ROWS,
  VERDICTS,
  VERIFIED_COUNT,
  buildExportDocument,
  pickDocumentPage,
  rowsByGroup,
  verifyTally,
} from '@/lib/manusDoc';
import { CHROME, HALLMARKS, PRINCIPLES } from '@/data/manusTourData';

type Tone = 'neutral' | 'verified' | 'open' | 'derived' | 'quoted' | 'nonvisual';

const TONE_CLASS: Record<Tone, string> = {
  neutral: 'border-arena-border bg-arena-elevated text-slate-300',
  verified: 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300',
  open: 'border-amber-700/60 bg-amber-950/30 text-amber-300',
  derived: 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300',
  quoted: 'border-sky-700/60 bg-sky-950/40 text-sky-300',
  nonvisual: 'border-brand-red-700/60 bg-brand-red-950/40 text-brand-red-300',
};

function Tag({ tone = 'neutral', children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${TONE_CLASS[tone]}`}
    >
      {children}
    </span>
  );
}

function SectionHead({
  index,
  kicker,
  title,
  intro,
}: {
  index: string;
  kicker: string;
  title: string;
  intro?: string;
}) {
  return (
    <header className="mb-6 border-b border-arena-border pb-4">
      <p className="font-mono text-xs tracking-wide text-arena-accent-hover">
        {index} · {kicker}
      </p>
      <h2 className="mt-1 text-2xl font-bold text-white sm:text-3xl">{title}</h2>
      {intro ? <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-400">{intro}</p> : null}
    </header>
  );
}

function InventoryExplorer() {
  const [group, setGroup] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [onlyUnverified, setOnlyUnverified] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim();
    return COMPONENT_ROWS.filter((row) => {
      if (group !== 'all' && row.group !== group) return false;
      if (onlyUnverified && row.verified) return false;
      if (q && !row.label.includes(q) && !row.id.includes(q)) return false;
      return true;
    });
  }, [group, query, onlyUnverified]);

  const shown = showAll ? filtered : filtered.slice(0, 12);
  const unverifiedCount = UNVERIFIED_ROWS.length;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,0.7fr)] lg:items-start">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-arena-border bg-arena-surface px-3 py-2 text-slate-300">
            <Search size={15} aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setShowAll(false);
              }}
              placeholder="ابحث عن مكوّن أو معرّف…"
              aria-label="بحث في الجرد"
              dir="rtl"
              className="w-44 bg-transparent text-sm text-white outline-none placeholder:text-slate-500"
            />
          </span>
          <button
            type="button"
            onClick={() => {
              setOnlyUnverified((value) => !value);
              setShowAll(false);
            }}
            aria-pressed={onlyUnverified}
            className={`rounded-lg border px-3 py-2 text-xs font-medium transition ${
              onlyUnverified ? 'border-amber-600 bg-amber-950/40 text-amber-300' : 'border-arena-border bg-arena-surface text-slate-300 hover:text-white'
            }`}
          >
            غير متحقَّق فقط ({unverifiedCount})
          </button>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {[{ group: 'all', label: 'الكل' }, ...rowsByGroup().map(({ group, label }) => ({ group, label }))].map(
            (item) => {
              const active = group === item.group;
              return (
                <button
                  key={item.group}
                  type="button"
                  onClick={() => {
                    setGroup(item.group);
                    setShowAll(false);
                  }}
                  aria-pressed={active}
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? 'border-arena-accent bg-arena-accent text-white'
                      : 'border-arena-border bg-arena-surface text-slate-300 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            }
          )}
        </div>

        <ul className="mt-4 divide-y divide-arena-border rounded-xl border border-arena-border bg-arena-surface">
          {shown.map((row) => (
            <li key={`${row.id}-${row.page}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate text-sm text-white">{row.label}</span>
                <span className="shrink-0 font-mono text-[10px] text-slate-500">{row.id}</span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="text-[11px] text-slate-500">{GROUP_LABELS[row.group] ?? row.group}</span>
                {row.verified ? (
                  <Tag tone="verified">
                    <CheckCircle2 size={11} aria-hidden /> ص {row.page}
                  </Tag>
                ) : (
                  <Tag tone="open">
                    <CircleHelp size={11} aria-hidden /> {CHROME.legend.unverified}
                  </Tag>
                )}
              </div>
            </li>
          ))}
          {shown.length === 0 ? (
            <li className="px-4 py-6 text-center text-sm text-slate-400">لا مكوّن يطابق هذا التصفية.</li>
          ) : null}
        </ul>
        {filtered.length > shown.length ? (
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="mt-3 text-sm text-arena-accent-hover hover:text-white"
          >
            عرض بقية المكوّنات ({filtered.length - shown.length}) ←
          </button>
        ) : null}
      </div>

      <aside className="rounded-2xl border border-arena-border bg-arena-surface p-5">
        <p className="text-xs uppercase tracking-wide text-slate-500">قراءة الجرد</p>
        <p className="mt-2 text-3xl font-bold text-white">
          {VERIFIED_COUNT}
          <span className="text-lg font-normal text-slate-500"> / {COMPONENT_ROWS.length}</span>
        </p>
        <p className="mt-1 text-sm text-slate-300">{CHROME.legend.verified}</p>
        <p className="mt-3 border-t border-arena-border pt-3 text-xs leading-relaxed text-slate-400">
          تسمية «غير متحقَّق» ليست اكتشاف خطأ في الواجهة، بل إعلان أن العمود لم يُقرأ نصياً
          في المستند المرفق. لا نملأ الفراغ بوصف يبدو مأخوذاً من اللقطة.
        </p>
        <dl className="mt-4 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500">صفحات المستند</dt>
            <dd className="font-mono text-slate-300">{REPORT.totals.pages}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500">محارف مستخرجة</dt>
            <dd className="font-mono text-slate-300">{REPORT.totals.chars}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500">صور مضمّنة</dt>
            <dd className="font-mono text-slate-300">{REPORT.totals.images}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500">حارس النقل</dt>
            <dd className="font-mono text-slate-300">{REPORT.scope_audit.verdict}</dd>
          </div>
        </dl>
      </aside>
    </div>
  );
}

/**
 * PageSpine — «عمود فقري» لصفحات المستند السبع: كل سطر يرسم نسبة المساحة
 * (محارف + 2×رسم) من بيانات التقرير، والغرض مستخرج من PAGE_KINDS. الشكل
 * جمالي، لكن الطول رقم حقيقي — لا زخرفة تدّعي قراءة.
 */
function PageSpine() {
  const max = Math.max(...REPORT.pages.map((page) => page.chars + 2 * page.draw_ops));
  return (
    <figure className="rounded-2xl border border-arena-border bg-arena-surface p-5">
      <figcaption className="mb-4 flex items-baseline justify-between gap-3">
        <span className="text-xs uppercase tracking-wide text-slate-500">عبء كل صفحة</span>
        <span className="font-mono text-[10px] text-slate-500">chars + 2×draw_ops</span>
      </figcaption>
      <ul className="space-y-2.5">
        {REPORT.pages.map((page) => {
          const score = page.chars + 2 * page.draw_ops;
          const width = Math.max(8, Math.round((score / max) * 100));
          const kind = PAGE_KINDS.find((row) => row.page === page.index)?.kind ?? page.kind;
          return (
            <li key={page.index} className="flex items-center gap-3">
              <span className="w-4 shrink-0 font-mono text-[10px] text-slate-500">{page.index}</span>
              <span className="w-24 shrink-0 truncate text-xs text-slate-300">{kind}</span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-arena-elevated">
                <span
                  className="block h-full rounded-full bg-gradient-to-l from-brand-red-500 to-brand-silver-400"
                  style={{ width: `${width}%` }}
                />
              </span>
              <span className="w-8 shrink-0 text-left font-mono text-[10px] text-slate-500">{score}</span>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 border-t border-arena-border pt-3 text-[11px] leading-relaxed text-slate-500">
        الصفحة الأثقل هنا هي «المستند كما هو»: ص {pickDocumentPage(REPORT.pages)} — نفس قاعدة
        الاختيار في الأداة والصفحة.
      </p>
    </figure>
  );
}

const DOC_HREF = '/docs/manus-interface-tour-2026-12-07.pdf';

export default function ManusTourPage() {
  const [downloadState, setDownloadState] = useState<'idle' | 'done'>('idle');
  const [downloadHref, setDownloadHref] = useState<string | null>(null);
  const downloadUrlRef = useRef<string | null>(null);
  const tally = verifyTally();

  const prepareDownload = useCallback(() => {
    if (downloadUrlRef.current) URL.revokeObjectURL(downloadUrlRef.current);
    // تحرير العنوان السابق يحدث عند توليد عنوان جديد؛ لا حاجة لأثر تنظيف
    // (الصفحة تعيش مع الجلسة، والعنوان الواحد لا يتجاوز حجم مستند المراجعة).
    const blob = new Blob([buildExportDocument()], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    downloadUrlRef.current = url;
    setDownloadHref(url);
    setDownloadState('done');
  }, []);

  const riskRows = REPORT.inventory.filter(
    (row) => row.id === 'computer-tab' || row.id === 'done' || row.id === 'lite-badge'
  );

  return (
    // القالب الجذري يقفل تمرير <body> لتطبيق المساحة؛ صفحة التوثيق الطويلة
    // تحتاج سطح تمرير خاصاً بها، وإلا قُصّ نصفها بلا شريط تمرير.
    <main
      dir="rtl"
      lang="ar"
      className="h-dvh overflow-y-auto overflow-x-hidden bg-arena-bg text-slate-200"
    >
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:py-14">
        <nav className="mb-8 flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm text-slate-400 transition hover:text-white"
          >
            <ArrowRight size={15} aria-hidden /> مساحة العمل
          </Link>
          <div className="flex items-center gap-2 font-mono text-[11px] text-slate-500">
            <span className="rounded-md border border-arena-border bg-arena-surface px-2 py-1">Manus</span>
            <span>/</span>
            <span>2026-12-07</span>
            <span>/</span>
            <span>{SOURCE_PDF.split('/').pop()}</span>
          </div>
        </nav>

        <section className="mb-14 grid gap-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-end">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-arena-accent-hover">
              manus / interface tour / 07
            </p>
            <h1 className="mt-3 max-w-3xl text-4xl font-bold leading-tight text-white sm:text-5xl">
              جولة في واجهة Manus — من الشريط الجانبي إلى لوحة الكمبيوتر
            </h1>
            <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-400">
              شاشة واحدة، سبع صفحات. نقرأها من تصغيرها إلى مناطق ومكوّنات وحدود وصف — بلا
              تصوير أوسع من اللقطة.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <a
                href="#inventory"
                className="inline-flex items-center gap-2 rounded-xl bg-arena-accent px-5 py-3 text-sm font-medium text-white transition hover:bg-arena-accent-hover"
              >
                <LayoutGrid size={16} aria-hidden />
                جرد المكوّنات
              </a>
              {downloadHref ? (
                <a
                  href={downloadHref}
                  download="manus-interface-tour.html"
                  className="inline-flex items-center gap-2 rounded-xl border border-arena-border bg-arena-surface px-5 py-3 text-sm font-medium text-slate-200 transition hover:border-arena-accent hover:text-white"
                >
                  <CopyCheck size={16} aria-hidden />{' '}
                  {downloadState === 'done' ? 'تم التوليد — التنزيل جاهز' : CHROME.download}
                </a>
              ) : (
                <button
                  type="button"
                  onClick={prepareDownload}
                  className="inline-flex items-center gap-2 rounded-xl border border-arena-border bg-arena-surface px-5 py-3 text-sm font-medium text-slate-200 transition hover:border-arena-accent hover:text-white"
                >
                  <Copy size={16} aria-hidden /> {CHROME.download}
                </button>
              )}
              <a
                href="#source"
                className="inline-flex items-center gap-2 rounded-xl border border-arena-border bg-arena-elevated px-5 py-3 text-sm font-medium text-slate-200 transition hover:border-arena-accent hover:text-white"
              >
                <FileText size={16} aria-hidden /> {CHROME.openDoc}
              </a>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Tag tone="verified">{tally.derived} بنية بحسب المستند</Tag>
              <Tag tone="quoted">{tally.quoted} اقتباس إحالة</Tag>
              <Tag tone="nonvisual">{tally.nonvisual} ادعاء غير بصري</Tag>
              <Tag tone={REPORT.scope_audit.verdict === 'allow' ? 'neutral' : 'nonvisual'}>
                حارس النقل: {REPORT.scope_audit.verdict}
              </Tag>
              <span className="text-[11px] text-slate-500">{SOURCE_PDF}</span>
            </div>
          </div>

          <PageSpine />
        </section>

        <section aria-labelledby="composition-title" className="mb-16" id="composition">
          <h2 id="composition-title" className="sr-only">
            البنية: ستة أجزاء
          </h2>
          <SectionHead
            index="01"
            kicker="من شاشة واحدة"
            title="البنية: ستة أجزاء لا لوحة واحدة"
            intro={ARCHITECTURE.map((item) => `${item.title}: ${item.body}`).join(' ')}
          />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {ARCHITECTURE.map((item) => (
              <article key={item.id} className="rounded-2xl border border-arena-border bg-arena-surface p-5">
                <span className="font-mono text-xs text-slate-500">ص {item.page}</span>
                <h3 className="mt-2 text-base font-semibold text-white">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">{item.body}</p>
              </article>
            ))}
            <article className="rounded-2xl border border-arena-border bg-arena-elevated p-5">
              <span className="font-mono text-xs text-slate-500">ص 1</span>
              <h3 className="mt-2 text-base font-semibold text-white">رأس الجولة</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                صفحة الغلاف تحمل عنوان المستند ومسار ملفه واسم من أعدّ الجولة.
              </p>
            </article>
            <article className="rounded-2xl border border-arena-border bg-arena-elevated p-5">
              <span className="font-mono text-xs text-slate-500">ص 7</span>
              <h3 className="mt-2 text-base font-semibold text-white">حدود الوصف</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                صفحة مستقلة تعلن أن الصورة لا تُثبت مكوّنات أخرى ولا سلوك أزرار.
              </p>
            </article>
            <article className="rounded-2xl border border-arena-border bg-arena-elevated p-5">
              <span className="font-mono text-xs text-slate-500">ص 2–6</span>
              <h3 className="mt-2 text-base font-semibold text-white">المناطق الثلاث</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                الشريط والمحادثة واللوحة: كل واحدة لها صفحة تفصيلية في المستند.
              </p>
            </article>
          </div>
        </section>

        <section aria-labelledby="zones-title" className="mb-16">
          <h2 id="zones-title" className="sr-only">
            الشاشة ثلاث مناطق واضحة
          </h2>
          <SectionHead
            index="02"
            kicker="من اليمين إلى اليسار"
            title="الشاشة ثلاث مناطق واضحة"
            intro="ترتيب البطاقات يتبع ترتيب القراءة العربية، لا موضعها في النسخة الإنجليزية. المخطط مرسوم من صياغتنا لأغراض الوصف."
          />
          <ZoneMap />
        </section>

        <section aria-labelledby="inventory-title" id="inventory" className="mb-16">
          <h2 id="inventory-title" className="sr-only">
            جرد المكوّنات
          </h2>
          <SectionHead
            index="03"
            kicker="كل صف بدليله"
            title="جرد المكوّنات — والفراغ يبقى فراغاً"
            intro={`${COMPONENT_ROWS.length} تسمية في الوصف مقابل ${VERIFIED_COUNT} لها دليل نصي في المستند. بريد الصفحة ليس إحصاءً للواجهة، بل لحدّ الصورة.`}
          />
          <div className="mb-4 flex flex-wrap gap-2">
            {PAGE_KINDS.map((page) => (
              <a
                key={page.page}
                href="#pages"
                className="rounded-full border border-arena-border px-2.5 py-0.5 font-mono text-[10px] text-slate-400 transition hover:text-white"
              >
                {page.page} · {page.kind}
              </a>
            ))}
          </div>
          <InventoryExplorer />
        </section>

        <section aria-labelledby="pages-title" id="pages" className="mb-16">
          <h2 id="pages-title" className="sr-only">
            فهرس الصفحات
          </h2>
          <SectionHead
            index="04"
            kicker="سبع صفحات"
            title="فهرس الصفحات: المقروء يثبت ما فيه"
            intro="ما استخرجته الأداة من كل صفحة: عنوانها كما ورد (قد تبدو فيه آثار تقسيم خطي)، وكم من المحارف والرسم يحتوي."
          />
          <div className="overflow-x-auto rounded-2xl border border-arena-border">
            <table className="min-w-full border-collapse text-sm">
              <thead className="bg-arena-surface text-right text-xs text-slate-400">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">#</th>
                  <th scope="col" className="px-4 py-3 font-medium">الغرض</th>
                  <th scope="col" className="px-4 py-3 font-medium">العنوان المستخرج</th>
                  <th scope="col" className="px-4 py-3 font-medium">محارف</th>
                  <th scope="col" className="px-4 py-3 font-medium">رسم</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-arena-border bg-arena-bg">
                {REPORT.pages.map((page) => (
                  <tr key={page.index} className="align-top">
                    <td className="px-4 py-3 font-mono text-xs text-slate-500">{page.index}</td>
                    <td className="px-4 py-3 text-slate-300">
                      {PAGE_KINDS.find((row) => row.page === page.index)?.kind ?? page.kind}
                    </td>
                    <td className="px-4 py-3 text-white">«{page.heading}»</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-400">{page.chars}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-400">{page.draw_ops}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-500">
            الأرقام تُقرأ من التقرير المولّد لا من كتابة يدوية، فلا تتقادم مع أي تعديل لاحق.
            العنوان الذي يبدو مقصوصاً هو أثر تقسيم السطر في ملف التصميم؛ نعرضه كما هو بدلاً من
            «تنعيمه» بوصفه نقلاً.
          </p>
        </section>

        <section aria-labelledby="hallmarks-title" className="mb-16">
          <h2 id="hallmarks-title" className="sr-only">
            خمس علامات في هذه اللقطة
          </h2>
          <SectionHead
            index="05"
            kicker="قراءة تصميمية"
            title="خمس علامات في هذه اللقطة"
            intro="ما يجعله منتَجاً لا واضعاً للمكوّنات في شبكة: كل قرار بنيوي مربوط بصفحة المستند."
          />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {HALLMARKS.map((mark) => (
              <article key={mark.id} className="rounded-2xl border border-arena-border bg-arena-surface p-5">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-base font-semibold text-white">{mark.title}</h3>
                  <span className="rounded-md border border-arena-border px-2 py-0.5 font-mono text-[10px] text-slate-400">
                    ص {mark.page}
                  </span>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">{mark.body}</p>
              </article>
            ))}
            <article className="rounded-2xl border border-arena-border bg-arena-elevated p-5">
              <h3 className="text-base font-semibold text-white">ابدأ من المستند</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                الملف المرقّم محفوظ كما هو؛ الأدوات تُعيد بناء الفهرس منه، لا من ذاكرة المحرّر.
              </p>
              <a
                href="#source"
                className="mt-3 inline-flex items-center gap-1.5 text-xs text-arena-accent-hover hover:text-white"
              >
                فتح المستند <ArrowLeft size={13} aria-hidden />
              </a>
            </article>
          </div>
        </section>

        <section aria-labelledby="composer-title" className="mb-16">
          <h2 id="composer-title" className="sr-only">
            حقل الرسالة
          </h2>
          <SectionHead
            index="06"
            kicker="من الكتابة إلى الإرسال"
            title="حقل رسالة يُقرأ من تغييره"
            intro="خمس خطوات كما يصفها المستند، مع مخطط تخطيطي بديل عن الصورة، وتحته التنبيه — جزء من الواجهة لا تعليق."
          />
          <ComposerFigure />
        </section>

        <section aria-labelledby="limits-title" className="mb-16">
          <h2 id="limits-title" className="sr-only">
            ما يثبته هذا الجرد وما لا يثبته
          </h2>
          <SectionHead
            index="07"
            kicker="حدود الصورة"
            title="ما يثبته هذا الجرد — وما لا يثبته"
          />
          <div className="overflow-x-auto rounded-2xl border border-arena-border">
            <table className="min-w-full border-collapse text-sm">
              <thead className="bg-arena-surface text-right text-xs text-slate-400">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">الادعاء</th>
                  <th scope="col" className="px-4 py-3 font-medium">نوعه</th>
                  <th scope="col" className="px-4 py-3 font-medium">دليله</th>
                  <th scope="col" className="px-4 py-3 font-medium">حدوده</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-arena-border bg-arena-bg">
                {VERDICTS.map((verdict) => (
                  <tr key={verdict.id} className="align-top">
                    <td className="px-4 py-3 text-white">{verdict.claim}</td>
                    <td className="px-4 py-3">
                      <Tag tone={verdict.verdict}>
                        {verdict.verdict === 'derived'
                          ? 'مستخلص'
                          : verdict.verdict === 'quoted'
                            ? 'إحالة'
                            : 'غير بصري'}
                      </Tag>
                    </td>
                    <td className="px-4 py-3 text-slate-300">{verdict.proof}</td>
                    <td className="px-4 py-3 text-slate-400">{verdict.limits}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {SCOPE_LIMITS.map((line) => (
              <li key={line} className="flex items-start gap-2 text-xs leading-relaxed text-slate-400">
                <ChevronDown size={13} className="mt-0.5 shrink-0 text-slate-600" aria-hidden />
                {line}
              </li>
            ))}
          </ul>
          <div className="mt-6 rounded-2xl border border-arena-border bg-arena-surface p-5">
            <h3 className="text-sm font-semibold text-white">ما يظهر خارج المنتج — إحالة فقط</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {ENVIRONMENT_NOTES.map((note) => (
                <div key={note.title} className="rounded-xl border border-arena-border bg-arena-bg p-4">
                  <p className="text-sm font-medium text-slate-200">{note.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">{note.body}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-slate-500">
              شريط المتصفح وشريط النظام ليسا من مكوّنات المنتج: نخفي تفاصيلهما البصرية ولا نكتب
              تسمياتهما الحرفية. ما في هذه الصفحة محتوى أصلي، والمصدر بالمرجع لا بالصور.
            </p>
          </div>
        </section>

        <section aria-labelledby="design-title" className="mb-16">
          <h2 id="design-title" className="sr-only">
            ثلاثة قرارات قابلة للنقل
          </h2>
          <SectionHead
            index="08"
            kicker="الدرس"
            title="ثلاثة قرارات قابلة للنقل"
            intro="لا ننسخ الواجهة؛ نأخذ ما يمكن التحقق منه ونتجاهل ما لا يثبت."
          />
          <div className="grid gap-4 sm:grid-cols-3">
            {PRINCIPLES.map((principle) => (
              <article key={principle.id} className="rounded-2xl border border-arena-border bg-arena-surface p-5">
                <PanelsTopLeft size={18} className="text-arena-accent-hover" aria-hidden />
                <h3 className="mt-3 text-base font-semibold text-white">{principle.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">{principle.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="source-title" id="source" className="mb-16">
          <h2 id="source-title" className="sr-only">
            من أين جاءت الأرقام
          </h2>
          <SectionHead
            index="09"
            kicker="الحزمة والمصدر"
            title="من أين جاءت الأرقام"
            intro="المستند محفوظ في الحزمة كما هو، والأداة تعيد إنتاج التقارير منه. أي تعديل لاحق يبدأ من نفس الأمر."
          />
          <PdfEmbed docHref={DOC_HREF} />
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-arena-border bg-arena-surface p-4">
              <p className="text-xs text-slate-500">إعادة توليد التقرير</p>
              <code className="mt-2 block break-all font-mono text-[11px] leading-relaxed text-slate-300">
                {TOOL_COMMAND}
              </code>
            </div>
            <div className="rounded-xl border border-arena-border bg-arena-surface p-4">
              <p className="text-xs text-slate-500">ما تحمله حزمة أدلة المستودع</p>
              <ul className="mt-2 space-y-1 font-mono text-[11px] text-slate-300">
                <li>docs/evidence/{RISK_PAGE_NAME}</li>
                <li>src/data/manusPdfReport.json</li>
                <li>tools/manus_pdf_inventory.py</li>
                <li>tests/test_manus_pdf_inventory.py</li>
              </ul>
            </div>
          </div>
          <div className="mt-4 rounded-xl border border-amber-800/50 bg-amber-950/20 p-4">
            <p className="flex items-center gap-2 text-xs font-medium text-amber-300">
              <TriangleAlert size={14} aria-hidden /> حقوق الواجهة المصوّرة
            </p>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              واجهة Manus وشعاراتها وأسماءها ملك أصحابها. هذه الصفحة لا تحمل صورها ولا تتضمن نص
              لقطة الشاشة؛ اقتباسات الإحالة أقل من سطر ومرجعها مذكور (المستند). نتائج حارس النقل في
              التقرير المولّد، محدَّدة النطاق: أنها تثبت أن هذا المستند لا يُعيد إنتاج عناصره محل
              الحماية، لا أن المنصّة نفسها حرة الاستخدام.
            </p>
          </div>
        </section>

        <section aria-labelledby="live-title" id="live-update" className="mb-16">
          <h2 id="live-title" className="sr-only">
            تحديث حي — مانوس 2.0 من صفحاته الرسمية
          </h2>
          <SectionHead
            index="10"
            kicker="مصدر حي ثانٍ"
            title="تحديث حي — مانوس 2.0 من صفحاته الرسمية"
            intro="طبقة ثانية مؤرخة من صفحتين رسميتين حيّتين (إعلان 2.0 وصفحة الأسعار)، فوق جولة المستند التي لم تُلمَس وحارسها قائم. كل صف يذكر مصدره بنفسه؛ والحدود معلنة أسفل القسم."
          />
          <ul className="space-y-2">
            {LIVE_UPDATE_2026.map((row) => (
              <li
                key={row.id}
                className="rounded-xl border border-arena-border bg-arena-surface px-4 py-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-white">{row.areaAr}</span>
                  <Tag tone="derived">مشتق — صفحة رسمية</Tag>
                </div>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-300">{row.claimAr}</p>
                <p className="mt-1.5 font-mono text-[11px] text-slate-500" dir="ltr">
                  <a
                    href={row.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="underline decoration-dotted hover:text-slate-300"
                  >
                    {row.sourceUrl}
                  </a>
                </p>
              </li>
            ))}
          </ul>
          <div className="mt-4 rounded-xl border border-amber-800/50 bg-amber-950/20 p-4">
            <p className="flex items-center gap-2 text-xs font-medium text-amber-300">
              <TriangleAlert size={14} aria-hidden /> حدود طبقة التحديث الحي
            </p>
            <ul className="mt-2 space-y-1">
              {LIVE_UPDATE_SCOPE.map((note) => (
                <li key={note} className="text-xs leading-relaxed text-slate-400">
                  · {note}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-slate-500">
              وثيقة اللقطة:{' '}
              <code className="font-mono text-[11px]">{LIVE_UPDATE_EVIDENCE}</code> (جُلبت{' '}
              {LIVE_UPDATE_CAPTURED_AT})
            </p>
          </div>
        </section>

        <section aria-labelledby="tools-title" className="mb-10">
          <h2 id="tools-title" className="sr-only">
            اقتباس، نسخ، وإعادة محاولة
          </h2>
          <SectionHead index="11" kicker="الخلاف في السياق" title="اقتباس، نسخ، وإعادة محاولة" />
          <ul className="space-y-2">
            {riskRows.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-arena-border bg-arena-surface px-4 py-2.5 text-sm">
                <Quote size={14} className="text-arena-accent-hover" aria-hidden />
                <span className="text-white">{row.label}</span>
                <Tag tone={row.status === 'described' ? 'verified' : 'open'}>
                  {row.status === 'described' ? `ص ${row.found_page}` : 'غير متحقَّق'}
                </Tag>
                <span className="ms-auto inline-flex items-center gap-2 text-slate-400">
                  <Copy size={13} aria-hidden />
                  <Share2 size={13} aria-hidden />
                  <Star size={13} aria-hidden />
                  <Maximize2 size={13} aria-hidden />
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 flex items-center gap-2 text-xs text-slate-500">
            <CircleHelp size={13} aria-hidden /> الصفوف هنا مكوّنات الجولة نفسها (زر تقييم، نسخ، مشاركة)،
            وتُعرض مرة واحدة في مكانها الأصلي داخل الصفحة لا في تذييل جامع.
          </p>
        </section>

        <footer className="border-t border-arena-border pt-6 text-xs leading-relaxed text-slate-500">
          <p>
            صفحة توثيق أصلية أُعدّت من مستند وصفي مرفق (7 صفحات، {REPORT.totals.chars} محرفاً
            مستخرجاً، 0 صور). التسميات الوظيفية والرسوم صياغتنا؛ الاقتباسات القصيرة للإحالة مع
            ذكر المصدر. الأرقام تُولَّد آلياً عبر{' '}
            <span className="font-mono text-slate-400">tools/manus_pdf_inventory.py</span>.
          </p>
        </footer>
      </div>
    </main>
  );
}

const RISK_PAGE_NAME = 'manus-interface-tour-2026-12-07.pdf';
