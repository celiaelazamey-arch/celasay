/**
 * Root loading shell. Segment navigations render this while the next segment
 * streams in, instead of a frozen previous screen. Kept server-rendered and
 * dependency-free (no client JS) so it is paintable immediately.
 */
export default function RootLoading() {
  return (
    <main className="min-h-dvh flex items-center justify-center bg-[#0c0e13] p-6 text-zinc-200">
      <p role="status" aria-live="polite" className="text-sm text-zinc-400">
        جارٍ تحميل مساحة العمل…
      </p>
    </main>
  );
}
