import React from 'react';
import Link from 'next/link';

export type SecondaryPageSection =
  | 'home'
  | 'learn'
  | 'legends'
  | 'quran'
  | 'system'
  | 'manus-tour';

const LINKS: { id: SecondaryPageSection; href: string; label: string }[] = [
  { id: 'home', href: '/', label: 'مساحة العمل' },
  { id: 'learn', href: '/learn', label: 'التعلم' },
  { id: 'legends', href: '/legends', label: 'العظماء' },
  { id: 'quran', href: '/quran', label: 'القرآن' },
  { id: 'system', href: '/system', label: 'النظام' },
  { id: 'manus-tour', href: '/manus-tour', label: 'جولة Manus' },
];

const WIDTHS = {
  md: 'max-w-4xl',
  xl: 'max-w-6xl',
  '2xl': 'max-w-7xl',
} as const;

export function SecondaryPageNav({
  current,
  currentPath,
  dark = false,
}: {
  current: SecondaryPageSection;
  currentPath?: string;
  dark?: boolean;
}) {
  const resolvedCurrentPath = currentPath ?? (current === 'home' ? '/' : `/${current}`);
  return (
    <nav
      aria-label="التنقل بين أقسام Celasay"
      dir="rtl"
      className={`mb-6 flex flex-wrap items-center gap-1 rounded-xl border p-1.5 ${
        dark
          ? 'border-arena-border bg-arena-surface/80'
          : 'border-zinc-200 bg-white/80 dark:border-zinc-800 dark:bg-[#12151e]/80'
      }`}
    >
      {LINKS.map((item) => {
        const active = current === item.id;
        const currentPage = resolvedCurrentPath === item.href;
        return (
          <Link
            key={item.id}
            href={item.href}
            aria-current={currentPage ? 'page' : active ? 'location' : undefined}
            className={`rounded-lg px-3 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red-500 ${
              active
                ? dark
                  ? 'bg-arena-accent text-white'
                  : 'bg-brand-red-500 text-white'
                : dark
                  ? 'text-slate-400 hover:bg-arena-elevated hover:text-white'
                  : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white'
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

export default function SecondaryPageShell({
  current,
  currentPath,
  children,
  variant = 'light',
  width = 'md',
  contentClassName,
}: {
  current: SecondaryPageSection;
  currentPath?: string;
  children: React.ReactNode;
  variant?: 'light' | 'dark';
  width?: keyof typeof WIDTHS;
  contentClassName?: string;
}) {
  const dark = variant === 'dark';
  return (
    <main
      dir="rtl"
      lang="ar"
      className={`${
        dark
          ? 'bg-arena-bg text-slate-200'
          : 'bg-zinc-50 text-zinc-900 dark:bg-[#0b0d12] dark:text-zinc-100'
      } min-h-dvh`}
    >
      <div
        className={`mx-auto w-full ${WIDTHS[width]} ${
          contentClassName ?? 'px-4 py-5 sm:px-6 sm:py-8 lg:px-10'
        }`}
      >
        <SecondaryPageNav current={current} currentPath={currentPath} dark={dark} />
        {children}
      </div>
    </main>
  );
}
