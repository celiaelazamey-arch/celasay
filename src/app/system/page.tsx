import React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import Link from 'next/link';
import { ShieldCheck, ShieldAlert, GitBranch, FlaskConical } from 'lucide-react';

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

const GUARDS: [string, string][] = [
  ['تذبذب A→B→A', 'يُوقف بكود loop-oscillation بدل استنزاف سقف الخطوات'],
  ['كتابة على حالة قديمة', 'يُقارن أساس الكتابة المعلن بما قرأه النموذج، ويُميّز «تغيّر» من «لم يُعلن»'],
  ['انحراف الخطة', 'يُقاس فقط إن أعلن النموذج خطة؛ الغياب ليس انحرافًا'],
  ['إفراط في المنع', 'بصمة حقن واحدة في وثيقة تعليمية تُصنَّف suspicious لا hostile'],
];

const CARD =
  'rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12151e] p-5 space-y-3';
const PILL_OK =
  'text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold';
const PILL_BAD =
  'text-[10px] px-2 py-0.5 rounded-full bg-brand-red-500/15 text-brand-red-500 font-semibold';
const MUTED = 'text-[11px] text-zinc-500 dark:text-zinc-400';

export default function SystemPage() {
  const cvab = readCvabReport();
  const verify = readVerificationReport();
  const evalReport = readEvalReport();

  const cases = cvab.data?.cases ?? [];
  const passedCases = cases.filter((c) => c.pass).length;
  const categories = [...new Set(cases.map((c) => c.category))];

  const evalTasks = evalReport.data?.tasks ?? [];
  const evalPassed = evalTasks.filter((t) => t.passed).length;

  return (
    <main
      dir="rtl"
      className="min-h-screen bg-zinc-50 dark:bg-[#0b0d12] text-zinc-900 dark:text-zinc-100 p-6 md:p-12"
    >
      <div className="max-w-4xl mx-auto space-y-8">
        <header className="space-y-3">
          <Link href="/" className="text-xs text-brand-red-500 hover:underline">
            ← العودة إلى الواجهة
          </Link>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight">
            حالة الحراس — أدلة مقيسة
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
            كل رقم في هذه الصفحة يُقرأ من ملف دليل ملتزَم في المستودع، لا من نصّ مكتوب
            بيد. إن غاب الملف ظهر تحذير بدل رقم.
          </p>
        </header>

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
    </main>
  );
}
