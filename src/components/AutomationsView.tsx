'use client';

import React, { useState } from 'react';
import MorningDigest from '@/components/MorningDigest';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Calendar,
  CheckCircle2,
  Clock,
  Play,
  Plus,
  Power,
  Sparkles,
  Workflow,
  Zap,
} from 'lucide-react';
import type { Language } from '@/types/arena';

interface AutomationsViewProps {
  lang: Language;
  onBackToChat: () => void;
  onRunAutomationInChat?: (prompt: string) => void;
}

interface AutomationItem {
  id: string;
  titleAr: string;
  titleEn: string;
  type: 'schedule' | 'trigger' | 'natural_language';
  scheduleDescAr: string;
  scheduleDescEn: string;
  active: boolean;
  prompt: string;
  /**
   * `demo` = بذرة تصميمية، لا سجلّ تشغيل خلفها.
   *
   * كانت هذه البطاقات تحمل عدّاد تشغيل (14) وسطر «آخر تشغيل: اليوم، 09:00 ص» —
   * أرقام مكتوبة بخط اليد تصف تشغيلات **لم تحدث قط**: لا جدول، ولا مهمة، ولا
   * مصدر بيانات. وهو نفس صنف العطل الذي أوقفه فحص بصمة Drive: واجهة تُخبر
   * بثقة عن شيء لا تعرفه. زرّ «تشغيل الآن» حقيقي (يمرّر النص إلى المحادثة)،
   * ولذلك يبقى — وما يُزاد عليه ادعاءً يُحذف.
   */
  demo: true | false;
}

export default function AutomationsView({
  lang,
  onBackToChat,
  onRunAutomationInChat,
}: AutomationsViewProps) {
  const [automations, setAutomations] = useState<AutomationItem[]>([
    {
      id: 'auto-1',
      titleAr: 'تقرير الصباح وتلخيص الالتزامات اليومية',
      titleEn: 'Daily Morning Commit & Task Digest',
      type: 'schedule',
      scheduleDescAr: 'يومياً عند الساعة 09:00 صباحاً',
      scheduleDescEn: 'Every day at 09:00 AM',
      active: true,
      prompt: 'استرجع آخر التغييرات من GitHub وأعد ملخصاً تنفيذياً بالمهام المكتملة في ملف daily-summary.md',
      demo: true,
    },
    {
      id: 'auto-2',
      titleAr: 'مزامنة ملفات العروض ومستندات العمل فورياً',
      titleEn: 'Sync Work Presentations on Update',
      type: 'trigger',
      scheduleDescAr: 'مشغّل: عند تحديث أي ملف في Google Drive',
      scheduleDescEn: 'Trigger: on Google Drive file change',
      active: true,
      prompt: 'افحص مجلد العروض التقديمية في Google Drive وحدث الفهرس المرجعي للمستندات',
      demo: true,
    },
    {
      id: 'auto-3',
      titleAr: 'تدقيق الأمان وفحص الروابط الخارجية أسبوعياً',
      titleEn: 'Weekly Security & SSRF Audit',
      type: 'natural_language',
      scheduleDescAr: 'أسبوعياً: كل يوم أحد',
      scheduleDescEn: 'Weekly: Every Sunday',
      active: false,
      prompt: 'شغّل فحص الأمان الشامل للتأكد من عدم وجود مسارات مكشوفة أو مفاتيح سرية غير مشفرة',
      demo: true,
    },
  ]);

  const [creatingType, setCreatingType] = useState<'schedule' | 'trigger' | 'natural_language' | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newPrompt, setNewPrompt] = useState('');

  const toggleAutomation = (id: string) => {
    setAutomations((prev) =>
      prev.map((a) => (a.id === id ? { ...a, active: !a.active } : a))
    );
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newPrompt.trim() || !creatingType) return;

    const newItem: AutomationItem = {
      id: `auto-${Date.now()}`,
      titleAr: newTitle.trim(),
      titleEn: newTitle.trim(),
      type: creatingType,
      scheduleDescAr: creatingType === 'schedule' ? 'يومياً' : creatingType === 'trigger' ? 'عند حدوث حدث' : 'حسب الطلب التلقائي',
      scheduleDescEn: creatingType === 'schedule' ? 'Daily' : creatingType === 'trigger' ? 'On event' : 'On-demand natural flow',
      active: true,
      prompt: newPrompt.trim(),
      demo: false,
    };

    setAutomations((prev) => [newItem, ...prev]);
    setCreatingType(null);
    setNewTitle('');
    setNewPrompt('');
  };

  const BackArrow = lang === 'ar' ? ArrowRight : ArrowLeft;

  return (
    <div
      data-testid="automations-view"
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
              <Workflow className="w-5 h-5 text-brand-red-500" />
              <h1 className="text-lg font-bold tracking-tight">
                {lang === 'ar' ? 'قوالب الأتمتة' : 'Automation templates'}
              </h1>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/10 text-amber-300 border border-amber-500/20">
                {lang === 'ar' ? 'قوالب محلية' : 'Local templates'}
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              {lang === 'ar'
                ? 'أنشئ مسودات للمهام. الجدولة والمشغّلات غير مفعّلة هنا؛ التشغيل المتاح يرسل الطلب يدويًا إلى المحادثة.'
                : 'Create task drafts. Scheduling and event triggers are not active here; manual start sends the prompt to chat.'}
            </p>
          </div>
        </div>

        <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-semibold">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'التشغيل يدوي فقط' : 'Manual start only'}</span>
        </span>
      </header>

      {/* Main Container */}
      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col space-y-8 p-4 sm:p-6 md:p-8">
        {/* 3 Prominent Manus-style Cards */}
        <section aria-labelledby="automation-paths-heading">
          <h2 id="automation-paths-heading" className="text-sm font-bold text-zinc-300 mb-4">
            {lang === 'ar' ? 'أنشئ مسودة محلية:' : 'Create a local draft:'}
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {/* 1. Schedule */}
            <button
              type="button"
              onClick={() => setCreatingType('schedule')}
              className="group cursor-pointer p-6 rounded-2xl bg-[#12151C] border border-[#1E232F] text-start hover:border-brand-red-500/50 hover:bg-[#161922] transition duration-200 flex flex-col justify-between"
            >
              <div>
                <div className="w-12 h-12 rounded-2xl bg-brand-red-500/10 border border-brand-red-500/30 grid place-items-center mb-4 text-brand-red-500 group-hover:scale-105 transition">
                  <Calendar className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-white group-hover:text-brand-red-400 transition">
                  {lang === 'ar' ? 'جدولة زمنية (Schedule)' : 'Time-based Schedule'}
                </h3>
                <p className="text-xs text-zinc-400 mt-2 leading-relaxed">
                  {lang === 'ar'
                    ? 'اكتب وصفًا وموعدًا مقترحًا في مسودة محلية. لن تُنشأ جدولة فعلية أو تشغيل تلقائي.'
                    : 'Draft a proposed schedule locally. No recurring job or automatic run will be created.'}
                </p>
              </div>
              <div className="mt-6 flex items-center justify-between text-xs font-semibold text-brand-red-400">
                <span>{lang === 'ar' ? 'إنشاء جدولة جديدة +' : '+ New Schedule'}</span>
                <Clock className="w-4 h-4" />
              </div>
            </button>

            {/* 2. Trigger */}
            <button
              type="button"
              onClick={() => setCreatingType('trigger')}
              className="group cursor-pointer p-6 rounded-2xl bg-[#12151C] border border-[#1E232F] text-start hover:border-amber-500/50 hover:bg-[#161922] transition duration-200 flex flex-col justify-between"
            >
              <div>
                <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 grid place-items-center mb-4 text-amber-500 group-hover:scale-105 transition">
                  <Zap className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-white group-hover:text-amber-400 transition">
                  {lang === 'ar' ? 'مشغّل أحداث (Trigger)' : 'Event-based Trigger'}
                </h3>
                <p className="text-xs text-zinc-400 mt-2 leading-relaxed">
                  {lang === 'ar'
                    ? 'جهّز وصفًا لمشغّل أحداث. تكاملات الأحداث غير مفعّلة في هذه الواجهة.'
                    : 'Draft an event-trigger description. External event integrations are not active here.'}
                </p>
              </div>
              <div className="mt-6 flex items-center justify-between text-xs font-semibold text-amber-400">
                <span>{lang === 'ar' ? 'إنشاء مشغل أحداث +' : '+ New Trigger'}</span>
                <Zap className="w-4 h-4" />
              </div>
            </button>

            {/* 3. Natural Language */}
            <button
              type="button"
              onClick={() => setCreatingType('natural_language')}
              className="group cursor-pointer p-6 rounded-2xl bg-[#12151C] border border-[#1E232F] text-start hover:border-brand-red-500/50 hover:bg-[#161922] transition duration-200 flex flex-col justify-between"
            >
              <div>
                <div className="w-12 h-12 rounded-2xl bg-brand-red-500/10 border border-brand-red-500/30 grid place-items-center mb-4 text-brand-red-400 group-hover:scale-105 transition">
                  <Bot className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-white group-hover:text-brand-red-300 transition">
                  {lang === 'ar' ? 'أتمتة ذكية متقدمة' : 'Advanced Natural Automation'}
                </h3>
                <p className="text-xs text-zinc-400 mt-2 leading-relaxed">
                  {lang === 'ar'
                    ? 'اكتب طلبًا ليُحفظ كمسودة محلية، ثم أرسله يدويًا إلى المحادثة عند رغبتك.'
                    : 'Save a local prompt draft, then choose to send it to chat manually.'}
                </p>
              </div>
              <div className="mt-6 flex items-center justify-between text-xs font-semibold text-brand-red-400">
                <span>{lang === 'ar' ? 'أتمتة باللغة الطبيعية +' : '+ Create via Prompt'}</span>
                <Sparkles className="w-4 h-4" />
              </div>
            </button>
          </div>
        </section>

        {/* Local-only draft form */}
        {creatingType && (
          <div className="p-6 rounded-2xl bg-[#151922] border border-brand-red-500/40 shadow-xl space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-brand-red-400" />
                <span>
                  {creatingType === 'schedule'
                    ? lang === 'ar' ? 'إضافة مهمة مجدولة جديدة' : 'Add New Scheduled Task'
                    : creatingType === 'trigger'
                    ? lang === 'ar' ? 'إضافة مشغّل أحداث جديد' : 'Add New Event Trigger'
                    : lang === 'ar' ? 'إنشاء أتمتة ذكية باللغة الطبيعية' : 'Create Natural Language Automation'}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => setCreatingType(null)}
                className="text-xs text-zinc-400 hover:text-white"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-3">
              <div>
                <label className="text-xs text-zinc-400 block mb-1">
                  {lang === 'ar' ? 'عنوان الأتمتة' : 'Automation Title'}
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder={lang === 'ar' ? 'مثال: مزامنة يومية لملفات المشروع' : 'e.g., Daily repository health review'}
                  className="w-full px-3.5 py-2 rounded-xl bg-[#0B0D11] border border-[#1E232F] text-xs text-white placeholder-zinc-600 outline-none focus:border-brand-red-500"
                />
              </div>

              <div>
                <label className="text-xs text-zinc-400 block mb-1">
                  {lang === 'ar' ? 'أمر الوكيل المطلوب تنفيذه' : 'Agent Prompt / Directive'}
                </label>
                <textarea
                  required
                  rows={3}
                  value={newPrompt}
                  onChange={(e) => setNewPrompt(e.target.value)}
                  placeholder={lang === 'ar' ? 'اكتب ما تود أن ينفذه الوكيل تلقائياً...' : 'Describe what the agent should execute...'}
                  className="w-full px-3.5 py-2 rounded-xl bg-[#0B0D11] border border-[#1E232F] text-xs text-white placeholder-zinc-600 outline-none focus:border-brand-red-500 resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreatingType(null)}
                  className="px-4 py-2 rounded-xl text-xs text-zinc-400 hover:bg-white/[.05]"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-brand-red-500 hover:bg-brand-red-400 text-white shadow-lg transition"
                >
                  {lang === 'ar' ? 'حفظ الأتمتة' : 'Save Automation'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* الملخص الصباحي: الميزة الوحيدة هنا التي تقرأ بيانات حقيقية الآن */}
        <MorningDigest lang={lang} />

        {/* Existing Automations List */}
        <section aria-labelledby="active-automations-heading" className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 id="active-automations-heading" className="text-sm font-bold text-zinc-300 uppercase tracking-wider">
              {lang === 'ar' ? 'المسودات المحلية:' : 'Local drafts:'}
            </h2>
            <span className="text-xs text-zinc-500">
              {automations.length} {lang === 'ar' ? 'مسودات في الذاكرة الحالية' : 'drafts in current page state'}
            </span>
          </div>

          <div className="space-y-3">
            {automations.map((a) => (
              <div
                key={a.id}
                className="p-5 rounded-2xl bg-[#12151C] border border-[#1E232F] hover:border-zinc-700 transition flex flex-col md:flex-row items-start md:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-4">
                  <div
                    className={`w-10 h-10 rounded-xl grid place-items-center shrink-0 ${
                      a.type === 'schedule'
                        ? 'bg-brand-red-500/10 text-brand-red-500 border border-brand-red-500/20'
                        : a.type === 'trigger'
                        ? 'bg-amber-500/10 text-amber-500 border border-amber-500/20'
                        : 'bg-brand-red-500/10 text-brand-red-400 border border-brand-red-500/20'
                    }`}
                  >
                    {a.type === 'schedule' ? <Clock className="w-5 h-5" /> : a.type === 'trigger' ? <Zap className="w-5 h-5" /> : <Bot className="w-5 h-5" />}
                  </div>

                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="text-sm font-semibold text-white">
                        {lang === 'ar' ? a.titleAr : a.titleEn}
                      </h4>
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-mono bg-zinc-900 border border-zinc-800 text-zinc-400">
                        {lang === 'ar' ? a.scheduleDescAr : a.scheduleDescEn}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 mt-1 max-w-2xl line-clamp-1">
                      {a.prompt}
                    </p>
                    <div className="flex items-center gap-4 mt-2 text-[11px] text-zinc-500">
                      {a.demo ? (
                        <span
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-amber-500/30 bg-amber-500/10 text-amber-400"
                          title={
                            lang === 'ar'
                              ? 'بذرة تصميمية: لا جدول تشغيل ولا سجلّ خلفها'
                              : 'Design seed: no schedule and no run history behind it'
                          }
                        >
                          {lang === 'ar' ? 'مثال · لم يُشغَّل' : 'Example · never run'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-zinc-700 bg-zinc-900 text-zinc-400">
                          {lang === 'ar' ? 'مسودة محلية · غير مجدولة' : 'Local draft · not scheduled'}
                        </span>
                      )}
                      <span>•</span>
                      <span>
                        {lang === 'ar'
                          ? 'التشغيل يدوي عبر الزرّ أدناه'
                          : 'Runs manually via the button below'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0 self-end md:self-center">
                  {onRunAutomationInChat && (
                    <button
                      type="button"
                      onClick={() => onRunAutomationInChat(a.prompt)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium transition"
                      title={lang === 'ar' ? 'إرسال نص المسودة إلى المحادثة؛ لا يشغّل جدولًا' : 'Send this draft prompt to chat; does not run a schedule'}
                    >
                      <Play className="w-3.5 h-3.5 text-emerald-400 fill-emerald-400" />
                      <span>{lang === 'ar' ? 'إرسال إلى المحادثة' : 'Send to chat'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => toggleAutomation(a.id)}
                    aria-pressed={a.active}
                    title={lang === 'ar' ? 'تبديل علامة المسودة محليًا فقط؛ لا يفعّل جدولة' : 'Toggle this local draft marker only; no schedule is activated'}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                      a.active
                        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                        : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>{a.active ? (lang === 'ar' ? 'معلّم محليًا' : 'Locally marked') : (lang === 'ar' ? 'غير معلّم' : 'Unmarked')}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
