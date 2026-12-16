import { readFileSync } from 'node:fs';
import path from 'node:path';
import Link from 'next/link';
import { Scale } from 'lucide-react';

/**
 * صفحة الترخيص — النص المُلتزم `LICENSE.md` حرفًا بلا إعادة صياغة.
 *
 * قاعدة الصفحة نفسها كقاعدة صفحة الحراس: لا نسخة يدوية تُتقادم. الملف يُقرأ
 * من جذر المستودع عند كل طلب، فما تراه الصفحة هو ما هو مُلتزم فعلاً.
 */

export const dynamic = 'force-dynamic';

export default function LicensePage() {
  const label = 'LICENSE.md';
  let text: string;
  try {
    text = readFileSync(path.join(process.cwd(), label), 'utf8');
  } catch {
    text = `${label} غير موجود في جذر المستودع — هذا غياب مُعلن لا نص بديل.`;
  }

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
          <div className="flex items-center gap-3">
            <Scale className="w-6 h-6 text-brand-red-500" aria-hidden />
            <h1 className="text-2xl md:text-3xl font-black tracking-tight">الترخيص</h1>
          </div>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
            هذا النص هو <code className="text-xs">{label}</code> المُلتزم في جذر المستودع،
            منشورًا حرفًا كما هو — لا ملخّص ولا إعادة صياغة.
          </p>
        </header>

        <section className="rounded-xl border border-zinc-200 bg-white p-5 md:p-7 dark:border-zinc-800 dark:bg-white/[.03]">
          <pre
            data-testid="license-text"
            className="whitespace-pre-wrap break-words font-mono text-[13px] leading-relaxed text-zinc-700 dark:text-zinc-300"
          >
            {text}
          </pre>
        </section>

        <footer className="text-xs text-zinc-500 dark:text-zinc-400 flex flex-wrap gap-4">
          <Link href="/" className="hover:underline">
            الواجهة
          </Link>
          <Link href="/system" className="hover:underline">
            حالة الحراس
          </Link>
        </footer>
      </div>
    </main>
  );
}
