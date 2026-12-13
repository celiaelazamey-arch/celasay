'use client';

import React, { useState } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import type { Language } from '@/types/arena';

interface MfaChallengeFormProps {
  lang: Language;
  factorId: string;
  onVerified: () => void;
  onCancel: () => void;
}

export default function MfaChallengeForm({ lang, factorId, onVerified, onCancel }: MfaChallengeFormProps) {
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/auth/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: recoveryMode ? 'recovery-verify' : 'verify', factorId, code }),
      });
      const result = (await response.json().catch(() => null)) as { ok?: boolean } | null;
      if (!response.ok || !result?.ok) {
        setError(lang === 'ar' ? 'تعذّر التحقق من الرمز. تحقّق منه وحاول مجدداً.' : 'Code verification failed. Check the code and try again.');
        return;
      }
      onVerified();
    } catch {
      setError(lang === 'ar' ? 'تعذّر الوصول إلى خدمة التحقق حالياً.' : 'Verification is temporarily unavailable.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3" aria-label={lang === 'ar' ? 'التحقق بخطوتين' : 'Two-step verification'}>
      <div className="rounded-xl border border-rose-400/20 bg-rose-500/[.06] p-3 text-xs leading-relaxed text-zinc-300">
        <div className="mb-1 flex items-center gap-2 font-semibold text-zinc-100"><ShieldCheck className="h-4 w-4 text-rose-300" />{lang === 'ar' ? 'تحقق إضافي مطلوب' : 'Additional verification required'}</div>
        {lang === 'ar' ? 'أدخل الرمز الحالي من تطبيق المصادقة لإكمال تسجيل الدخول.' : 'Enter the current code from your authenticator app to finish signing in.'}
      </div>
      <label htmlFor="mfa-challenge-code" className="block text-xs font-medium text-zinc-300">
        {recoveryMode ? (lang === 'ar' ? 'رمز استرداد لم يُستخدم' : 'Unused recovery code') : (lang === 'ar' ? 'رمز المصادقة المكوّن من 6 أرقام' : '6-digit authenticator code')}
      </label>
      <input
        id="mfa-challenge-code"
        required
        autoFocus
        autoComplete={recoveryMode ? 'off' : 'one-time-code'}
        inputMode={recoveryMode ? 'text' : 'numeric'}
        pattern={recoveryMode ? undefined : '[0-9]{6}'}
        maxLength={recoveryMode ? 64 : 6}
        dir="ltr"
        value={code}
        onChange={(event) => setCode(event.target.value)}
        className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-3 text-center font-mono text-lg tracking-[.3em] text-white outline-none focus:border-rose-400/50"
        placeholder={recoveryMode ? 'xxxx-xxxx-xxxx' : '000000'}
      />
      {error && <p role="alert" className="rounded-lg bg-red-500/10 p-2.5 text-xs text-red-300">{error}</p>}
      <button type="submit" disabled={busy || (recoveryMode ? code.trim().length < 8 : code.length !== 6)} className="celasay-kinetic-button flex w-full items-center justify-center gap-2 rounded-xl bg-rose-700 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
        {lang === 'ar' ? 'تحقق وتابع' : 'Verify and continue'}
      </button>
      <div className="flex items-center justify-between gap-3 pt-1 text-xs">
        <button type="button" onClick={() => { setRecoveryMode((value) => !value); setCode(''); setError(null); }} className="text-rose-300 hover:text-rose-200 hover:underline">
          {recoveryMode ? (lang === 'ar' ? 'استخدام تطبيق المصادقة' : 'Use authenticator app') : (lang === 'ar' ? 'استخدام رمز استرداد' : 'Use a recovery code')}
        </button>
        <button type="button" disabled={busy} onClick={onCancel} className="text-zinc-400 hover:text-white hover:underline">
          {lang === 'ar' ? 'إلغاء وتسجيل الخروج' : 'Cancel and sign out'}
        </button>
      </div>
    </form>
  );
}
