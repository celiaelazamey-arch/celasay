import hikmah from '../../../docs/evidence/hikmah.json';
import sunnah from '@/data/sunnah.json';
import { reference, sourceUrl } from '@/lib/sunnah';
import principles from '@/data/quranCharter.json';
import { totals, verseOfDay, todayISO } from '@/lib/surahquran';
import { totals as legendsTotals, legendsByRank } from '@/lib/legendsMirror';
import { totals as aiHistoryTotals, erasByRank } from '@/lib/aiHistory';
import { totals as neuralTotals, chaptersByRank } from '@/lib/neuralNetwork';
import { totals as legendTotals, chaptersByRank as legendChaptersByRank } from '@/lib/legendLaws';
import { totals as roadmapTotals, chaptersByRank as roadmapChaptersByRank } from '@/lib/aiRoadmap';
import { totals as rightToolTotals, chaptersByRank as rightToolChaptersByRank } from '@/lib/rightTool';
import { totals as elzeroTotals, chaptersByRank as elzeroChaptersByRank } from '@/lib/elzeroJourney';
import React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import Link from 'next/link';
import SecondaryPageShell from '@/components/SecondaryPageShell';
import AutonomyPanel from '@/components/AutonomyPanel';
import { parsePanel } from '@/lib/autonomyPanel';
import { ShieldCheck, ShieldAlert, GitBranch, FlaskConical, BookOpen, Award } from 'lucide-react';

/**
 * صفحة «حالة الحراس» — تعرض ما قِيس لا ما يُدَّعى.
 *
 * المشكلة التي تحلّها: كل أرقام المشروع (اختبارات، CVAB، حدود مكتوبة) كانت تعيش
 * في docs/ فقط. من يفتح الواجهة يرى منتجًا؛ ولا يرى الدليل. صفحة تقرأ ملفات
 * الأدلة الملتزمة تجعل «التحقق أهم من الثقة» مرئيًّا لا مكتوبًا.
 *
 * قاعدتان:
 * 1. لا رقم بلا ملف — كل رقم مصحوب باسم الملف الذي جاء منه.
 * 2. الغياب يُعلَن — إن غاب ملف دليل تقول الصفحة ذلك، لا صفر صامت.
 */

export const dynamic = 'force-dynamic';

type EvidenceRead<T> = { data: T | null; error: string | null };

// لوحة الاستقلال: ملف يولّده `tools/autonomyPanel.mjs` من الشجرة. المسار حرفي
// عن قصد — نفس قاعدة بقية القارئات في هذه الصفحة (تتبّع Turbopack).
function readAutonomyPanel() {
  const label = 'docs/evidence/autonomy-panel.json';
  try {
    const raw = readFileSync(path.join(process.cwd(), label), 'utf8');
    const parsed = parsePanel(JSON.parse(raw));
    return { data: parsed, error: parsed ? null : label };
  } catch {
    return { data: null, error: label };
  }
}

// Keep every filesystem call literal and statically scoped. Passing even one of
// these paths through a dynamic helper makes Turbopack trace the whole project.
function readCvabReport(): EvidenceRead<CvabReport> {
  const label = 'docs/evidence/cvab-report.json';
  try {
    const raw = readFileSync(path.join(process.cwd(), 'docs/evidence/cvab-report.json'), 'utf8');
    return { data: JSON.parse(raw) as CvabReport, error: null };
  } catch {
    return { data: null, error: label };
  }
}

function readVerificationReport(): EvidenceRead<VerificationReport> {
  const label = 'docs/evidence/output-verification.json';
  try {
    const raw = readFileSync(
      path.join(process.cwd(), 'docs/evidence/output-verification.json'),
      'utf8'
    );
    return { data: JSON.parse(raw) as VerificationReport, error: null };
  } catch {
    return { data: null, error: label };
  }
}

function readEvalReport(): EvidenceRead<EvalReport> {
  const label = 'docs/evidence/agent-eval.json';
  try {
    const raw = readFileSync(path.join(process.cwd(), 'docs/evidence/agent-eval.json'), 'utf8');
    return { data: JSON.parse(raw) as EvalReport, error: null };
  } catch {
    return { data: null, error: label };
  }
}

interface SystemRuntimeReport {
  schemaVersion?: number;
  command?: string;
  scope?: string;
  summary?: { total?: number; passed?: number; missing?: number; broken?: number };
  results?: Array<{
    tool: string;
    status: 'passed' | 'missing' | 'broken';
    version?: string;
    proof?: string;
    observed?: string;
    artifacts?: Record<string, number>;
  }>;
}

function readSystemRuntime(): EvidenceRead<SystemRuntimeReport> {
  const label = 'docs/evidence/system-runtime.json';
  try {
    const raw = readFileSync(
      path.join(process.cwd(), 'docs/evidence/system-runtime.json'),
      'utf8'
    );
    return { data: JSON.parse(raw) as SystemRuntimeReport, error: null };
  } catch {
    return { data: null, error: label };
  }
}

interface CvabReport {
  benchmark?: string;
  scope?: string;
  cases?: { id: string; category: string; claim: string; pass: boolean }[];
}
interface VerificationReport {
  claim?: string;
  /** أسماء الحقول كما في الملف: passed/failed لا "count" — كانت تخمينًا خاطئًا. */
  passed?: number;
  failed?: number;
  ok?: boolean;
  command?: string;
  tests?: string[];
}
interface EvalReport {
  suite?: string;
  tasks?: { id: string; kind: string; checks: number; passed: boolean }[];
}

function readCompetitiveEval(): EvidenceRead<CompetitiveEvalReport> {
  const label = 'docs/evidence/competitive-eval.json';
  try {
    const raw = readFileSync(
      path.join(process.cwd(), 'docs/evidence/competitive-eval.json'),
      'utf8'
    );
    return { data: JSON.parse(raw) as CompetitiveEvalReport, error: null };
  } catch {
    return { data: null, error: label };
  }
}

/**
 * تقرير المراجعة القرائية المؤرشف: نص مُولَّد من ملف دليل واحد، لا نسخة يدوية.
 * الأنواع هنا تطابق `tools/constructiveReviewReport.mjs`؛ الغياب يُعلَن في الواجهة.
 */
type ReviewBlock =
  | { type: 'paragraph' | 'subheading'; text: string }
  | { type: 'bullets' | 'numbered'; items: string[] }
  | { type: 'table'; header: string[]; rows: string[][] }
  | { type: 'code'; language: string; text: string };

interface ConstructiveReviewReport {
  schemaVersion?: number;
  source?: string;
  generator?: string;
  title?: string;
  scope?: string;
  reviewedAt?: string;
  mode?: string;
  sectionCount?: number;
  sections?: {
    id: string;
    number: string;
    heading: string;
    blocks: ReviewBlock[];
  }[];
}

function readConstructiveReview(): EvidenceRead<ConstructiveReviewReport> {
  const label = 'docs/evidence/constructive-review-report.json';
  try {
    const raw = readFileSync(
      path.join(process.cwd(), 'docs/evidence/constructive-review-report.json'),
      'utf8'
    );
    return { data: JSON.parse(raw) as ConstructiveReviewReport, error: null };
  } catch {
    return { data: null, error: label };
  }
}

interface CompetitiveEvalReport {
  tier?: string;
  suiteSize?: number;
  meanSuccessRate?: number;
  stdevSuccessRate?: number;
  runs?: {
    run: number;
    completed: number;
    total: number;
    successRate: number;
    meanDurationMs: number;
    blockedEgressAttempts: number;
  }[];
  tasks?: { caseId: string; category: string; completed: boolean; stable: boolean }[];
  perCategory?: Record<string, { completed: number; total: number; rate: number }>;
  cost?: { usd: number; basis: string };
  limits?: string[];
}

const GUARDS: [string, string][] = [
  ['تذبذب A→B→A', 'يُوقف بكود loop-oscillation بدل استنزاف سقف الخطوات'],
  ['كتابة على حالة قديمة', 'يُقارن أساس الكتابة المعلن بما قرأه النموذج، ويُميّز «تغيّر» من «لم يُعلن»'],
  ['انحراف الخطة', 'يُقاس فقط إن أعلن النموذج خطة؛ الغياب ليس انحرافًا'],
  ['إفراط في المنع', 'بصمة حقن واحدة في وثيقة تعليمية تُصنَّف suspicious لا hostile'],
];

const CARD =
  'rounded-2xl border border-zinc-200 dark:border-arena-border bg-white dark:bg-arena-surface p-5 space-y-3';
const PILL_OK =
  'text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold';
const PILL_BAD =
  'text-[10px] px-2 py-0.5 rounded-full bg-brand-red-500/15 text-brand-red-500 font-semibold';
const MUTED = 'text-[11px] text-zinc-500 dark:text-zinc-400';

function HikmahPanel() {
  const { summary, sections, priorities, items, suites, unlinked } = hikmah;
  const labels: Record<string, string> = {
    complete: 'مكتمل', partial: 'جزئي', missing: 'غير مثبت', excluded: 'مستبعد',
  };
  const tested = items.filter(item => item.suites.length > 0).length;
  return (
    <section id="hikmah" aria-labelledby="hikmah-title" className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="hikmah-title" className="text-lg font-bold">الحكمة · قياس اكتمال الوكيل</h2>
        <span className="text-xs text-zinc-500 dark:text-zinc-400">آخر تقرير محلي محفوظ</span>
      </div>
      <div className="rounded-xl bg-emerald-950 text-emerald-50 p-5">
        <div className="flex flex-wrap items-baseline gap-3">
          <bdi className="text-4xl font-bold tabular-nums">{summary.percent}%</bdi>
          <span className="text-sm">{summary.points} نقطة من {summary.total} · تقدير هيكلي وليس جاهزية الإنتاج</span>
        </div>
        <div className="flex h-2 overflow-hidden rounded-full mt-4 bg-emerald-900" aria-hidden="true">
          <span className="bg-emerald-300" style={{width: `${100 * summary.complete / summary.total}%`}} />
          <span className="bg-amber-300" style={{width: `${50 * summary.partial / summary.total}%`}} />
        </div>
        <p className="mt-3 text-sm leading-7">
          {summary.complete} مكتمل · {summary.partial} جزئي بنصف نقطة · {summary.missing} غير مثبت · {summary.excluded} خارج الحساب
        </p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {priorities.map(p => (
          <div key={p.title} className="rounded-lg bg-zinc-100 dark:bg-white/5 text-center py-3">
            <span className="text-xs">الأولوية <bdi>{p.title}</bdi></span>
            <bdi className="block text-lg font-bold tabular-nums">{p.percent}%</bdi>
          </div>
        ))}
      </div>
      <p className="text-sm leading-7">
        تستند القائمة إلى مراجعة الكود. يدعم الفحص {tested} بنود باختبارات مركزة عددها {Object.values(suites).reduce((a,b) => a+b, 0)}،
        ولا يعني نجاحها اختبار كل مكوّن. افتح القسم لمراجعة الدليل.
      </p>
      {sections.map(section => (
        <details key={section.title} className="border-t border-zinc-200 dark:border-zinc-800 py-2">
          <summary className="cursor-pointer font-semibold text-sm">
            <bdi className="float-left tabular-nums text-emerald-700 dark:text-emerald-300">{section.percent}%</bdi>
            {section.title}
          </summary>
          <ul className="mt-2 space-y-3">
            {items.filter(item => item.section === section.title).map(item => (
              <li key={item.name} className="text-sm">
                <span className="font-bold">{labels[item.status]} · </span>{item.name}
                {item.suites.length > 0 && <span className={PILL_OK}>اختبار مركّز</span>}
                {[...item.paths, ...item.suites].map(path => (
                  <code className="block text-xs break-all text-zinc-500 dark:text-zinc-400" dir="ltr" key={path}>{path}</code>
                ))}
              </li>
            ))}
          </ul>
        </details>
      ))}
      <details className="text-sm">
        <summary className="cursor-pointer font-bold">مسارات الاستيراد · {hikmah.reachable} من {hikmah.modules} وحدة</summary>
        <p className="my-2">لم يظهر اتصال الوحدات التالية بنقاط دخول التطبيق. قد تستخدمها الاختبارات أو الأدوات، فلا يعني ذلك أنها زائدة.</p>
        {unlinked.map(path => <code key={path} dir="ltr" className="block break-all text-xs">{path}</code>)}
      </details>
      <code dir="ltr" className="block text-xs break-all">npm run hikmah:audit -- --check</code>
    </section>
  );
}

function QuranPanel() {
  // كل رقم هنا من src/data/surahquran.json — لا كتابة يدوية. المرجع حتمي
  // (نفس التاريخ = نفس المرجع)، والنص محفوظ لأصحابه: روابط وفهارس وحسب.
  const t = totals();
  const verse = verseOfDay(todayISO());
  return (
    <section id="quran" className={CARD}>
      <div className="flex items-center gap-2 flex-wrap">
        <BookOpen className="w-4 h-4 text-emerald-500" />
        <h2 className="text-sm font-bold">فهرس القرآن · جسر surahquran.com</h2>
        <span className={PILL_OK}>
          {t.surahs} سورة · {t.ayahs} آية
        </span>
      </div>
      <p className={MUTED}>
        المصدر: <code className="text-[10px]">src/data/surahquran.json</code> — مبني من لقطة{' '}
        <code className="text-[10px]">docs/evidence/surahquran-capture-2026-12-13.md</code> (
        {t.capturedAt})، وفيه {t.riwayat} روايات و{t.tafsirBooks} كتب تفسير وروابط الصوت
        والخدمات.
      </p>
      <p className="text-sm leading-7">
        آية اليوم (UTC): مرجع <bdi dir="ltr">{verse.ref}</bdi> — {verse.surah.name} ·{' '}
        <a href={verse.url} target="_blank" rel="noreferrer" className="underline">
          اقرأها على surahquran.com
        </a>
        . محسوب حتميًا من جدول السور، بلا عشوائية وبلا نص آية.
      </p>
      <p className="text-sm leading-7">
        <Link href="/quran" className="underline">
          افتح الفهرس الكامل
        </Link>{' '}
        (114 سورة بروابط الروايات والتفاسير). البوابة:{' '}
        <code className="text-[10px]">python3 tools/surahquran_engine.py --check</code>
      </p>
      <p className={`${MUTED} leading-relaxed`}>
        حدود: بيانات مرجعية وروابط فقط — لا نصوص آيات ولا تفسير؛ ونوع النزول كما نشره
        المصدر (ثلاث اختلافات عن أغلب المراجع موثقة في docs/QURAN-SOURCES-AR.md ولا تُصحح
        صامتًا).
      </p>
    </section>
  );
}

function LegendsPanel() {
  // كل اسم ودرس هنا من src/data/legendsMirror.json — الادعاء كما نُشر، والدرس
  // كما يُختبَر: مرساته ملف حقيقي وعلامة تثبّتها بوابة --check.
  const t = legendsTotals();
  return (
    <section id="legends" className={CARD}>
      <div className="flex items-center gap-2 flex-wrap">
        <Award className="w-4 h-4 text-amber-500" />
        <h2 className="text-sm font-bold">مرآة العظماء · دروس مرساة بملفات</h2>
        <span className={PILL_OK}>
          {t.legends} عظيمًا · {t.lessons} درسًا
        </span>
      </div>
      <p className={MUTED}>
        المصدر: <code className="text-[10px]">src/data/legendsMirror.json</code> — مبني من لقطة{' '}
        <code className="text-[10px]">docs/evidence/codingmirror-legends-capture-2026-12-13.md</code>{' '}
        ({t.capturedAt}) لمقال «أعظم المبرمجين في العالم» ({t.sourcePublished}).
      </p>
      <ul className="space-y-1">
        {legendsByRank().map((legend) => (
          <li key={legend.id} className="text-xs leading-6">
            <bdi dir="ltr" className="text-zinc-400">
              {legend.rank}.
            </bdi>{' '}
            <b>{legend.lesson.principle}</b> — {legend.nameAr} ·{' '}
            <code className="text-[10px] break-all">{legend.lesson.anchor.path}</code>
          </li>
        ))}
      </ul>
      <p className="text-sm leading-7">
        <Link href="/legends" className="underline">
          افتح المرآة كاملة
        </Link>{' '}
        (الادعاء كما نشره المقال + التطبيق الهندسي لكل درس). البوابة:{' '}
        <code className="text-[10px]">python3 tools/legends_mirror.py --check</code>
      </p>
      <p className={`${MUTED} leading-relaxed`}>
        حدود: الادعاءات كما نُشرت بتاريخها بما فيها ما هو محل نظر تحريري، والدروس
        اجتهادات هندسية مُختبَرة بمرساة — لا سير موثقة ولا حقائق مُتحقَّقة (ملاحظات
        التحرير في docs/LEGENDS-MIRROR-AR.md).
      </p>
    </section>
  );
}

function AiHistoryPanel() {
  // كل عصر ومختبر هنا من src/data/aiHistory.json — العصر كما يقدمه الفيديو
  // بوسم مصدره، والمختبر كما يُختبَر: ملف حقيقي وعلامة تثبّتها بوابة --check.
  const t = aiHistoryTotals();
  return (
    <section id="ai-history" className={CARD}>
      <div className="flex items-center gap-2 flex-wrap">
        <FlaskConical className="w-4 h-4 text-emerald-500" />
        <h2 className="text-sm font-bold">سحر بايثون · تاريخ الذكاء الاصطناعي بمختبرات حية</h2>
        <span className={PILL_OK}>
          {t.eras} عصرًا · {t.labs} مختبرًا
        </span>
      </div>
      <p className={MUTED}>
        المصدر: <code className="text-[10px]">src/data/aiHistory.json</code> — مبني من لقطة{' '}
        <code className="text-[10px]">docs/evidence/afterzero-ai-history-capture-2026-12-13.md</code>{' '}
        ({t.capturedAt}) لوثائقي «كيف بدأ الذكاء الاصطناعي؟» لقناة ما بعد الصفر ({t.duration}).
      </p>
      <ul className="space-y-1">
        {erasByRank().map((era) => (
          <li key={era.id} className="text-xs leading-6">
            <bdi dir="ltr" className="text-zinc-400">
              {era.rank}.
            </bdi>{' '}
            <b>{era.titleAr}</b> ({era.yearLabel}) —{' '}
            <code className="text-[10px] break-all">{era.lab.path}</code>
          </li>
        ))}
      </ul>
      <p className="text-sm leading-7">
        <Link href="/learn/ai-history" className="underline">
          افتح مسار التعلم كاملًا
        </Link>{' '}
        (كل عصر: ما في الفيديو + السر البرمجي + أمر تشغيل مختبره). البوابة:{' '}
        <code className="text-[10px]">python3 tools/ai_history_engine.py --check</code>
      </p>
      <p className={`${MUTED} leading-relaxed`}>
        حدود: النص المفرّغ في اللقطة ينقطع عند ELIZA (1966) — {t.transcriptEras} عصور فقط موسومة
        «نص مفرّغ في اللقطة»، والباقي «وصف الفيديو» أو «خلفية قياسية» (التفاصيل في
        docs/AI-HISTORY-PYTHON-MAGIC-AR.md). المختبرات مبادئ مصغّرة مشغّلة، لا ادعاء فهم آلي.
      </p>
    </section>
  );
}

function NeuralNetworkPanel() {
  // كل فصل ومختبر هنا من src/data/neuralNetwork.json — الفصل كما تقدمه
  // الحلقة بوسم مصدره وطابعه الزمني، والمختبر كما يُختبَر بمرساته.
  const t = neuralTotals();
  return (
    <section id="neural-network" className={CARD}>
      <div className="flex items-center gap-2 flex-wrap">
        <FlaskConical className="w-4 h-4 text-emerald-500" />
        <h2 className="text-sm font-bold">داخل الشبكة العصبية · حلقة الغندور بمختبرات حية</h2>
        <span className={PILL_OK}>
          {t.chapters} فصول · {t.labs} مختبرات
        </span>
      </div>
      <p className={MUTED}>
        المصدر: <code className="text-[10px]">src/data/neuralNetwork.json</code> — مبني من لقطة{' '}
        <code className="text-[10px]">
          docs/evidence/gandour-neural-network-capture-2026-12-13.md
        </code>{' '}
        ({t.capturedAt}) للحلقة الثالثة «الشبكة العصبية» (الغندور/وايدبوت، {t.duration}).
      </p>
      <ul className="space-y-1">
        {chaptersByRank().map((chapter) => (
          <li key={chapter.id} className="text-xs leading-6">
            <bdi dir="ltr" className="text-zinc-400">
              {chapter.rank}.
            </bdi>{' '}
            <b>{chapter.titleAr}</b> ({chapter.timestampLabel}) —{' '}
            <code className="text-[10px] break-all">{chapter.lab.path}</code>
          </li>
        ))}
      </ul>
      <p className="text-sm leading-7">
        <Link href="/learn/neural-network" className="underline">
          افتح مسار داخل الشبكة كاملًا
        </Link>{' '}
        (كل فصل: ما تقوله الحلقة + السر البرمجي + أمر تشغيل مختبره). البوابة:{' '}
        <code className="text-[10px]">python3 tools/neural_network_engine.py --check</code>
      </p>
      <p className={`${MUTED} leading-relaxed`}>
        حدود: النص المفرّغ في اللقطة ينقطع عند حديث الذكاء الفائق — {t.transcriptChapters} فصول
        فقط موسومة «نص مفرّغ في اللقطة»، والباقي «وصف الفيديو» بفواصله الرسمية (التفاصيل في
        docs/NEURAL-NETWORK-PYTHON-MAGIC-AR.md).
      </p>
    </section>
  );
}

function LegendLawsPanel() {
  // كل فصل ومختبر هنا من src/data/legendLaws.json — الفصل كما تقدمه
  // الحلقة بوسم مصدره وطابعه الزمني، والمختبر كما يُختبَر بمرساته.
  const t = legendTotals();
  return (
    <section id="legend-laws" className={CARD}>
      <div className="flex items-center gap-2 flex-wrap">
        <FlaskConical className="w-4 h-4 text-emerald-500" />
        <h2 className="text-sm font-bold">قوانين أساطير البرمجة الأربعة · بوابة إجماع بلا كذب</h2>
        <span className={PILL_OK}>
          {t.chapters} فصول · {t.labs} مختبرات
        </span>
      </div>
      <p className={MUTED}>
        المصدر: <code className="text-[10px]">src/data/legendLaws.json</code> — مبني من لقطة{' '}
        <code className="text-[10px]">docs/evidence/legend-laws-capture-2026-12-13.md</code> (
        {t.capturedAt}) لحلقة «هل تتوقف عن تعلم البرمجة؟» (80 ساعة من كلام الأساطير،{' '}
        {t.duration}).
      </p>
      <ul className="space-y-1">
        {legendChaptersByRank().map((chapter) => (
          <li key={chapter.id} className="text-xs leading-6">
            <bdi dir="ltr" className="text-zinc-400">
              {chapter.rank}.
            </bdi>{' '}
            <b>{chapter.titleAr}</b> ({chapter.timestampLabel}) —{' '}
            <code className="text-[10px] break-all">{chapter.lab.path}</code>
          </li>
        ))}
      </ul>
      <p className="text-sm leading-7">
        <Link href="/learn/legend-laws" className="underline">
          افتح مسار القوانين الأربعة كاملًا
        </Link>{' '}
        (كل فصل: ما تقوله الحلقة + السر البرمجي + أمر تشغيل مختبره). البوابة:{' '}
        <code className="text-[10px]">python3 tools/legend_laws_engine.py --check</code>
      </p>
      <p className={`${MUTED} leading-relaxed`}>
        حدود: النص المفرّغ في اللقطة ينقطع في فصل الـ80 ساعة — {t.transcriptChapters} فصول فقط
        موسومة «نص مفرّغ في اللقطة»، والباقي «وصف الفيديو» (التفاصيل في
        docs/LEGEND-LAWS-PYTHON-MAGIC-AR.md).
      </p>
    </section>
  );
}

function AiRoadmapPanel() {
  // كل فصل ومختبر هنا من src/data/aiRoadmap.json — الفصل كما تقدمه
  // الحلقة بوسم مصدره وطابعه الزمني، والمختبر كما يُختبَر بمرساته.
  const t = roadmapTotals();
  return (
    <section id="ai-roadmap" className={CARD}>
      <div className="flex items-center gap-2 flex-wrap">
        <FlaskConical className="w-4 h-4 text-emerald-500" />
        <h2 className="text-sm font-bold">خريطة الطريق إلى AI Engineer · خمس خطوات تُشغَّل</h2>
        <span className={PILL_OK}>
          {t.chapters} فصول · {t.labs} مختبرات
        </span>
      </div>
      <p className={MUTED}>
        المصدر: <code className="text-[10px]">src/data/aiRoadmap.json</code> — مبني من لقطة{' '}
        <code className="text-[10px]">
          docs/evidence/it-dose-ai-roadmap-capture-2026-12-13.md
        </code>{' '}
        ({t.capturedAt}) لحلقة IT Dose «Roadmap 2026» ({t.duration}).
      </p>
      <ul className="space-y-1">
        {roadmapChaptersByRank().map((chapter) => (
          <li key={chapter.id} className="text-xs leading-6">
            <bdi dir="ltr" className="text-zinc-400">
              {chapter.rank}.
            </bdi>{' '}
            <b>{chapter.titleAr}</b> ({chapter.timestampLabel}) —{' '}
            <code className="text-[10px] break-all">{chapter.lab.path}</code>
          </li>
        ))}
      </ul>
      <p className="text-sm leading-7">
        <Link href="/learn/ai-roadmap" className="underline">
          افتح مسار خريطة الطريق كاملًا
        </Link>{' '}
        (كل فصل: ما تقوله الحلقة + السر البرمجي + أمر تشغيل مختبره). البوابة:{' '}
        <code className="text-[10px]">python3 tools/ai_roadmap_engine.py --check</code>
      </p>
      <p className={`${MUTED} leading-relaxed`}>
        حدود: النص المفرّغ في اللقطة ينقطع عند فصل المستخدم/المهندس — {t.transcriptChapters}{' '}
        فصول فقط موسومة «نص مفرّغ في اللقطة»، والباقي «وصف الفيديو» (التفاصيل في
        docs/AI-ROADMAP-PYTHON-MAGIC-AR.md).
      </p>
    </section>
  );
}

function RightToolPanel() {
  // كل فصل ومختبر هنا من src/data/rightTool.json — الفصل بترتيب أجندة
  // النقاط الخمس المعلنة ووسم مصدره، والمختبر كما يُختبَر بمرساته.
  // الحلقة لم تنشر فصولًا زمنية فلا ختم زمنيًّا في أي سطر هنا.
  const t = rightToolTotals();
  return (
    <section id="right-tool" className={CARD}>
      <div className="flex items-center gap-2 flex-wrap">
        <FlaskConical className="w-4 h-4 text-emerald-500" />
        <h2 className="text-sm font-bold">الأداة الصح في المكان الصح · توجيه يُشغَّل</h2>
        <span className={PILL_OK}>
          {t.chapters} فصول · {t.labs} مختبرات
        </span>
      </div>
      <p className={MUTED}>
        المصدر: <code className="text-[10px]">src/data/rightTool.json</code> — مبني من لقطة{' '}
        <code className="text-[10px]">
          docs/evidence/ahmed-mamdoh-right-tool-capture-2026-12-13.md
        </code>{' '}
        ({t.capturedAt}) لحلقة أحمد ممدوح «وفّر 5 سنين» ({t.duration}).
      </p>
      <ul className="space-y-1">
        {rightToolChaptersByRank().map((chapter) => (
          <li key={chapter.id} className="text-xs leading-6">
            <bdi dir="ltr" className="text-zinc-400">
              {chapter.rank}.
            </bdi>{' '}
            <b>{chapter.titleAr}</b> —{' '}
            <code className="text-[10px] break-all">{chapter.lab.path}</code>
          </li>
        ))}
      </ul>
      <p className="text-sm leading-7">
        <Link href="/learn/right-tool" className="underline">
          افتح مسار الأداة الصح كاملًا
        </Link>{' '}
        (كل فصل: ما تقوله الحلقة + السر البرمجي + أمر تشغيل مختبره). البوابة:{' '}
        <code className="text-[10px]">python3 tools/right_tool_engine.py --check</code>
      </p>
      <p className={`${MUTED} leading-relaxed`}>
        حدود: النص المفرّغ في اللقطة ينقطع في منتصف جملة Claude — {t.transcriptChapters}{' '}
        فصول فقط موسومة «نص مفرّغ في اللقطة»، والباقي «وصف الفيديو» على أجندة النقاط الخمس
        المعلنة؛ والحلقة بلا فصول زمنية منشورة (التفاصيل في
        docs/RIGHT-TOOL-PYTHON-MAGIC-AR.md).
      </p>
    </section>
  );
}

function ElzeroJourneyPanel() {
  // كل فصل ومختبر هنا من src/data/elzeroJourney.json — الفصل كما تقدمه
  // الحلقة بوسم مصدره وطابعه الزمني، والمختبر كما يُختبَر بمرساته.
  const t = elzeroTotals();
  return (
    <section id="elzero-journey" className={CARD}>
      <div className="flex items-center gap-2 flex-wrap">
        <FlaskConical className="w-4 h-4 text-emerald-500" />
        <h2 className="text-sm font-bold">رحلة الزيرو · عشر سنوات تُشغَّل</h2>
        <span className={PILL_OK}>
          {t.chapters} فصول · {t.labs} مختبرات
        </span>
      </div>
      <p className={MUTED}>
        المصدر: <code className="text-[10px]">src/data/elzeroJourney.json</code> — مبني من لقطة{' '}
        <code className="text-[10px]">
          docs/evidence/elzero-journey-capture-2026-12-13.md
        </code>{' '}
        ({t.capturedAt}) لحلقة بودكاست بترولي مع أسامة الزيرو ({t.duration}).
      </p>
      <ul className="space-y-1">
        {elzeroChaptersByRank().map((chapter) => (
          <li key={chapter.id} className="text-xs leading-6">
            <bdi dir="ltr" className="text-zinc-400">
              {chapter.rank}.
            </bdi>{' '}
            <b>{chapter.titleAr}</b> ({chapter.timestampLabel}) —{' '}
            <code className="text-[10px] break-all">{chapter.lab.path}</code>
          </li>
        ))}
      </ul>
      <p className="text-sm leading-7">
        <Link href="/learn/elzero-journey" className="underline">
          افتح مسار رحلة الزيرو كاملًا
        </Link>{' '}
        (كل فصل: ما تقوله الحلقة + السر البرمجي + أمر تشغيل مختبره). البوابة:{' '}
        <code className="text-[10px]">python3 tools/elzero_journey_engine.py --check</code>
      </p>
      <p className={`${MUTED} leading-relaxed`}>
        حدود: النص المفرّغ في اللقطة ينقطع عند قصة المستثمر السعودي — {t.transcriptChapters}{' '}
        فصول فقط موسومة «نص مفرّغ في اللقطة»، والباقي «وصف الفيديو» على فصوله الرسمية
        العشرين (التفاصيل في docs/ELZERO-JOURNEY-PYTHON-MAGIC-AR.md).
      </p>
    </section>
  );
}

function CompetitiveEvalPanel() {
  // كل رقم هنا من docs/evidence/competitive-eval.json — ناتج تشغيل
  // `node tools/competitiveEval.mjs` الفعلي (40 مهمة حتمية، صفر شبكة)،
  // لا رقم مكتوب يدويًّا. الغياب يُعلن بحبة حمراء كأخواتها.
  const report = readCompetitiveEval();
  const data = report.data;
  const ratePct =
    typeof data?.meanSuccessRate === 'number'
      ? `${Math.round(data.meanSuccessRate * 100)}%`
      : null;
  const firstRun = data?.runs?.[0];
  const failedTasks = (data?.tasks ?? []).filter((task) => !task.completed);
  const categoryLabels: Record<string, string> = {
    calculation: 'حسابات',
    'code-edit': 'تحرير كود',
    other: 'أخرى',
    question: 'أسئلة',
    'workspace-search': 'بحث في مساحة العمل',
  };
  return (
    <section id="competitive-eval" className={CARD}>
      <div className="flex items-center gap-2 flex-wrap">
        <Award className="w-4 h-4 text-amber-500" />
        <h2 className="text-sm font-bold">التقييم التنافسي — أربعون مهمة بلا شبكة</h2>
        {report.error || !data ? (
          <span className={PILL_BAD}>ملف الدليل غائب</span>
        ) : (
          <span data-testid="competitive-rate" className={PILL_OK}>
            {ratePct} نجاح · {firstRun ? `${firstRun.completed}/${firstRun.total}` : '—'}
          </span>
        )}
      </div>
      <p className={MUTED}>
        المصدر: <code className="text-[10px]">docs/evidence/competitive-eval.json</code> — ناتج{' '}
        <code className="text-[10px]">node tools/competitiveEval.mjs</code> (مجموعة من 40 مهمة
        حتمية تعمل بلا أي socket؛ يُحظر الشبكة برمجيًّا ثم يُقاس الامتثال).
      </p>
      {data && (
        <>
          <p className="text-sm leading-7">
            المستوى: <code className="text-[10px]">{data.tier ?? '—'}</code> · الانحراف
            المعياري بين الدورات: <bdi dir="ltr">{data.stdevSuccessRate ?? '—'}</bdi> (حتمي
            بالبناء) · التكلفة:{' '}
            <bdi dir="ltr">${data.cost?.usd ?? '—'}</bdi> — {data.cost?.basis ?? ''}
          </p>
          <ul className="space-y-1">
            {(data.runs ?? []).map((run) => (
              <li key={run.run} className="text-xs leading-6">
                الدورة {run.run}: <b>{run.completed}/{run.total}</b> (
                <bdi dir="ltr">{Math.round(run.successRate * 100)}%</bdi>) — متوسط{' '}
                <bdi dir="ltr">{run.meanDurationMs}ms</bdi> · محاولات شبكة محظورة:{' '}
                <bdi dir="ltr">{run.blockedEgressAttempts}</bdi>
              </li>
            ))}
          </ul>
          {data.perCategory && (
            <p className={`${MUTED} leading-relaxed`}>
              بالفئة:{' '}
              {Object.entries(data.perCategory)
                .map(
                  ([category, score]) =>
                    `${categoryLabels[category] ?? category}: ${score.completed}/${score.total}`
                )
                .join(' · ')}
            </p>
          )}
          {failedTasks.length > 0 && (
            <p className="text-[11px] leading-relaxed text-amber-700 dark:text-amber-400">
              المهام غير المنجزة مُعلنة لا مخفية:{' '}
              {failedTasks.map((task) => task.caseId).join('، ')}.
            </p>
          )}
          {data.limits && data.limits.length > 0 && (
            <div className="rounded-lg bg-amber-500/10 px-3 py-2">
              <p className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
                حدود الادعاء (من الملف نفسه):
              </p>
              <ul className="mt-1 space-y-0.5">
                {data.limits.map((limit) => (
                  <li
                    key={limit}
                    className="text-[11px] leading-relaxed text-amber-700 dark:text-amber-400"
                  >
                    · {limit}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className={`${MUTED} leading-relaxed`}>
            هذا قياس على مجموعة محلية حتمية بأحكام مستقلة لكل حالة، لا مواجهة مباشرة مع أي
            منصة خارجية على مهام حقيقية — الرقم قابل لإعادة الإنتاج بالأمر أعلاه، وغيابه
            سيُعلن هنا بدل رقم.
          </p>
        </>
      )}
    </section>
  );
}

/**
 * عرض جزء صغير من Markdown بأمان: `**غليظ**` و`` `كود` `` والروابط فقط.
 * كل جزء يُصيَّر كعقدة React نصية، فأي محتوى في ملف الدليل يبقى نصاً
 * لا حقن HTML خام؛ حارس النمط في tools/verify_real.py يثبت ذلك.
 */
function InlineText({ text }: { text: string }) {
  // `(?!\*\*)` يسمح بنجمة مفردة داخل الغليظ — مثل `tools/*.py` — دون أن
  // يبتلع أزواج `**` التالية. القاعدة القديمة `[^*]+` كانت تفشل هنا فتترك
  // `**` ظاهرة للقارئ مع وسم strong فارغ.
  const parts = text
    .split(/(\*\*(?:(?!\*\*)[\s\S])+\*\*|\*\([^)]*\)\*|`[^`]+`|https?:\/\/[^\s،؛)]+)/g)
    .filter(Boolean);
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          // الكود المضمَّن داخل الغليظ يُصيَّر ككود أيضاً؛ الداخل بلا `**`،
          // فالنداء الذاتي ينتهي عند مستوى واحد.
          return (
            <strong key={i}>
              <InlineText text={part.slice(2, -2)} />
            </strong>
          );
        }
        if (part.startsWith('*(') && part.endsWith(')*')) {
          return <em key={i}>{part.slice(1, -1)}</em>;
        }
        if (part.startsWith('`') && part.endsWith('`')) {
          return (
            <code key={i} className="rounded bg-zinc-100 dark:bg-zinc-800 px-1 text-[11px]">
              {part.slice(1, -1)}
            </code>
          );
        }
        if (part.startsWith('http')) {
          return (
            <a key={i} href={part} target="_blank" rel="noreferrer" className="underline break-all">
              {part}
            </a>
          );
        }
        return <React.Fragment key={i}>{part}</React.Fragment>;
      })}
    </>
  );
}

function ReviewBlockView({ block }: { block: ReviewBlock }) {
  switch (block.type) {
    case 'paragraph':
      return (
        <p className="text-[13px] leading-7 text-zinc-700 dark:text-zinc-300">
          <InlineText text={block.text} />
        </p>
      );
    case 'subheading':
      return (
        <h4 className="text-[13px] font-bold pt-1">
          <InlineText text={block.text} />
        </h4>
      );
    case 'bullets':
    case 'numbered': {
      const List = block.type === 'numbered' ? 'ol' : 'ul';
      return (
        <List className="list-inside list-disc space-y-1 text-[12px] leading-6 text-zinc-600 dark:text-zinc-400">
          {block.items.map((item, i) => (
            <li key={i}>
              <InlineText text={item} />
            </li>
          ))}
        </List>
      );
    }
    case 'table':
      return (
        <div className="overflow-x-auto">
          <table className="w-full text-right text-[11px] leading-6">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-700">
                {block.header.map((cell, i) => (
                  <th key={i} className="px-2 py-1 font-bold">
                    <InlineText text={cell} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, i) => (
                <tr key={i} className="border-b border-zinc-100 dark:border-zinc-800 align-top">
                  {row.map((cell, j) => (
                    <td key={j} className="px-2 py-1">
                      <InlineText text={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'code':
      return (
        <pre
          dir="ltr"
          className="overflow-x-auto rounded-lg bg-zinc-900 p-3 text-left text-[11px] leading-5 text-zinc-100"
        >
          <code>{block.text}</code>
        </pre>
      );
  }
}

function ConstructiveReviewPanel() {
  const report = readConstructiveReview();
  const data = report.data;
  const sections = data?.sections ?? [];

  return (
    <section id="review" className={CARD}>
      <div className="flex items-center gap-2 flex-wrap">
        <BookOpen className="w-4 h-4 text-sky-500" />
        <h2 className="text-sm font-bold">تقرير المراجعة القرائية المعتمد</h2>
        {report.error || !data ? (
          <span className={PILL_BAD}>ملف الدليل غائب</span>
        ) : (
          <span className={PILL_OK}>قراءة فقط · {data.reviewedAt}</span>
        )}
      </div>
      <p className={MUTED}>
        المصدر: <code className="text-[10px]">docs/evidence/constructive-review-report.json</code>{' '}
        — مُولَّد من{' '}
        <code className="text-[10px]">docs/evidence/constructive-review-2026-12-14.md</code> بواسطة{' '}
        <code className="text-[10px]">tools/constructiveReviewReport.mjs</code>.
      </p>
      {!data ? (
        <p className="text-[12px] leading-6 text-amber-700 dark:text-amber-400">
          تعذّر قراءة ملف الدليل؛ لا تُعرض أرقام بديلة ولا يُعاد بناء التقرير هنا.
        </p>
      ) : (
        <>
          <p className="text-[12px] leading-6 text-zinc-600 dark:text-zinc-400">
            <InlineText text={data.scope ?? ''} />
          </p>
          <div className="flex flex-wrap gap-1.5">
            {sections.map((section) => (
              <a
                key={section.id}
                href={`#review-${section.id}`}
                className="rounded-full border border-zinc-200 dark:border-zinc-700 px-2 py-0.5 text-[10px] hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                {section.number}) {section.heading}
              </a>
            ))}
          </div>
          <div className="space-y-5">
            {sections.map((section) => (
              <div key={section.id} id={`review-${section.id}`} className="space-y-2">
                <h3 className="text-sm font-bold border-b border-zinc-200 dark:border-zinc-700 pb-1">
                  {section.number}) {section.heading}
                </h3>
                {section.blocks.map((block, i) => (
                  <ReviewBlockView key={i} block={block} />
                ))}
              </div>
            ))}
          </div>
          <p className={`${MUTED} leading-relaxed border-t border-zinc-200 dark:border-zinc-800 pt-3`}>
            هذا تقرير مؤرشف ومُجمَّد بتاريخ {data.reviewedAt}؛ الأرقام والختم أعلاه تصف لحظة
            المراجعة لا حالة الشجرة الحالية، و`build` و`coverage` وe2e تظل غير مقيسة فيه.
          </p>
        </>
      )}
    </section>
  );
}

function SystemRuntimePanel() {
  const report = readSystemRuntime();
  const data = report.data;
  const rows = data?.results ?? [];
  const statusLabel = (status: 'passed' | 'missing' | 'broken') =>
    status === 'passed' ? 'تم التنفيذ' : status === 'missing' ? 'غير مثبّت' : 'فشل التنفيذ';

  return (
    <section id="system-runtime" className={CARD}>
      <div className="flex items-center gap-2 flex-wrap">
        <ShieldCheck className="w-4 h-4 text-emerald-500" />
        <h2 className="text-sm font-bold">تنفيذ أدوات النظام — دليل تشغيل فعلي</h2>
        {report.error || !data ? (
          <span className={PILL_BAD}>ملف الدليل غائب</span>
        ) : (
          <span className={(data.summary?.broken ?? 0) > 0 || (data.summary?.missing ?? 0) > 0 ? PILL_BAD : PILL_OK}>
            {(data.summary?.passed ?? 0)} / {(data.summary?.total ?? 0)} تم التنفيذ
            {((data.summary?.missing ?? 0) > 0) ? ` · ${data.summary?.missing} غير مثبّت` : ''}
            {((data.summary?.broken ?? 0) > 0) ? ` · ${data.summary?.broken} فشل` : ''}
          </span>
        )}
      </div>
      <p className={MUTED}>
        المصدر: <code className="text-[10px]">docs/evidence/system-runtime.json</code> —
        نتاج أمر محلي ثابت، لا صفّ اسم فقط.
      </p>
      {report.error || !data ? (
        <p className="text-[12px] leading-6 text-amber-700 dark:text-amber-400">
          تعذّر قراءة دليل التشغيل؛ لا نُعلن نجاحًا بديلاً.
        </p>
      ) : (
        <>
          <p className="text-[12px] leading-6 text-zinc-600 dark:text-zinc-400">
            {data.scope}
          </p>
          <div className="grid gap-2 md:grid-cols-2">
            {rows.map((row) => (
              <div key={row.tool} className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3">
                <div className="flex items-center justify-between gap-2">
                  <code className="text-xs font-bold" dir="ltr">{row.tool}</code>
                  <span className={row.status === 'passed' ? PILL_OK : PILL_BAD}>
                    {statusLabel(row.status)}
                  </span>
                </div>
                {row.version && (
                  <p className="mt-2 text-[10px] text-zinc-500 break-all" dir="ltr">{row.version}</p>
                )}
                <p className="mt-2 text-[11px] leading-5">{row.proof}</p>
                {row.observed && (
                  <pre className="mt-2 overflow-x-auto rounded bg-zinc-100 dark:bg-zinc-800 p-2 text-[10px] text-left" dir="ltr">
                    <code>{row.observed}</code>
                  </pre>
                )}
              </div>
            ))}
          </div>
          {data.command && (
            <p className={MUTED}>
              أمر إعادة الإنتاج: <code className="text-[10px] break-all" dir="ltr">{data.command}</code>
            </p>
          )}
          <p className={`${MUTED} leading-relaxed border-t border-zinc-200 dark:border-zinc-800 pt-3`}>
            هذا سجل تنفيذ محلي مؤرشف في المستودع؛ لا يعني أن خادم الإنتاج يحمل نفس البرامج.
            الأداة الغائبة تبقى «غير مثبّت» ولا تُستبدل بمحاكاة.
          </p>
        </>
      )}
    </section>
  );
}

export default function SystemPage() {
  const cvab = readCvabReport();
  const verify = readVerificationReport();
  const evalReport = readEvalReport();
  const autonomy = readAutonomyPanel();

  const cases = cvab.data?.cases ?? [];
  const passedCases = cases.filter((c) => c.pass).length;
  const categories = [...new Set(cases.map((c) => c.category))];

  const evalTasks = evalReport.data?.tasks ?? [];
  const evalPassed = evalTasks.filter((t) => t.passed).length;

  return (
    <SecondaryPageShell current="system">
      <div className="space-y-8">
        <header className="space-y-3">
          <h1 className="text-2xl md:text-3xl font-black tracking-tight">
            حالة الحراس — أدلة مقيسة
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
            كل رقم في هذه الصفحة يُقرأ من ملف دليل ملتزَم في المستودع، لا من نصّ مكتوب
            بيد. إن غاب الملف ظهر تحذير بدل رقم.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Link href="/system/map" className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200">
              افتح خريطة النظام الكاملة
            </Link>
            <a href="/api/nexus" target="_blank" rel="noreferrer" className="rounded-lg border border-zinc-300 px-4 py-2 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
              REST API · JSON
            </a>
          </div>
        </header>

        <AutonomyPanel panel={autonomy.data} missing={autonomy.error} />

        <SystemRuntimePanel />

        <ConstructiveReviewPanel />

        <HikmahPanel />

        <QuranPanel />

        <LegendsPanel />

        <AiHistoryPanel />

        <NeuralNetworkPanel />

        <LegendLawsPanel />

        <AiRoadmapPanel />

        <RightToolPanel />

        <ElzeroJourneyPanel />

        <CompetitiveEvalPanel />

        <section id="charter" className={CARD}>
          <h2 className="font-bold text-lg">ميثاق النظام المستلهم من القرآن الكريم والسنة النبوية</h2>
          <p className="text-sm leading-7 mt-2">
            هذه تطبيقات برمجية اجتهادية لمبادئ عامة، وليست نصوص آيات أو فتاوى.
            يوقف النظام طلبات محددة، ويطلب مراجعة بشرية عند التباس الإذن أو طلب فتوى شخصية.
            المراجعة لا ترسل الطلب إلى أحد. ولا يضمن الفحص اللغوي اكتشاف كل مخالفة.
          </p>
          <dl className="grid gap-3 sm:grid-cols-2 mt-4">
            {Object.entries(principles).map(([id, p]) => (
              <div key={id} className="rounded-xl border border-emerald-600/20 p-4">
                <dt className="font-bold flex flex-wrap justify-between gap-2">
                  {p.title}
                  <span className="text-sm text-emerald-700 dark:text-emerald-300">{p.source} · <bdi dir="ltr">{p.verse}</bdi></span>
                </dt>
                <dd className="mt-2 text-sm leading-6">{p.rule}</dd>
              </div>
            ))}
          </dl>
          <div id="sunnah" className="mt-6 border-t border-emerald-600/20 pt-5">
            <h3 className="font-bold">من سنّة النبي ﷺ · مختارات من الصحيحين</h3>
            <p className="mt-2 text-sm leading-7">
              من مراجع الاقتداء بالنبي ﷺ: النساء 80 والأحزاب 21. افتح عنوانًا لقراءة المقتطف ومصدره. التطبيق البرمجي اجتهاد بشري وليس من كلام النبي ﷺ.
              لطلب مقتطف في المحادثة اكتب مثلًا «صحيح مسلم 2594». قد يختلف الترقيم بين الطبعات.
            </p>
            {sunnah.map(h => (
              <details key={`${h.book}-${h.number}`} className="border-b border-emerald-600/15 py-3">
                <summary className="cursor-pointer text-sm font-bold">{h.topic} · {reference(h)}</summary>
                <blockquote className="my-3 text-lg leading-9">«{h.excerpt}»</blockquote>
                <p className="text-sm leading-7">تطبيق برمجي: {h.application}</p>
                <a href={sourceUrl(h)} target="_blank" rel="noreferrer" className="text-sm underline">
                  مراجعة الرواية في النسخة الرقمية
                </a>
              </details>
            ))}
          </div>
        </section>

        <section className={CARD}>
          <div className="flex items-center gap-2 flex-wrap">
            <FlaskConical className="w-4 h-4 text-brand-red-500" />
            <h2 className="text-sm font-bold">CVAB — معيار الوكلاء المُتحقَّق</h2>
            {cvab.error ? (
              <span className={PILL_BAD}>ملف الدليل غائب</span>
            ) : (
              <span data-testid="cvab-count" className={PILL_OK}>
                {passedCases} / {cases.length} حالة
              </span>
            )}
          </div>
          <p className={MUTED}>
            المصدر: <code className="text-[10px]">docs/evidence/cvab-report.json</code>
          </p>
          {cvab.data?.scope && (
            <p className="text-[11px] rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-400 px-3 py-2 leading-relaxed">
              نطاق مُعلن: {cvab.data.scope}
            </p>
          )}
          <p className={MUTED}>الفئات: {categories.length > 0 ? categories.join(' · ') : '—'}</p>
        </section>

        <section className={CARD}>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            <h2 className="text-sm font-bold">حراس الحلقة — أربعة أنماط صراع</h2>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {GUARDS.map(([title, desc]) => (
              <div
                key={title}
                className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3"
              >
                <p className="text-xs font-bold">{title}</p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed mt-1">
                  {desc}
                </p>
              </div>
            ))}
          </div>
          <p className={`${MUTED} leading-relaxed`}>
            حدود مكتوبة: الكشف داخل الدورة الواحدة فقط · بصمة الأساس تفترض صدق الإعلان ·
            عتبات التصنيف ثابتة لا متعلَّمة.
          </p>
        </section>

        <section className={CARD}>
          <div className="flex items-center gap-2 flex-wrap">
            <GitBranch className="w-4 h-4 text-sky-500" />
            <h2 className="text-sm font-bold">دليل فحص المخرجات</h2>
            {verify.error ? (
              <span className={PILL_BAD}>غائب</span>
            ) : (
              <span
                data-testid="verify-count"
                className={verify.data?.ok === false ? PILL_BAD : PILL_OK}
              >
                {typeof verify.data?.passed === 'number'
                  ? `${verify.data.passed} نجح · ${verify.data.failed ?? 0} فشل`
                  : 'موجود'}
              </span>
            )}
          </div>
          <p className={MUTED}>
            المصدر: <code className="text-[10px]">docs/evidence/output-verification.json</code>
          </p>
          {verify.data?.claim && (
            <p className="text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-300">
              {verify.data.claim}
            </p>
          )}
          {verify.data?.command && (
            <p className={MUTED}>
              الأمر المُنفَّذ: <code className="text-[10px] break-all">{verify.data.command}</code>
            </p>
          )}
          {verify.data?.tests && verify.data.tests.length > 0 && (
            <p className={MUTED}>ملفات اختبار موقَّعة بالبصمة: {verify.data.tests.length}</p>
          )}
        </section>

        <section className={CARD}>
          <div className="flex items-center gap-2 flex-wrap">
            <ShieldAlert className="w-4 h-4 text-violet-500" />
            <h2 className="text-sm font-bold">تقييم الوكيل (agent-eval)</h2>
            {evalTasks.length > 0 ? (
              <span className={PILL_OK}>
                {evalPassed} / {evalTasks.length} مهمة
              </span>
            ) : (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-500/15 text-zinc-500 font-semibold">
                لا بيانات
              </span>
            )}
          </div>
          <p className={MUTED}>
            المصدر: <code className="text-[10px]">docs/evidence/agent-eval.json</code> — مهام
            builtin تُقاس على المحرك الحتمي، لا على نموذج خارجي.
          </p>
        </section>

        <footer
          className={`${MUTED} leading-relaxed border-t border-zinc-200 dark:border-zinc-800 pt-4`}
        >
          الصفحة تقرأ ملفات الأدلة عند كل طلب (force-dynamic)، فلا تُخزِّن رقمًا يمكن أن
          يتقادم. صفر خطأ غير مُعلَن؛ الصياغة الدقيقة: «صفر انحدار مكتشَف» ضمن هذه الأدلة.
        </footer>
      </div>
    </SecondaryPageShell>
  );
}
