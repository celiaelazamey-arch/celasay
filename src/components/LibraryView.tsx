'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  Eye,
  FileCode,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Layout,
  Search,
} from 'lucide-react';
import type { Language, WorkspaceFile } from '@/types/arena';

interface LibraryViewProps {
  lang: Language;
  files: WorkspaceFile[];
  onOpenFileInStudio: (path: string) => void;
  onBackToChat: () => void;
}

type LibraryFilter = 'all' | 'code' | 'web' | 'doc' | 'slides' | 'data';

const STATIC_FALLBACK_FILES: WorkspaceFile[] = [
  {
    path: 'src/app/page.tsx',
    content: '// Celasay Main Application Surface\nexport default function App() {\n  return <Workspace />;\n}',
    originalContent: '',
    language: 'typescript',
    updatedAt: '2026-12-10T12:00:00.000Z',
  },
  {
    path: 'docs/STATE-DOSSIER-AR.md',
    content: '# ملف الحالة المعمارية - سيلساي\nتوثيق شامل لكافة المسارات المعتمدة والبوابات الأربع...',
    originalContent: '',
    language: 'markdown',
    updatedAt: '2026-12-10T10:00:00.000Z',
  },
  {
    path: 'evals/agentTasks.json',
    content: '{\n  "version": 1,\n  "purpose": "offline-agent-evaluation",\n  "tasks": []\n}',
    originalContent: '',
    language: 'json',
    updatedAt: '2026-12-09T18:00:00.000Z',
  },
  {
    path: 'public/presentation-deck.html',
    content: '<!DOCTYPE html>\n<html dir="rtl">\n<head><title>عرض Celasay التقديمي</title></head>\n<body><h1>تفوق Celasay 2027</h1></body>\n</html>',
    originalContent: '',
    language: 'html',
    updatedAt: '2026-12-07T00:00:00.000Z',
  },
];

export default function LibraryView({
  lang,
  files,
  onOpenFileInStudio,
  onBackToChat,
}: LibraryViewProps) {
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const defaultFiles = files.length > 0 ? files : STATIC_FALLBACK_FILES;

  const filteredFiles = useMemo(() => {
    return defaultFiles.filter((f) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesQuery = !q || f.path.toLowerCase().includes(q) || f.content.toLowerCase().includes(q);

      const ext = f.path.split('.').pop()?.toLowerCase() || '';
      let matchesFilter = true;
      if (filter === 'code') {
        matchesFilter = ['ts', 'tsx', 'js', 'jsx', 'py', 'sql'].includes(ext);
      } else if (filter === 'web') {
        matchesFilter = ['html', 'css', 'tsx', 'jsx'].includes(ext);
      } else if (filter === 'doc') {
        matchesFilter = ['md', 'txt'].includes(ext);
      } else if (filter === 'slides') {
        matchesFilter = f.path.includes('presentation') || f.path.includes('slide') || ext === 'html';
      } else if (filter === 'data') {
        matchesFilter = ['json', 'sql', 'csv'].includes(ext);
      }

      return matchesQuery && matchesFilter;
    });
  }, [defaultFiles, filter, searchQuery]);

  // Chronological grouping
  const buckets = useMemo(() => {
    const today: WorkspaceFile[] = [];
    const thisWeek: WorkspaceFile[] = [];
    const earlier: WorkspaceFile[] = [];

    // Reference anchor for pure deterministic rendering
    const referenceTimestamp = 1796911200000; // 2026-12-10
    const oneDay = 86400000;
    const oneWeek = oneDay * 7;

    for (const f of filteredFiles) {
      const ts = new Date(f.updatedAt).getTime();
      const diff = Math.max(0, referenceTimestamp - ts);
      if (diff <= oneDay) today.push(f);
      else if (diff <= oneWeek) thisWeek.push(f);
      else earlier.push(f);
    }

    return { today, thisWeek, earlier };
  }, [filteredFiles]);

  const handleCopy = (path: string, content: string) => {
    navigator.clipboard?.writeText(content);
    setCopiedPath(path);
    setTimeout(() => setCopiedPath(null), 2000);
  };

  const BackArrow = lang === 'ar' ? ArrowRight : ArrowLeft;

  const getFileIcon = (path: string) => {
    const ext = path.split('.').pop()?.toLowerCase();
    if (['ts', 'tsx', 'js', 'jsx', 'py'].includes(ext || '')) return <FileCode className="w-5 h-5 text-brand-red-400" />;
    if (['html', 'css'].includes(ext || '')) return <Layout className="w-5 h-5 text-brand-red-400" />;
    if (['md', 'txt'].includes(ext || '')) return <FileText className="w-5 h-5 text-emerald-400" />;
    if (['json', 'sql', 'csv'].includes(ext || '')) return <FileSpreadsheet className="w-5 h-5 text-amber-400" />;
    return <FileText className="w-5 h-5 text-zinc-400" />;
  };

  return (
    <div
      data-testid="library-view"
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
              <FolderOpen className="w-5 h-5 text-emerald-400" />
              <h1 className="text-lg font-bold tracking-tight">
                {lang === 'ar' ? 'مكتبة الملفات والمخرجات (Library)' : 'Workspace Library'}
              </h1>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                Manus-Grade Archive
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              {lang === 'ar'
                ? 'استعراض زمني شامل لجميع الملفات والأكواد والمواقع والمستندات الناتجة عن الوكيل'
                : 'Browse, preview and export all artifacts produced by your agent across sessions'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-zinc-400 font-mono">
          <span>{filteredFiles.length} {lang === 'ar' ? 'ملف ومخرج' : 'artifacts'}</span>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-6 md:p-8 space-y-6">
        {/* Filters & Search */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-[#12151C] border border-[#1E232F]">
            {[
              { id: 'all', labelAr: 'الكل', labelEn: 'All' },
              { id: 'code', labelAr: 'أكواد برمجية', labelEn: 'Code' },
              { id: 'web', labelAr: 'مواقع وتطبيقات', labelEn: 'Web & Apps' },
              { id: 'doc', labelAr: 'مستندات', labelEn: 'Docs' },
              { id: 'slides', labelAr: 'عروض تقديمية', labelEn: 'Slides' },
              { id: 'data', labelAr: 'بيانات وتكوينات', labelEn: 'Data' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id as LibraryFilter)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  filter === f.id
                    ? 'bg-emerald-600 text-white shadow-sm font-semibold'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {lang === 'ar' ? f.labelAr : f.labelEn}
              </button>
            ))}
          </div>

          <div className="relative min-w-[240px]">
            <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={lang === 'ar' ? 'بحث في ملفات المكتبة...' : 'Search files & artifacts...'}
              className="w-full ps-9 pe-4 py-2 rounded-xl bg-[#12151C] border border-[#1E232F] text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-emerald-500/50 transition"
            />
          </div>
        </div>

        {/* Chronological Sections */}
        {['today', 'thisWeek', 'earlier'].map((bucketKey) => {
          const fileList = buckets[bucketKey as keyof typeof buckets];
          if (fileList.length === 0) return null;

          const title =
            bucketKey === 'today'
              ? lang === 'ar' ? 'اليوم' : 'Today'
              : bucketKey === 'thisWeek'
              ? lang === 'ar' ? 'هذا الأسبوع' : 'This Week'
              : lang === 'ar' ? 'سابقاً' : 'Earlier';

          return (
            <section key={bucketKey} className="space-y-3">
              <h2 className="text-xs font-bold text-zinc-400 uppercase tracking-wider flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500/80" />
                <span>{title}</span>
                <span className="text-[10px] text-zinc-600">({fileList.length})</span>
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {fileList.map((file) => (
                  <div
                    key={file.path}
                    className="group relative flex flex-col justify-between p-5 rounded-2xl bg-[#12151C] border border-[#1E232F] hover:border-emerald-500/40 hover:bg-[#161922] transition duration-200 shadow-sm"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3 mb-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-zinc-900 border border-zinc-800 grid place-items-center shrink-0">
                            {getFileIcon(file.path)}
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-sm font-semibold text-white truncate group-hover:text-emerald-300 transition" title={file.path}>
                              {file.path.split('/').pop()}
                            </h4>
                            <span className="text-[10px] text-zinc-500 font-mono block truncate" title={file.path}>
                              {file.path}
                            </span>
                          </div>
                        </div>

                        <span className="shrink-0 px-2 py-0.5 rounded-md text-[10px] font-mono bg-zinc-900 border border-zinc-800 text-zinc-400">
                          {file.language}
                        </span>
                      </div>

                      {/* Content Excerpt */}
                      <div className="mt-3 p-2.5 rounded-xl bg-[#0B0D11] border border-[#1E232F] text-[11px] font-mono text-zinc-400 line-clamp-3 leading-relaxed overflow-hidden">
                        {file.content.slice(0, 200)}
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="mt-4 pt-3 border-t border-[#1E232F]/80 flex items-center justify-between gap-2">
                      <span className="text-[10px] text-zinc-500 font-mono">
                        {new Date(file.updatedAt).toLocaleTimeString(lang === 'ar' ? 'ar-EG' : 'en-US', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCopy(file.path, file.content)}
                          className={`p-1.5 rounded-lg transition ${
                            copiedPath === file.path
                              ? 'text-emerald-400 bg-emerald-500/20'
                              : 'text-zinc-400 hover:text-white hover:bg-white/[.06]'
                          }`}
                          title={lang === 'ar' ? 'نسخ المحتوى' : 'Copy content'}
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => onOpenFileInStudio(file.path)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-400 border border-emerald-500/30 transition"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'فتح في الاستوديو' : 'Open in Studio'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </main>
    </div>
  );
}
