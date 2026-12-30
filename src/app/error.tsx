'use client';

import Link from 'next/link';
import { useEffect } from 'react';

/**
 * Root error boundary (previously absent — Next's unbranded default screen
 * was the only thing a user saw when a segment failed). The error message
 * itself is deliberately NOT rendered: server/client exception text can echo
 * internal paths or provider strings. It goes to the console for diagnosis,
 * and the user gets a recovery action in the app's own language.
 */
export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="min-h-dvh flex items-center justify-center bg-[#0c0e13] p-6 text-zinc-100">
      <section className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-center shadow-xl">
        <h1 className="text-lg font-semibold">حدث خطأ غير متوقع</h1>
        <p className="mt-3 text-sm leading-6 text-zinc-400">
          تعذّر عرض هذه الصفحة. بياناتك المحفوظة لم تُمسّ — جرّب إعادة المحاولة،
          وإن استمرّت المشكلة عد إلى الصفحة الرئيسية ثم أعد فتح الجلسة.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={reset}
            className="rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400"
          >
            حاول مرة أخرى
          </button>
          <Link
            href="/"
            className="rounded-lg border border-zinc-700 px-4 py-2 text-sm font-medium text-zinc-200 transition hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-400"
          >
            العودة إلى الرئيسية
          </Link>
        </div>
      </section>
    </main>
  );
}
