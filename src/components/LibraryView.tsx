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

export default function LibraryView({
  lang,
  files,
  onOpenFileInStudio,
  onBackToChat,
}: LibraryViewProps) {
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const currentFiles = files;

  const filteredFiles = useMemo(() => {
    return currentFiles.filter((f) => {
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
  }, [currentFiles, filter, searchQuery]);

  const orderedFiles = useMemo(
    () => filteredFiles.toSorted((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    [filteredFiles]
  );

  const handleCopy = (path: string, content: string) => {
    if (!navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(content).then(() => {
      setCopiedPath(path);
      window.setTimeout(() => setCopiedPath(null), 2000);
    }).catch(() => setCopiedPath(null));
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
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[#1E232F] bg-[#0B0D11]/95 px-4 py-3 backdrop-blur-md sm:px-6 sm:py-4">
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
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              {lang === 'ar'
                ? 'ملفات مساحة العمل الحالية — ابحث، انسخ المحتوى، أو افتح الملف في الاستوديو.'
                : 'Files in the current workspace. Search, copy content, or open a file in the studio.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-zinc-400 font-mono">
          <span>{filteredFiles.length} {lang === 'ar' ? 'ملف ومخرج' : 'artifacts'}</span>
        </div>
      </header>

      {/* Main Container */}
      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col space-y-6 p-4 sm:p-6 md:p-8">
        {/* Filters & Search */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
          <div role="group" aria-label={lang === 'ar' ? 'تصفية الملفات حسب النوع' : 'Filter files by type'} className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#1E232F] bg-[#12151C] p-1">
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
                aria-pressed={filter === f.id}
                className={`min-h-9 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  filter === f.id
                    ? 'bg-emerald-600 text-white shadow-sm font-semibold'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {lang === 'ar' ? f.labelAr : f.labelEn}
              </button>
            ))}
          </div>

          <label className="relative min-w-0 flex-1 sm:min-w-[240px] sm:flex-initial">
            <span className="sr-only">{lang === 'ar' ? 'بحث في ملفات مساحة العمل' : 'Search workspace files'}</span>
            <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={lang === 'ar' ? 'بحث في ملفات المكتبة...' : 'Search files & artifacts...'}
              aria-label={lang === 'ar' ? 'بحث في ملفات مساحة العمل' : 'Search workspace files'}
              className="w-full ps-9 pe-4 py-2 rounded-xl bg-[#12151C] border border-[#1E232F] text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-emerald-500/50 transition"
            />
          </label>
        </div>

        {filteredFiles.length === 0 && (
          <section role="status" className="rounded-2xl border border-dashed border-zinc-700 px-5 py-12 text-center">
            <FolderOpen className="mx-auto h-8 w-8 text-zinc-500" aria-hidden="true" />
            <h2 className="mt-3 text-sm font-semibold text-zinc-200">
              {files.length === 0
                ? lang === 'ar' ? 'مكتبتك فارغة حاليًا' : 'Your library is empty'
                : lang === 'ar' ? 'لا توجد ملفات تطابق البحث' : 'No files match your search'}
            </h2>
            <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-zinc-500">
              {files.length === 0
                ? lang === 'ar' ? 'ستظهر هنا ملفات مساحة العمل الحالية عند إنشائها. لا نعرض ملفات تجريبية.' : 'Files will appear here when they are created in the current workspace. No sample files are shown.'
                : lang === 'ar' ? 'جرّب كلمة أخرى أو امسح عوامل التصفية.' : 'Try another search or clear the filters.'}
            </p>
            {files.length === 0 ? (
              <button type="button" onClick={onBackToChat} className="mt-4 min-h-10 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-600">
                {lang === 'ar' ? 'العودة إلى المحادثة' : 'Back to chat'}
              </button>
            ) : (
              <button type="button" onClick={() => { setSearchQuery(''); setFilter('all'); }} className="mt-4 min-h-10 rounded-lg border border-zinc-700 px-4 py-2 text-xs font-semibold text-zinc-200 transition hover:bg-white/[.06]">
                {lang === 'ar' ? 'مسح البحث والتصفية' : 'Clear search and filters'}
              </button>
            )}
          </section>
        )}

        {orderedFiles.length > 0 && (
          <section aria-labelledby="library-files-heading" className="space-y-3">
            <div className="flex items-center gap-2">
              <h2 id="library-files-heading" className="text-xs font-bold text-zinc-300">
                {lang === 'ar' ? 'ملفات مساحة العمل' : 'Workspace files'}
              </h2>
              <span className="text-[10px] text-zinc-500">({orderedFiles.length})</span>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {orderedFiles.map((file) => (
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
                          aria-label={lang === 'ar' ? `نسخ محتوى ${file.path}` : `Copy contents of ${file.path}`}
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
        )}
      </main>
    </div>
  );
}
