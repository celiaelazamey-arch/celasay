'use client';

import { useEffect } from 'react';
import './globals.css';

/**
 * Last-resort boundary for failures in the ROOT layout itself — the segment
 * `error.tsx` cannot catch because it renders inside that layout. This
 * component replaces the root layout, so it must define its own
 * `<html>`/`<body>` and import the global stylesheet.
 *
 * The exception text is never rendered (it can echo internal paths or
 * provider strings); it goes to the console, and recovery is a full reload
 * through a plain anchor — client-side navigation cannot be trusted when
 * the shell itself failed.
 */
export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="ar" dir="rtl">
      <body>
        <main className="min-h-dvh flex items-center justify-center bg-[#0c0e13] p-6 text-zinc-100">
          <section className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-center shadow-xl">
            <h1 className="text-lg font-semibold">حدث خطأ غير متوقع</h1>
            <p className="mt-3 text-sm leading-6 text-zinc-400">
              تعذّر تحميل مساحة العمل نفسها. أعد تحميل الصفحة، وإن استمرّت
              المشكلة جرّب فتح الرابط الرئيسي من جديد.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400"
              >
                إعادة التحميل
              </button>
              {/* Plain anchor on purpose: when the root layout itself failed,
                  client-side navigation cannot be trusted — this must be a
                  full-document reload. */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a
                href="/"
                className="rounded-lg border border-zinc-700 px-4 py-2 text-sm font-medium text-zinc-200 transition hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-400"
              >
                العودة إلى الرئيسية
              </a>
            </div>
          </section>
        </main>
      </body>
    </html>
  );
}
