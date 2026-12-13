'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import { Check, Copy, KeyRound, Loader2, ShieldCheck, Smartphone } from 'lucide-react';
import type { Language } from '@/types/arena';

interface MfaStatus {
  enabled: boolean;
  factors: { id: string; status: 'verified' | 'unverified'; friendlyName: string | null }[];
  currentLevel: string | null;
  nextLevel: string | null;
  recoveryCodesAvailable: boolean;
  recoveryCodesCapability?: 'supported' | 'unsupported' | 'unavailable';
  recoveryCodesRemaining: number | null;
}
interface Enrollment { factorId: string; qrCode: string; secret: string; uri: string }

export default function MfaSecuritySection({ lang }: { lang: Language }) {
  const ar = lang === 'ar';
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch('/api/auth/mfa', { cache: 'no-store' });
      const data = (await response.json().catch(() => null)) as MfaStatus & { ok?: boolean } | null;
      if (!response.ok || !data?.ok) throw new Error('mfa-status-unavailable');
      setStatus(data);
      setError(null);
    } catch {
      setError(ar ? 'تعذّر تحميل حالة المصادقة الثنائية.' : 'Could not load multi-factor status.');
    } finally {
      setLoading(false);
    }
  }, [ar]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  const post = async (action: string, payload: Record<string, string> = {}) => {
    const response = await fetch('/api/auth/mfa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...payload }),
    });
    const data = (await response.json().catch(() => null)) as {
      ok?: boolean; error?: string; factorId?: string; qrCode?: string; secret?: string; uri?: string; codes?: string[];
      disabled?: boolean; totpRemoved?: boolean; recoveryCodesRemoved?: boolean; recoveryCodesSupported?: boolean;
    } | null;
    if (!response.ok || !data?.ok) throw new Error(data?.error || 'mfa-request-failed');
    return data;
  };

  const startEnrollment = async () => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const data = await post('enroll');
      if (!data.factorId || !data.qrCode || !data.secret || !data.uri) throw new Error('mfa-enrollment-unavailable');
      setEnrollment({ factorId: data.factorId, qrCode: data.qrCode, secret: data.secret, uri: data.uri });
    } catch (cause) {
      // Distinguished on purpose: 'reauth-required' is not a project
      // misconfiguration, it is a sign-in that is too old to bind a new
      // authenticator. Telling the user to check Supabase settings would send
      // them to a dead end they cannot fix.
      const code = cause instanceof Error ? cause.message : '';
      if (code === 'reauth-required') {
        setError(ar
          ? 'لتسجيل مصادقة ثانية تحتاج إعادة تسجيل الدخول أولًا (خلال آخر 15 دقيقة). سجّل الخروج ثم الدخول — الطريقة نفسها التي استخدمتها (كلمة المرور أو Google).'
          : 'To add two-factor authentication, sign in again first (within the last 15 minutes). Sign out and back in with the same method you used — password or Google.');
      } else {
        setError(ar ? 'تعذّر بدء إعداد TOTP. تحقّق من إعدادات MFA في مشروع Supabase.' : 'Could not start TOTP setup. Check MFA settings in the Supabase project.');
      }
    } finally { setBusy(false); }
  };

  const verifyEnrollment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!enrollment) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      await post('verify', { factorId: enrollment.factorId, code });
      setEnrollment(null); setCode('');
      try {
        const generated = await post('recovery-generate');
        setRecoveryCodes(generated.codes || []);
        setNotice(ar ? 'تم تفعيل المصادقة الثنائية. احفظ أكواد الاسترداد؛ لن تظهر مرة أخرى.' : 'Two-factor authentication is enabled. Save the recovery codes; they will not be shown again.');
      } catch (cause) {
        const unsupported = cause instanceof Error && cause.message === 'recovery-codes-unsupported';
        setNotice(unsupported
          ? (ar ? 'تم تفعيل TOTP، لكن خادم Supabase Auth لا يدعم أكواد الاسترداد.' : 'TOTP is enabled, but this Supabase Auth server does not support recovery codes.')
          : (ar ? 'تم تفعيل TOTP، لكن تعذّر تأكيد إعداد أكواد الاسترداد.' : 'TOTP is enabled, but recovery-code setup could not be confirmed.'));
      }
      await refresh();
    } catch {
      setError(ar ? 'الرمز غير صحيح أو انتهت صلاحيته.' : 'The code is invalid or expired.');
    } finally { setBusy(false); }
  };

  const disable = async (event: React.FormEvent) => {
    event.preventDefault();
    const factorId = status?.factors.find((factor) => factor.status === 'verified')?.id;
    if (!factorId) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await post('disable', { factorId, code });
      setCode('');
      // Refresh first: refresh() clears the error banner, so any message set
      // below would be erased a moment later by its own success path.
      await refresh();
      if (result.disabled && result.totpRemoved && result.recoveryCodesRemoved) {
        setRecoveryCodes([]);
        setNotice(ar ? 'تم إيقاف TOTP وأكواد الاسترداد.' : 'TOTP and recovery codes are disabled.');
      } else if (result.disabled && result.totpRemoved && result.recoveryCodesSupported === false) {
        setRecoveryCodes([]);
        setNotice(ar
          ? 'تم إيقاف TOTP. ميزة أكواد الاسترداد غير مدعومة في خادم Supabase، لذلك لا يمكن تأكيد حذفها.'
          : 'TOTP is disabled. Recovery codes are unsupported by this Supabase Auth server, so their removal could not be confirmed.');
      } else if (result.totpRemoved === false && result.recoveryCodesRemoved === true) {
        setNotice(ar
          ? 'حُذفت أكواد الاسترداد، لكن TOTP ما زال مفعّلاً. أعد المحاولة لإزالة العامل.'
          : 'Recovery codes were removed, but TOTP is still enabled. Retry to remove the factor.');
      } else if (result.totpRemoved === false && result.recoveryCodesSupported === false) {
        setNotice(ar
          ? 'TOTP ما زال مفعّلاً. خادم Supabase لا يدعم API أكواد الاسترداد، لذلك تعذّر تأكيد حالة تلك الأكواد.'
          : 'TOTP is still enabled. This Supabase Auth server does not support recovery codes, so their state could not be confirmed.');
      } else {
        setError(ar
          ? 'تعذّر تأكيد حالة إيقاف MFA. حدّث الحالة قبل إعادة المحاولة.'
          : 'Could not confirm the MFA removal state. Refresh status before retrying.');
      }
    } catch (cause) {
      const errorCode = cause instanceof Error ? cause.message : '';
      setError(errorCode === 'recovery-codes-remove-failed'
        ? (ar
          ? 'تعذّر حذف أكواد الاسترداد؛ بقي TOTP مفعّلاً ولم يُزل أي عامل.'
          : 'Recovery codes could not be removed; TOTP remains enabled and no factor was removed.')
        : (ar ? 'تعذّر الإيقاف. تحقّق من رمز TOTP وحاول مجدداً.' : 'Could not disable MFA. Check the TOTP code and retry.'));
    } finally { setBusy(false); }
  };

  const regenerate = async () => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const data = await post(status?.recoveryCodesRemaining === null ? 'recovery-generate' : 'recovery-regenerate');
      setRecoveryCodes(data.codes || []);
      setNotice(ar ? 'تم إصدار أكواد جديدة. الأكواد السابقة لم تعد صالحة.' : 'New codes issued. Previous recovery codes are no longer valid.');
      await refresh();
    } catch (cause) {
      if (cause instanceof Error && cause.message === 'recovery-codes-unsupported') {
        setNotice(ar ? 'خادم Supabase Auth لا يدعم أكواد الاسترداد؛ يظل TOTP متاحاً.' : 'This Supabase Auth server does not support recovery codes; TOTP remains available.');
      } else {
        setError(ar ? 'تعذّر إصدار الأكواد. سجّل الدخول مجدداً بمصادقة TOTP ثم أعد المحاولة.' : 'Could not issue codes. Sign in again with TOTP, then retry.');
      }
    } finally { setBusy(false); }
  };

  const copyCodes = async () => {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'));
      setCopied(true);
    } catch {
      setError(ar ? 'تعذّر النسخ؛ انسخ الأكواد يدوياً من القائمة.' : 'Clipboard unavailable; copy the codes manually.');
    }
  };

  return (
    <section aria-labelledby="mfa-security-title" className="mx-6 my-5 rounded-2xl border border-white/10 bg-black/20 p-4 text-xs text-zinc-200">
      <div className="mb-3 flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-rose-400/20 bg-rose-500/10 text-rose-300"><ShieldCheck className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <h3 id="mfa-security-title" className="font-semibold text-zinc-100">{ar ? 'المصادقة الثنائية (TOTP)' : 'Two-factor authentication (TOTP)'}</h3>
          <p className="mt-1 leading-relaxed text-zinc-400">{ar ? 'اختيارية لحسابك. بعد تفعيلها، تتطلب الواجهات المحمية غير الإدارية مستوى AAL2.' : 'Optional for your account. Once enabled, protected non-admin app APIs require AAL2.'}</p>
        </div>
        <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${status?.enabled ? 'bg-emerald-500/10 text-emerald-300' : 'bg-zinc-700/50 text-zinc-400'}`}>
          {loading ? (ar ? 'جارٍ الفحص' : 'Checking') : status?.enabled ? (ar ? 'مفعّل' : 'Enabled') : (ar ? 'غير مفعّل' : 'Off')}
        </span>
      </div>

      {loading && <div role="status" className="flex items-center gap-2 py-3 text-zinc-400"><Loader2 className="h-4 w-4 animate-spin" />{ar ? 'جارٍ تحميل حالة الأمان…' : 'Loading security status…'}</div>}
      {!loading && !status && <button type="button" onClick={() => { setLoading(true); void refresh(); }} className="rounded-lg border border-white/10 px-3 py-2 text-zinc-300 hover:bg-white/5">{ar ? 'إعادة المحاولة' : 'Retry'}</button>}

      {!loading && status && !status.enabled && !enrollment && (
        <button type="button" disabled={busy} onClick={() => void startEnrollment()} className="celasay-kinetic-button inline-flex items-center gap-2 rounded-xl bg-rose-700 px-3.5 py-2.5 font-semibold text-white disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Smartphone className="h-4 w-4" />}
          {ar ? 'إعداد تطبيق مصادقة' : 'Set up authenticator app'}
        </button>
      )}

      {enrollment && (
        <div className="space-y-3 rounded-xl border border-rose-400/15 bg-white/[.025] p-3">
          <p className="leading-relaxed text-zinc-300">{ar ? 'امسح رمز QR بتطبيق مثل Google Authenticator أو 1Password، ثم أدخل الرمز الحالي لإكمال الربط.' : 'Scan this QR code with an authenticator app, then enter its current code to finish setup.'}</p>
          <div className="flex flex-col items-center gap-2 rounded-lg bg-white p-3">
            {/* Supabase returns the QR as an SVG data URI; it is rendered as an image, never injected as markup. */}
            <Image src={enrollment.qrCode} alt={ar ? 'رمز QR لإعداد تطبيق المصادقة' : 'Authenticator setup QR code'} width={144} height={144} unoptimized className="h-36 w-36" />
            <span className="text-[10px] text-zinc-600">{ar ? 'أو أدخل المفتاح يدوياً' : 'Or enter the setup key manually'}</span>
          </div>
          <code dir="ltr" className="block select-all break-all rounded-lg border border-white/10 bg-black/40 p-2.5 text-center font-mono text-sm tracking-wider text-zinc-100">{enrollment.secret}</code>
          <form onSubmit={(event) => void verifyEnrollment(event)} className="flex flex-col gap-2 sm:flex-row">
            <input aria-label={ar ? 'رمز TOTP للتحقق' : 'TOTP verification code'} required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} dir="ltr" value={code} onChange={(event) => setCode(event.target.value)} placeholder="000000" className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-center font-mono tracking-[.25em] outline-none focus:border-rose-400/40" />
            <button disabled={busy || code.length !== 6} className="inline-flex items-center justify-center gap-2 rounded-lg bg-rose-700 px-3 py-2 font-semibold text-white disabled:opacity-50">{busy && <Loader2 className="h-4 w-4 animate-spin" />}{ar ? 'تحقق وفعّل' : 'Verify & enable'}</button>
            <button type="button" disabled={busy} onClick={() => {
              setBusy(true);
              void post('cancel-enrollment', { factorId: enrollment.factorId })
                .then(() => { setEnrollment(null); setCode(''); })
                .catch(() => setError(ar ? 'تعذّر إلغاء إعداد العامل.' : 'Could not cancel authenticator setup.'))
                .finally(() => setBusy(false));
            }} className="rounded-lg border border-white/10 px-3 py-2 text-zinc-400 hover:text-white">{ar ? 'إلغاء' : 'Cancel'}</button>
          </form>
        </div>
      )}

      {!loading && status?.enabled && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-400/15 bg-emerald-500/[.04] p-3">
            <span className="inline-flex items-center gap-2 text-emerald-200"><Check className="h-4 w-4" />{ar ? `مفعّل · مستوى الجلسة ${status.currentLevel || 'غير معروف'}` : `Enabled · session ${status.currentLevel || 'unknown'}`}</span>
            <span className="text-zinc-400">{ar ? `أكواد استرداد متبقية: ${status.recoveryCodesRemaining ?? 'غير متاحة'}` : `Recovery codes left: ${status.recoveryCodesRemaining ?? 'unavailable'}`}</span>
          </div>
          {!status.recoveryCodesAvailable && (
            <p role="note" className="rounded-lg border border-amber-400/15 bg-amber-500/[.04] p-2.5 text-amber-200">
              {status.recoveryCodesCapability === 'unsupported'
                ? (ar ? 'ميزة أكواد الاسترداد غير مدعومة في خادم Supabase Auth هذا؛ يظل إعداد TOTP متاحاً.' : 'Recovery codes are unsupported by this Supabase Auth server; TOTP remains available.')
                : (ar ? 'تعذّر التحقق من دعم أكواد الاسترداد الآن؛ يظل إعداد TOTP متاحاً.' : 'Recovery-code capability could not be checked right now; TOTP remains available.')}
            </p>
          )}
          {status.recoveryCodesAvailable && (
            <button type="button" disabled={busy} onClick={() => void regenerate()} className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-zinc-300 hover:bg-white/[.04] disabled:opacity-50"><KeyRound className="h-3.5 w-3.5" />{ar ? 'إصدار أكواد استرداد جديدة' : 'Regenerate recovery codes'}</button>
          )}
          <form onSubmit={(event) => void disable(event)} className="space-y-2 rounded-xl border border-red-400/10 bg-red-500/[.025] p-3">
            <p className="text-zinc-400">{ar ? 'لإيقاف 2FA، أدخل رمزاً حديثاً من تطبيق المصادقة.' : 'To turn off 2FA, enter a current code from your authenticator app.'}</p>
            <div className="flex gap-2">
              <input aria-label={ar ? 'رمز TOTP لإيقاف المصادقة الثنائية' : 'TOTP code to disable MFA'} required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} dir="ltr" value={code} onChange={(event) => setCode(event.target.value)} placeholder="000000" className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-center font-mono tracking-[.25em] outline-none focus:border-red-400/40" />
              <button disabled={busy || code.length !== 6} className="rounded-lg border border-red-400/20 px-3 py-2 font-semibold text-red-300 hover:bg-red-500/10 disabled:opacity-50">{ar ? 'إيقاف 2FA' : 'Disable MFA'}</button>
            </div>
          </form>
        </div>
      )}

      {recoveryCodes.length > 0 && (
        <div className="mt-3 space-y-2 rounded-xl border border-amber-400/20 bg-amber-500/[.05] p-3">
          <p className="font-semibold text-amber-200">{ar ? 'أكواد استرداد — تظهر الآن لمرة واحدة' : 'Recovery codes — shown once now'}</p>
          <div dir="ltr" className="grid grid-cols-2 gap-2 font-mono text-[11px] text-zinc-100">{recoveryCodes.map((value) => <code key={value} className="rounded border border-white/10 bg-black/30 p-2 text-center">{value}</code>)}</div>
          <button type="button" onClick={() => void copyCodes()} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-zinc-200">{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? (ar ? 'تم النسخ' : 'Copied') : (ar ? 'نسخ الأكواد' : 'Copy codes')}</button>
          <button type="button" onClick={() => { setRecoveryCodes([]); setCopied(false); }} className="ms-2 text-zinc-400 underline underline-offset-2">{ar ? 'حفظتها' : 'I saved them'}</button>
        </div>
      )}

      {error && <p role="alert" className="mt-3 rounded-lg border border-red-400/15 bg-red-500/[.05] p-2.5 text-red-300">{error}</p>}
      {notice && <p role="status" className="mt-3 rounded-lg border border-emerald-400/15 bg-emerald-500/[.05] p-2.5 text-emerald-200">{notice}</p>}
      <p className="mt-3 text-[10px] leading-relaxed text-zinc-500">{ar ? 'تُدار عوامل المصادقة وأكواد الاسترداد بواسطة Supabase Auth. الأكواد أحادية الاستخدام ولا تُعرض ثانية بعد مغادرة هذه الشاشة.' : 'Factors and one-time recovery codes are managed by Supabase Auth. Codes cannot be retrieved again after leaving this screen.'}</p>
    </section>
  );
}
