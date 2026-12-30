import Link from 'next/link';

/**
 * Root 404 (previously Next's default English screen). Arabic-first to match
 * the app shell (`<html lang="ar" dir="rtl">` in the root layout), with the
 * single recovery action that matters: back to the workspace.
 */
export default function RootNotFound() {
  return (
    <main className="min-h-dvh flex items-center justify-center bg-[#0c0e13] p-6 text-zinc-100">
      <section className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-center shadow-xl">
        <p className="text-4xl font-bold text-red-500" aria-hidden="true">404</p>
        <h1 className="mt-3 text-lg font-semibold">الصفحة غير موجودة</h1>
        <p className="mt-3 text-sm leading-6 text-zinc-400">
          الرابط الذي تتبعته لا يقابل صفحة في مساحة العمل. تأكد من الرابط،
          أو عد إلى الرئيسية وتابع من هناك.
        </p>
        <Link
          href="/"
          className="mt-6 inline-block rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400"
        >
          العودة إلى الرئيسية
        </Link>
      </section>
    </main>
  );
}
