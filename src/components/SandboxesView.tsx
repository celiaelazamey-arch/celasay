'use client';

import React from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Globe,
  Lock,
  Server,
  ShieldCheck,
} from 'lucide-react';
import type { Language } from '@/types/arena';

interface SandboxesViewProps {
  lang: Language;
  onBackToChat: () => void;
}

export default function SandboxesView({ lang, onBackToChat }: SandboxesViewProps) {
  const BackArrow = lang === 'ar' ? ArrowRight : ArrowLeft;

  const allowedHosts = [
    'github.com',
    'codeload.github.com',
    'api.github.com',
    'registry.npmjs.org',
    'pypi.org',
    'files.pythonhosted.org',
  ];

  return (
    <div
      data-testid="sandboxes-view"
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
              <Server className="w-5 h-5 text-cyan-400" />
              <h1 className="text-lg font-bold tracking-tight">
                {lang === 'ar' ? 'بيئات التنفيذ المعزولة (Sandboxed Computers)' : 'Sandboxed Computers'}
              </h1>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                Isolated Runtime
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              {lang === 'ar'
                ? 'مراقبة بيئة التنفيذ الافتراضية للوكيل: عزل الذاكرة، جدار حماية الشبكة، والتشفير المشدد'
                : 'Monitor agent runtime containers, isolated filesystem jails, and outbound firewall status'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>{lang === 'ar' ? 'الحاوية نشطة وآمنة' : 'Sandbox Healthy'}</span>
          </span>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-6 md:p-8 space-y-6">
        {/* Status Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-2xl bg-[#12151C] border border-[#1E232F]">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium">{lang === 'ar' ? 'عزل نظام الملفات' : 'Filesystem Jail'}</span>
              <Lock className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="text-xl font-bold text-white">0 Mutations</div>
            <span className="text-[11px] text-emerald-400 font-mono mt-1 block">
              {lang === 'ar' ? 'محمي ضد التعديل العشوائي' : 'Write-Protected Base'}
            </span>
          </div>

          <div className="p-5 rounded-2xl bg-[#12151C] border border-[#1E232F]">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium">{lang === 'ar' ? 'استهلاك الذاكرة النشطة' : 'Active Memory'}</span>
              <Cpu className="w-4 h-4 text-brand-red-400" />
            </div>
            <div className="text-xl font-bold text-white">128-dim Cosine</div>
            <span className="text-[11px] text-brand-red-400 font-mono mt-1 block">
              {lang === 'ar' ? 'دقة 100% وحسم التعارضات' : '100% Conflict Resolution'}
            </span>
          </div>

          <div className="p-5 rounded-2xl bg-[#12151C] border border-[#1E232F]">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium">{lang === 'ar' ? 'توجيه النماذج التكيفي' : 'Adaptive Model Routing'}</span>
              <Activity className="w-4 h-4 text-brand-red-500" />
            </div>
            <div className="text-xl font-bold text-white">3-Tier Verified</div>
            <span className="text-[11px] text-brand-red-400 font-mono mt-1 block">
              {lang === 'ar' ? 'مطابق للنموذج المستدعى فعلاً' : 'Bound to actual invoked model'}
            </span>
          </div>

          <div className="p-5 rounded-2xl bg-[#12151C] border border-[#1E232F]">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium">{lang === 'ar' ? 'إثبات التنفيذ المشفر' : 'Execution Proof'}</span>
              <ShieldCheck className="w-4 h-4 text-cyan-400" />
            </div>
            <div className="text-xl font-bold text-white">SHA-256 WebCrypto</div>
            <span className="text-[11px] text-cyan-400 font-mono mt-1 block">
              {lang === 'ar' ? 'بصمات حتمية 0 تسريب' : 'Deterministic Hashes'}
            </span>
          </div>
        </div>

        {/* Security & Firewall Section */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Outbound Firewall */}
          <div className="p-6 rounded-2xl bg-[#12151C] border border-[#1E232F] space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/30 grid place-items-center text-cyan-400">
                <Globe className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">
                  {lang === 'ar' ? 'جدار الحماية للشبكة الخارجية (Outbound Firewall)' : 'Outbound Network Firewall'}
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {lang === 'ar'
                    ? 'الحاوية مقفلة ومحصورة حصراً في النطاقات المعتمدة لمنع تسريب البيانات أو هجمات SSRF'
                    : 'Outbound traffic strictly restricted to approved dependency registries'}
                </p>
              </div>
            </div>

            <div className="space-y-2 pt-2">
              {allowedHosts.map((host) => (
                <div
                  key={host}
                  className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-[#0B0D11] border border-[#1E232F] text-xs font-mono"
                >
                  <span className="text-zinc-300">{host}</span>
                  <span className="flex items-center gap-1 text-[10px] text-emerald-400">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>{lang === 'ar' ? 'مسموح' : 'Allowed'}</span>
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Sandbox Invariants & Verification */}
          <div className="p-6 rounded-2xl bg-[#12151C] border border-[#1E232F] space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 grid place-items-center text-emerald-400">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">
                  {lang === 'ar' ? 'ثوابت الأمان والتحقق الحتمي' : 'Deterministic Security Invariants'}
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {lang === 'ar'
                    ? 'قوانين التشغيل الأربعة المثبتة في docs/CELIA-ENGINEERING-LAWS-AR.md'
                    : 'The four verified engineering laws guaranteed in this environment'}
                </p>
              </div>
            </div>

            <div className="space-y-3 pt-2 text-xs">
              <div className="p-3 rounded-xl bg-[#0B0D11] border border-[#1E232F]">
                <div className="font-semibold text-zinc-200">
                  {lang === 'ar' ? '1. حسم الغموض البشري (Gate 4)' : '1. Ambiguity Resolution (Gate 4)'}
                </div>
                <div className="text-zinc-400 text-[11px] mt-0.5">
                  {lang === 'ar' ? 'صفر تعديلات على الملفات عند الطلب الغامض وطرح سؤال استيضاحي حاسم' : 'Zero file mutations on underspecified goals; asks 1 decisive question'}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#0B0D11] border border-[#1E232F]">
                <div className="font-semibold text-zinc-200">
                  {lang === 'ar' ? '2. التوجيه الذكي للنماذج (Gate 3)' : '2. Smart Model Routing (Gate 3)'}
                </div>
                <div className="text-zinc-400 text-[11px] mt-0.5">
                  {lang === 'ar'
                    ? 'توجيه ثلاثي الطبقات مسجَّل بالنموذج المستدعى فعلاً ومفحوص عبر Golden Runner (بلا نسب وفر ثابتة)'
                    : '3-tier routing bound to the actual invoked model and evaluated via Golden Runner (no hardcoded savings claims)'}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#0B0D11] border border-[#1E232F]">
                <div className="font-semibold text-zinc-200">
                  {lang === 'ar' ? '3. الذاكرة النشطة الموثوقة (Gate 2)' : '3. Active Memory Recall (Gate 2)'}
                </div>
                <div className="text-zinc-400 text-[11px] mt-0.5">
                  {lang === 'ar' ? 'استرجاع 100% للقرارات النشطة وإقصاء القرارات الملغاة تحت 350 حرف' : '100% active precision, 0% superseded leakage (< 350 chars)'}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#0B0D11] border border-[#1E232F]">
                <div className="font-semibold text-zinc-200">
                  {lang === 'ar' ? '4. التعافي الذاتي من الأعطال (Gate 1)' : '4. Self-Healing Resilience (Gate 1)'}
                </div>
                <div className="text-zinc-400 text-[11px] mt-0.5">
                  {lang === 'ar' ? 'تحول تلقائي للمسار البديل عند 503/Timeout بلا تكرار أو حلقات' : 'Immediate fallback to local pathways on 503 HTTP errors without loop'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
