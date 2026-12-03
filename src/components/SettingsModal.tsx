'use client';

import React, { useState } from 'react';
import { X, KeyRound, Check } from 'lucide-react';
import { ApiSettings, Language } from '@/types/arena';

interface SettingsModalProps {
  open: boolean;
  lang: Language;
  settings: ApiSettings;
  onSave: (next: ApiSettings) => void;
  onClose: () => void;
}

export default function SettingsModal({
  open,
  lang,
  settings,
  onSave,
  onClose,
}: SettingsModalProps) {
  const [draft, setDraft] = useState<ApiSettings>(settings);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12151e] text-zinc-900 dark:text-zinc-100 shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-5 h-5 text-indigo-500" />
            <h2 className="text-base font-bold">
              {lang === 'ar'
                ? 'إعدادات محرك الذكاء الاصطناعي ومفاتيح API'
                : 'AI Provider & API Key Settings'}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSave(draft);
            onClose();
          }}
          className="p-6 space-y-4 text-xs"
        >
          <div>
            <label className="block font-semibold mb-1.5">
              {lang === 'ar' ? 'مزود الذكاء الاصطناعي' : 'Execution Provider'}
            </label>
            <select
              value={draft.provider}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  provider: e.target.value as ApiSettings['provider'],
                })
              }
              className="w-full px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:outline-none"
            >
              <option value="builtin">
                {lang === 'ar'
                  ? 'المحرك المستقل المدمج (يعمل فوراً بدون مفتاح API)'
                  : 'Built-in Autonomous Sandbox Engine (Zero-Config)'}
              </option>
              <option value="openrouter">OpenRouter API (Claude / GPT / DeepSeek / Qwen)</option>
              <option value="openai">OpenAI API</option>
              <option value="gemini">Google Gemini API (OpenAI-compatible)</option>
            </select>
          </div>

          {draft.provider !== 'builtin' && (
            <>
              <div>
                <label className="block font-semibold mb-1.5">API Key</label>
                <input
                  type="password"
                  dir="ltr"
                  value={draft.apiKey}
                  onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                  placeholder="sk-..."
                  className="w-full px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1.5">
                  {lang === 'ar' ? 'اسم النموذج (اختياري)' : 'Model ID (Optional)'}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={draft.customModel}
                  onChange={(e) =>
                    setDraft({ ...draft, customModel: e.target.value })
                  }
                  placeholder="anthropic/claude-3.7-sonnet or gpt-4o"
                  className="w-full px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono"
                />
              </div>
            </>
          )}

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 font-semibold"
            >
              {lang === 'ar' ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
            >
              <Check className="w-4 h-4" />
              <span>{lang === 'ar' ? 'حفظ الإعدادات' : 'Save Settings'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
