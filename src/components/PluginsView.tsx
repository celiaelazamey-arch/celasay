'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Blocks,
  Lock,
  Search,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import type { ConnectorApp, Language } from '@/types/arena';

interface PluginsViewProps {
  lang: Language;
  connectors: ConnectorApp[];
  onOpenConnectorsModal: () => void;
  onBackToChat: () => void;
}

type PluginCategory = 'all' | 'productivity' | 'dev' | 'cloud';

export default function PluginsView({
  lang,
  connectors,
  onOpenConnectorsModal,
  onBackToChat,
}: PluginsViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<PluginCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const categories: { id: PluginCategory; labelAr: string; labelEn: string }[] = [
    { id: 'all', labelAr: 'الكل', labelEn: 'All Plugins' },
    { id: 'productivity', labelAr: 'الإنتاجية والمستندات', labelEn: 'Productivity' },
    { id: 'dev', labelAr: 'البرمجة والتطوير', labelEn: 'Development' },
    { id: 'cloud', labelAr: 'التخزين وقواعد البيانات', labelEn: 'Cloud & Storage' },
  ];

  const filteredConnectors = useMemo(() => {
    return connectors.filter((c) => {
      const matchesCategory =
        selectedCategory === 'all' ||
        (selectedCategory === 'productivity' && (c.category === 'productivity' || c.slug.startsWith('google_') || c.slug === 'notion')) ||
        (selectedCategory === 'dev' && (c.category === 'dev' || c.slug === 'vercel' || c.slug === 'supabase' || c.slug === 'linear')) ||
        (selectedCategory === 'cloud' && (c.slug === 'dropbox' || c.slug === 'google_drive' || c.slug === 'supabase'));

      const q = searchQuery.toLowerCase().trim();
      const matchesQuery =
        !q ||
        c.name.toLowerCase().includes(q) ||
        (c.nameAr && c.nameAr.toLowerCase().includes(q)) ||
        c.description.toLowerCase().includes(q) ||
        (c.descriptionAr && c.descriptionAr.toLowerCase().includes(q)) ||
        c.tools.some((t) => t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q));

      return matchesCategory && matchesQuery;
    });
  }, [connectors, selectedCategory, searchQuery]);

  const BackArrow = lang === 'ar' ? ArrowRight : ArrowLeft;

  return (
    <div
      data-testid="plugins-view"
      className="flex-1 flex flex-col h-full bg-[#0B0D11] text-zinc-100 overflow-y-auto"
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
    >
      {/* Top Header */}
      <header className="sticky top-0 z-20 flex items-center justify-between px-6 py-4 border-b border-[#1E232F] bg-[#0B0D11]/90 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToChat}
            className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/[.06] transition"
            aria-label={lang === 'ar' ? 'العودة للمحادثة' : 'Back to chat'}
          >
            <BackArrow className="w-5 h-5" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <Blocks className="w-5 h-5 text-brand-red-400" />
              <h1 className="text-lg font-bold tracking-tight">
                {lang === 'ar' ? 'الإضافات والمهارات (Plugins & Skills)' : 'Plugins & Skills'}
              </h1>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-brand-red-500/10 text-brand-red-400 border border-brand-red-500/20">
                Manus-Grade
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              {lang === 'ar'
                ? 'إدارة الموصلات والمهارات وتوسيع قدرات الوكيل مع عزل أمني وصلاحيات واضحة'
                : 'Supercharge your agent with isolated, secure connectors and verified skills'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenConnectorsModal}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-brand-red-500 hover:bg-brand-red-400 text-white text-xs font-semibold shadow-lg shadow-brand-red-600/20 transition"
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'إعداد الموصلات' : 'Configure Connectors'}</span>
          </button>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-6 md:p-8 space-y-6">
        {/* Search & Category Tabs */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
          <div className="inline-flex rounded-xl bg-[#12151C] p-1 border border-[#1E232F]">
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
                  selectedCategory === cat.id
                    ? 'bg-brand-red-500 text-white shadow-sm font-semibold'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {lang === 'ar' ? cat.labelAr : cat.labelEn}
              </button>
            ))}
          </div>

          <div className="relative min-w-[240px]">
            <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={lang === 'ar' ? 'بحث في الإضافات والمهارات...' : 'Search plugins and skills...'}
              className="w-full ps-9 pe-4 py-2 rounded-xl bg-[#12151C] border border-[#1E232F] text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-brand-red-500/50 transition"
            />
          </div>
        </div>

        {/* Highlight Banner */}
        <div className="p-4 rounded-2xl bg-gradient-to-r from-brand-silver-950/60 via-brand-silver-900/40 to-brand-silver-900/30 border border-brand-red-500/20 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-brand-red-500/10 border border-brand-red-500/30 grid place-items-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-brand-red-400" />
            </div>
            <div>
              <h3 className="text-xs font-bold text-brand-red-200">
                {lang === 'ar' ? 'حماية كاملة وعزل حتمي (Sandbox Isolation)' : 'Deterministic Sandbox Isolation'}
              </h3>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                {lang === 'ar'
                  ? 'جميع الموصلات تعمل بتصريح قراءة دقيق أو OAuth PKCE مشفّر دون تسريب أسرار، مع توثيق SHA-256 لكل استدعاء'
                  : 'All connectors run with scoped read-only or AES-GCM PKCE credentials without secret leakage'}
              </p>
            </div>
          </div>
          <span className="shrink-0 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[11px] font-semibold">
            {lang === 'ar' ? 'مفعّل 100%' : '100% Active'}
          </span>
        </div>

        {/* Connectors Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredConnectors.map((c) => {
            const isConnected = c.connected;
            return (
              <div
                key={c.slug}
                className="group relative flex flex-col justify-between p-5 rounded-2xl bg-[#12151C] border border-[#1E232F] hover:border-brand-red-500/40 hover:bg-[#161922] transition duration-200 shadow-sm"
              >
                <div>
                  <div className="flex items-start justify-between gap-3 mb-3">
                    <div className="flex items-center gap-3">
                      <div
                        className="w-10 h-10 rounded-xl grid place-items-center font-bold text-xs uppercase shadow-sm"
                        style={{
                          backgroundColor: `${c.badgeColor}15`,
                          color: c.badgeColor,
                          border: `1px solid ${c.badgeColor}30`,
                        }}
                      >
                        {c.shortCode}
                      </div>
                      <div>
                        <h4 className="text-sm font-semibold text-white group-hover:text-brand-red-300 transition">
                          {lang === 'ar' && c.nameAr ? c.nameAr : c.name}
                        </h4>
                        <span className="text-[10px] text-zinc-500 font-mono">
                          {c.slug}
                        </span>
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                        isConnected
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                          : 'bg-zinc-800 text-zinc-400 border-zinc-700'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isConnected ? 'bg-emerald-500 animate-pulse' : 'bg-zinc-500'
                        }`}
                      />
                      <span>{isConnected ? (lang === 'ar' ? 'متصل' : 'Connected') : (lang === 'ar' ? 'جاهز للربط' : 'Available')}</span>
                    </span>
                  </div>

                  <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">
                    {lang === 'ar' && c.descriptionAr ? c.descriptionAr : c.description}
                  </p>

                  {/* Available Tools Tags */}
                  <div className="mt-4 pt-3 border-t border-[#1E232F]/80">
                    <span className="text-[10px] font-semibold text-zinc-500 block mb-1.5 uppercase tracking-wider">
                      {lang === 'ar' ? 'الأدوات المتاحة للوكيل:' : 'Exposed Tools:'}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {c.tools.slice(0, 3).map((tool) => (
                        <span
                          key={tool.name}
                          className="px-2 py-0.5 rounded-md text-[10px] font-mono bg-zinc-900 border border-zinc-800 text-zinc-300"
                        >
                          {tool.name}
                        </span>
                      ))}
                      {c.tools.length > 3 && (
                        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono bg-zinc-900 text-zinc-500">
                          +{c.tools.length - 3}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Bottom Actions */}
                <div className="mt-5 pt-3 border-t border-[#1E232F]/80 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                    <Lock className="w-3 h-3 text-emerald-500" />
                    <span>{lang === 'ar' ? 'بيئة معزولة' : 'Sandboxed'}</span>
                  </div>

                  <button
                    type="button"
                    onClick={onOpenConnectorsModal}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition"
                  >
                    <span>{lang === 'ar' ? 'إدارة' : 'Manage'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
}
