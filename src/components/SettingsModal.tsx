'use client';

import React, { useEffect, useRef, useState } from 'react';
import { X, KeyRound, Check, ShieldAlert } from 'lucide-react';
import { ApiSettings, Language } from '@/types/arena';
import { trapDialogFocus } from '@/lib/focusTrap';
import PurgeDataSection from '@/components/PurgeDataSection';
import MfaSecuritySection from '@/components/MfaSecuritySection';

interface SettingsModalProps {
  open: boolean;
  account?: string;
  lang: Language;
  settings: ApiSettings;
  onSave: (next: ApiSettings) => void;
  onVerifiedPurge: () => void;
  onClose: () => void;
}

export default function SettingsModal(props: SettingsModalProps) {
  if (!props.open) return null;
  // Remounting on open initializes `draft` from latest `settings` without
  // calling setState inside an effect (React 19 state-reset idiom).
  return <SettingsDialog {...props} />;
}

function SettingsDialog({
  account,
  lang,
  settings,
  onSave,
  onVerifiedPurge,
  onClose,
}: SettingsModalProps) {
  const [draft, setDraft] = useState<ApiSettings>(settings);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => trapDialogFocus(dialogRef.current, e, onClose);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previousFocusRef.current?.focus?.();
    };
  }, [onClose]);

  const needsKeyInput = draft.provider !== 'builtin' && draft.provider !== 'auto';
  const hasCustomConnection = Boolean(draft.apiKey.trim() || draft.baseUrl.trim());

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={lang === 'ar' ? 'إعدادات محرك الذكاء الاصطناعي' : 'AI Provider Settings'}
        tabIndex={-1}
        className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-lg border border-zinc-200 bg-white text-zinc-900 shadow-2xl focus:outline-none dark:border-brand-silver-800 dark:bg-[#111114] dark:text-zinc-100"
      >
        <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-5 h-5 text-brand-red-500" />
            <h2 className="text-base font-bold">
              {lang === 'ar' ? 'إعدادات محرك الذكاء الاصطناعي' : 'AI Provider Settings'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
            className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSave({
              ...draft,
              baseUrl: draft.baseUrl.trim(),
              customModel: draft.customModel.trim(),
              apiKey: draft.apiKey.trim(),
            });
            onClose();
          }}
          className="p-6 space-y-4 text-xs"
        >
          <div>
            <label htmlFor="settings-provider" className="block font-semibold mb-1.5">
              {lang === 'ar' ? 'مزود الذكاء الاصطناعي' : 'Execution Provider'}
            </label>
            <select
              id="settings-provider"
              value={draft.provider}
              onChange={(e) =>
                setDraft({ ...draft, provider: e.target.value as ApiSettings['provider'] })
              }
              className="w-full px-3 py-2.5 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:outline-none focus:border-brand-red-500"
            >
              <option value="auto">
                {lang === 'ar'
                  ? 'تلقائي 2027 (موصى به — يستخدم مفاتيح الخادم المهيأة أو مفتاحك الشخصي)'
                  : 'Auto 2027 (Recommended — uses configured server keys or your personal key)'}
              </option>
              <option value="gemini">Google Gemini API (gemini-3.6-flash · GEMINI_API_KEY)</option>
              <option value="openai">OpenAI API (gpt-6-luna · OPENAI_API_KEY)</option>
              <option value="openrouter">OpenRouter API (Claude 4.6 / 5.5 · GPT-6 · Gemini 3.6)</option>
              <option value="builtin">
                {lang === 'ar'
                  ? 'المحرك التجريبي المدمج (محاكاة قوالب فقط — بدون اتصال حقيقي)'
                  : 'Built-in Demo Engine (Simulated templates only — no live AI)'}
              </option>
            </select>
          </div>

          {draft.provider === 'builtin' && hasCustomConnection && (
            <p>{lang === 'ar' ? 'توجد إعدادات اتصال مخصصة؛ اختر مزودًا آخر لعرضها.' : 'Custom connection settings are present; select another provider to view them.'}</p>
          )}
          {draft.provider !== 'builtin' && (
            <>
              <div className="flex items-start gap-2 px-3 py-2.5 rounded-md bg-amber-500/10 border border-amber-500/25 text-amber-600 dark:text-amber-400 leading-relaxed">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{lang === 'ar'
                  ? 'يمكن استخدام مفاتيح الخادم المهيأة دون إدخال مفتاح شخصي.'
                  : 'Configured server keys can be used without entering a personal key.'}</span>
              </div>
              <details className="rounded-md border border-zinc-200 p-3 dark:border-zinc-800">
                <summary className="cursor-pointer font-semibold">
                  {lang === 'ar' ? 'تفاصيل متقدمة' : 'Advanced details'}
                  {hasCustomConnection && <span className="ms-2 font-normal">{lang === 'ar' ? '· توجد إعدادات اتصال مخصصة' : '· Custom connection settings present'}</span>}
                </summary>
                <div className="mt-3 space-y-4">
                  <p className="leading-relaxed text-zinc-600 dark:text-zinc-400">
                    {lang === 'ar'
                      ? 'اترك المفتاح فارغًا لاستخدام مفاتيح الخادم المهيأة. المفتاح الشخصي يبقى في الذاكرة فقط حتى إعادة التحميل أو الخروج، ويُرسل للخادم وقت التنفيذ. عنوان baseUrl مخصص يتطلب مفتاحك الخاص وHTTPS عاماً.'
                      : 'Leave the key blank to use configured server keys. A personal key stays in memory until reload or sign-out and is sent to the server at execution time. A custom baseUrl requires your own key and public HTTPS.'}
                  </p>
              <div>
                <label htmlFor="settings-apikey" className="block font-semibold mb-1.5">
                  {lang === 'ar'
                    ? needsKeyInput
                      ? 'API Key (اتركه فارغاً لاستخدام مفتاح الخادم)'
                      : 'API Key شخصي (اختياري)'
                    : needsKeyInput
                    ? 'API Key (leave blank to use server env key)'
                    : 'Personal API Key (optional)'}
                </label>
                <input
                  id="settings-apikey"
                  type="password"
                  dir="ltr"
                  autoComplete="off"
                  value={draft.apiKey}
                  onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                  placeholder="sk-..."
                  className="w-full px-3 py-2 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono focus:outline-none focus:border-brand-red-500"
                />
              </div>

              {draft.provider === 'auto' && draft.baseUrl.trim() && (
                <p className="text-zinc-600 dark:text-zinc-400">
                  {lang === 'ar' ? 'يوجد عنوان مخصص؛ اختر مزودًا معينًا لعرضه أو تعديله.' : 'A custom address is present; select a specific provider to view or edit it.'}
                </p>
              )}
              {needsKeyInput && (
                <div>
                  <label htmlFor="settings-baseurl" className="block font-semibold mb-1.5">
                    {lang === 'ar' ? 'Base URL مخصص (اختياري · متوافق مع OpenAI)' : 'Custom Base URL (optional · OpenAI-compatible)'}
                  </label>
                  <input
                    id="settings-baseurl"
                    type="url"
                    dir="ltr"
                    value={draft.baseUrl}
                    onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                    placeholder="https://openrouter.ai/api/v1"
                    className="w-full px-3 py-2 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono focus:outline-none focus:border-brand-red-500"
                  />
                </div>
              )}

                </div>
              </details>

              <div>
                <label htmlFor="settings-model" className="block font-semibold mb-1.5">
                  {lang === 'ar' ? 'معرّف نموذج مخصص (تجاوز متقدم)' : 'Custom Model ID (advanced override)'}
                </label>
                <input
                  id="settings-model"
                  type="text"
                  dir="ltr"
                  value={draft.customModel}
                  onChange={(e) => setDraft({ ...draft, customModel: e.target.value })}
                  placeholder="gpt-6-luna / gemini-3.6-flash / anthropic/claude-sonnet-4-6"
                  className="w-full px-3 py-2 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono focus:outline-none focus:border-brand-red-500"
                />
              </div>

              {/*
                ضوابط التوليد: اختيارية بالكامل. الحقل الفارغ يعني «اترك الافتراضي»،
                فلا يتغيّر جسم الطلب عند عدم الاستخدام. الحدود تُقصّ على الخادم أيضاً.
              */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="settings-temperature" className="block font-semibold mb-1.5">
                    {lang === 'ar' ? 'الحرارة (temperature)' : 'Temperature'}
                  </label>
                  <input
                    id="settings-temperature"
                    type="number"
                    min={0}
                    max={1.5}
                    step={0.1}
                    dir="ltr"
                    value={draft.temperature ?? ''}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        temperature: e.target.value === '' ? undefined : Number(e.target.value),
                      })
                    }
                    placeholder={lang === 'ar' ? 'افتراضي 0.4' : 'default 0.4'}
                    className="w-full px-3 py-2 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono focus:outline-none focus:border-brand-red-500"
                  />
                </div>
                <div>
                  <label htmlFor="settings-topp" className="block font-semibold mb-1.5">
                    {lang === 'ar' ? 'top_p' : 'top_p'}
                  </label>
                  <input
                    id="settings-topp"
                    type="number"
                    min={0.01}
                    max={1}
                    step={0.05}
                    dir="ltr"
                    value={draft.topP ?? ''}
                    onChange={(e) =>
                      setDraft({ ...draft, topP: e.target.value === '' ? undefined : Number(e.target.value) })
                    }
                    placeholder={lang === 'ar' ? 'افتراضي المزوّد' : 'provider default'}
                    className="w-full px-3 py-2 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono focus:outline-none focus:border-brand-red-500"
                  />
                </div>
                <div>
                  <label htmlFor="settings-seed" className="block font-semibold mb-1.5">
                    {lang === 'ar' ? 'بذرة (seed) — لإعادة الإنتاج' : 'Seed — reproducible output'}
                  </label>
                  <input
                    id="settings-seed"
                    type="number"
                    min={0}
                    max={2147483647}
                    step={1}
                    dir="ltr"
                    value={draft.seed ?? ''}
                    onChange={(e) =>
                      setDraft({ ...draft, seed: e.target.value === '' ? undefined : Number(e.target.value) })
                    }
                    placeholder={lang === 'ar' ? 'اتركه فارغاً لعشوائية المزوّد' : 'empty = provider default'}
                    className="w-full px-3 py-2 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono focus:outline-none focus:border-brand-red-500"
                  />
                </div>
              </div>
            </>
          )}
        </form>
        <MfaSecuritySection lang={lang} />
        <div className="px-6">
          {account && <OwnerUsage account={account} lang={lang} />}
          <PurgeDataSection lang={lang} onVerifiedPurge={onVerifiedPurge} />
        </div>
        <div className="px-6 pb-5 pt-1 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-md bg-zinc-100 dark:bg-zinc-800 text-xs font-semibold"
          >
            {lang === 'ar' ? 'إلغاء' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => {
              onSave({
                ...draft,
                baseUrl: draft.baseUrl.trim(),
                customModel: draft.customModel.trim(),
                apiKey: draft.apiKey.trim(),
                temperature:
                  typeof draft.temperature === 'number' && Number.isFinite(draft.temperature)
                    ? draft.temperature
                    : undefined,
                topP: typeof draft.topP === 'number' && Number.isFinite(draft.topP) ? draft.topP : undefined,
                seed:
                  typeof draft.seed === 'number' && Number.isFinite(draft.seed)
                    ? Math.floor(draft.seed)
                    : undefined,
              });
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-brand-red-500 hover:bg-brand-red-400 text-white text-xs font-semibold"
          >
            <Check className="w-4 h-4" />
            <span>{lang === 'ar' ? 'حفظ الإعدادات' : 'Save Settings'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}


interface TenantReport {
  project: 'approved' | 'unapproved' | 'mismatch';
  rollout: 'off' | 'blocked' | 'pilot' | 'invalid-list';
  workspaceRead: 'ok' | 'not-approved' | 'unconfigured' | 'denied' | 'error';
  resources: {
    paused: boolean; enabled: boolean; unavailable?: boolean;
    today?: number; thisMonth?: number; dayLimit: number; monthLimit: number; accountLimit: number;
  };
}

// The server decides admin membership. Do not fetch other users' records.
function OwnerUsage({ account, lang }: { account: string; lang: Language }) {
  const [report, setReport] = useState<TenantReport>();
  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/health?deep=true', {
      cache: 'no-store', signal: controller.signal, headers: { 'x-expected-user': account },
    }).then(r => r.ok ? r.json() : null).then(data => {
      if (data?.deep && data.tenant?.resources && !controller.signal.aborted) setReport(data.tenant);
    }).catch(() => {});
    return () => controller.abort();
  }, [account]);
  if (!report) return null;
  const ar = lang === 'ar';
  const usage = report.resources;
  const state = usage.paused ? (ar ? 'متوقف' : 'Paused') : !usage.enabled ? (ar ? 'الحدود غير مفعّلة' : 'Limits off') :
    usage.unavailable || !usage.accountLimit || !usage.monthLimit || !usage.dayLimit ? (ar ? 'الحدود غير جاهزة' : 'Limits unavailable') : (ar ? 'مفعّل' : 'Active');
  return (
    <section className="mb-4 rounded-xl border border-zinc-500/30 p-4 text-xs leading-6">
      <h3 className="font-bold">{ar ? 'لوحة المالك · وحدات الوكيل' : 'Owner · agent units'}</h3>
      <p>{ar ? 'المشروع' : 'Project'}: {report.project} · {ar ? 'التجهيز التلقائي' : 'Provisioning'}: {ar ? ({ off: 'متوقف', blocked: 'محظور', pilot: 'حسابات محددة', 'invalid-list': 'قائمة غير صالحة' })[report.rollout] : report.rollout}</p>
      <p>{ar ? 'قراءة جدول الجلسات' : 'Session table read'}: {ar ? ({ ok: 'نجحت', 'not-approved': 'لم يُعتمد المشروع', unconfigured: 'غير مهيأة', denied: 'رُفضت', error: 'تعذّر التحقق' })[report.workspaceRead] : report.workspaceRead}</p>
      <p>{ar ? 'حالة التنفيذ' : 'Execution'}: {state}</p>
      {usage.enabled && <dl className="grid grid-cols-2 gap-x-3 tabular-nums">
        <dt>{ar ? 'المنصة اليوم' : 'Today'}</dt><dd dir="ltr">{usage.today ?? '—'} / {usage.dayLimit}</dd>
        <dt>{ar ? 'المنصة هذا الشهر' : 'This month'}</dt><dd dir="ltr">{usage.thisMonth ?? '—'} / {usage.monthLimit}</dd>
        <dt>{ar ? 'حد الحساب اليومي' : 'Daily per account'}</dt><dd>{usage.accountLimit}</dd>
      </dl>}
      <p className="text-zinc-500">{ar ? 'وحدات طلبات بتوقيت UTC وليست فاتورة مالية.' : 'UTC request units, not a monetary bill.'}</p>
    </section>
  );
}
