'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { Language } from '@/types/arena';

/**
 * واجهة المحو المحكوم. لا تظهر إلا إذا أكد الخادم أن `PURGE_OPS_ENABLED=true`؛
 * هذا إخفاء واجهة فقط، بينما يبقى حارس POST هو السلطة الفعلية.
 *
 * التسلسل المرئي: عبارة صريحة → معاينة بأعداد فقط → تأكيد نهائي → تحقق.
 * لا تعلن الواجهة نجاحًا إلا عندما يعيد الخادم `outcome=verified`. النتيجة
 * الجزئية أو المجهولة تُقفل إعادة الإرسال العمياء وتطلب مراجعة استعادة.
 */

interface PurgeDataSectionProps {
  lang: Language;
  /** Called only after the server returns the exact verified outcome. */
  onVerifiedPurge: () => void;
}

type Stage = 'idle' | 'confirming' | 'done' | 'review';
type Counts = Record<string, number>;

const CONFIRM_WORD = 'احذف';
const REVIEW_ERRORS = new Set([
  'purge-outcome-unknown',
  'purge-verification-unavailable',
  'purge-partial',
]);

function numericRecord(value: unknown): Counts | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const entries = Object.entries(value as Record<string, unknown>);
  if (!entries.every(([, count]) => typeof count === 'number' && Number.isInteger(count) && count >= 0)) {
    return null;
  }
  return Object.fromEntries(entries) as Counts;
}

function CountLine({ counts, fallback }: { counts: Counts | null; fallback: string }) {
  return (
    <span dir="ltr" className="font-mono">
      {Object.entries(counts ?? {})
        .map(([key, value]) => `${key}=${value}`)
        .join(' · ') || fallback}
    </span>
  );
}

export default function PurgeDataSection({ lang, onVerifiedPurge }: PurgeDataSectionProps) {
  const ar = lang === 'ar';
  const [enabled, setEnabled] = useState(false);
  const [checked, setChecked] = useState(false);
  const [typed, setTyped] = useState('');
  const [stage, setStage] = useState<Stage>('idle');
  const [token, setToken] = useState('');
  const [message, setMessage] = useState<string>('');
  const [preview, setPreview] = useState<Counts | null>(null);
  const [deleted, setDeleted] = useState<Counts | null>(null);
  const [remaining, setRemaining] = useState<Counts | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/supabase/purge', {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (res) => {
        const data = (await res.json()) as Record<string, unknown>;
        setEnabled(res.ok && data.enabled === true);
      })
      .catch(() => setEnabled(false))
      .finally(() => setChecked(true));
    return () => controller.abort();
  }, []);

  const ready = typed.trim() === CONFIRM_WORD;

  const post = async (body: Record<string, unknown>) => {
    const res = await fetch('/api/supabase/purge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as Record<string, unknown>;
    return { status: res.status, data };
  };

  const requestPreview = async () => {
    setBusy(true);
    setMessage('');
    setPreview(null);
    try {
      const { status, data } = await post({ confirm: typed.trim() });
      if (status === 200 && data.step === 'preview' && typeof data.confirmToken === 'string') {
        const counts = numericRecord(data.preview);
        if (!counts) throw new Error('invalid-preview');
        setToken(data.confirmToken);
        setPreview(counts);
        setStage('confirming');
      } else {
        const error = String(data.error ?? '');
        setMessage(
          error === 'rate-limited'
            ? ar
              ? 'تجاوزت الحدّ (محاولتان في الساعة). لم يُنفَّذ حذف.'
              : 'Rate limited (two attempts per hour). No deletion was executed.'
            : error === 'purge-nothing-to-delete'
              ? ar
                ? 'لا توجد بيانات خادمية ضمن نطاق المحو.'
                : 'There is no server data in the purge scope.'
              : ar
                ? 'تعذّرت المعاينة. لم يُنفَّذ حذف.'
                : 'Could not prepare the preview. No deletion was executed.'
        );
      }
    } catch {
      setMessage(ar ? 'تعذّر الاتصال بالمعاينة. لم يُنفَّذ حذف.' : 'Preview network error. No deletion was executed.');
    } finally {
      setBusy(false);
    }
  };

  const commit = async () => {
    setBusy(true);
    setMessage('');
    try {
      const { status, data } = await post({ confirm: typed.trim(), step: 'commit', confirmToken: token });
      if (status === 200 && data.ok === true && data.outcome === 'verified') {
        // This is the sole advancement signal. Partial, unknown, rejected, and
        // network-failed outcomes never invalidate another tab's generation.
        onVerifiedPurge();
        setDeleted(numericRecord(data.deleted) ?? {});
        setStage('done');
        return;
      }

      const error = String(data.error ?? '');
      if (REVIEW_ERRORS.has(error) || data.outcome === 'partial' || data.outcome === 'unknown') {
        setRemaining(numericRecord(data.remaining));
        setStage('review');
        setToken('');
        setMessage(
          ar
            ? 'النتيجة جزئية أو غير محسومة. لا تُعِد الإرسال؛ يلزم فحص الاستعادة والتحقق.'
            : 'The outcome is partial or unknown. Do not retry; recovery review and verification are required.'
        );
      } else {
        setStage('idle');
        setToken('');
        setPreview(null);
        setMessage(
          ar
            ? 'رُفضت الموافقة قبل التنفيذ. لم يُنفَّذ حذف بهذا الطلب؛ ابدأ بمعاينة جديدة.'
            : 'Approval was rejected before execution. This request executed no deletion; start with a new preview.'
        );
      }
    } catch {
      // انقطاع المتصفح بعد POST غامض: ربما وصل الطلب ونُفّذ. لا ندّعي «لا حذف».
      setStage('review');
      setToken('');
      setMessage(
        ar
          ? 'انقطع الاتصال بعد الإرسال، والنتيجة غير محسومة. لا تُعِد الطلب تلقائيًا.'
          : 'The connection failed after submission and the outcome is unknown. Do not retry automatically.'
      );
    } finally {
      setBusy(false);
    }
  };

  if (!checked) return null;
  // وسم صدق [8]: المعطّل يُعلَن لا يُخفى — الغياب الصامت يجعل القارئ يظن
  // أن المسار غير موجود، والحقيقة أنه موجود ومعطّل بقرار مالك موثّق.
  if (!enabled) {
    return (
      <div
        data-testid="purge-disabled-notice"
        className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 p-4 text-[12px] leading-relaxed text-zinc-600 dark:text-zinc-400"
      >
        {lang === 'ar'
          ? '«احذف بياناتي» غير مفعّل: مسار المحو المحكوم معطّل في هذه النشرة (PURGE_OPS_ENABLED=false). لا نموذج حذف هنا — الفتح قرار مالك موثّق في docs/PURGE-CONTROLLED-OPS-AR.md.'
          : '“Delete my data” is off: the controlled purge path is disabled in this deployment (PURGE_OPS_ENABLED=false). No deletion form is shown here — enabling it is an owner decision documented in docs/PURGE-CONTROLLED-OPS-AR.md.'}
      </div>
    );
  }

  return (
    <section className="mt-6 pt-5 border-t border-red-500/25 text-xs" aria-labelledby="purge-heading">
      <h3 id="purge-heading" className="flex items-center gap-2 font-bold text-red-600 dark:text-red-400">
        <AlertTriangle className="w-4 h-4" />
        {ar ? 'منطقة الخطر: محو بياناتي' : 'Danger zone: erase my data'}
      </h3>

      {stage === 'done' ? (
        <p className="mt-3 leading-relaxed" role="status">
          {ar ? 'اكتمل المحو وتحقق الخادم من عدم بقاء أهداف. الأعداد: ' : 'Erasure completed and the server verified no targets remain. Counts: '}
          <CountLine counts={deleted} fallback={ar ? 'لا صفوف' : 'no rows'} />
        </p>
      ) : stage === 'review' ? (
        <div className="mt-3 rounded-xl border border-amber-500/40 p-3" role="alert">
          <p className="font-semibold text-amber-700 dark:text-amber-400">{message}</p>
          {remaining && (
            <p className="mt-2">
              {ar ? 'الأهداف المتبقية: ' : 'Remaining targets: '}
              <CountLine counts={remaining} fallback="0" />
            </p>
          )}
        </div>
      ) : (
        <>
          <p className="mt-2 leading-relaxed text-zinc-600 dark:text-zinc-400">
            {ar
              ? 'هذا المحو نهائي: تُحذف جلساتك ورسائلك وملفات مساحة العمل ورموز موصّلاتك. ستظهر معاينة رقمية قبل الموافقة الأخيرة.'
              : 'This erasure is permanent: sessions, messages, workspace files and connector tokens are removed. A numeric preview appears before final approval.'}
          </p>

          <ul className="mt-2 space-y-1 leading-relaxed text-zinc-600 dark:text-zinc-400">
            <li>{ar ? '• يبقى حساب الدخول نفسه (Supabase Auth).' : '• Your Supabase Auth sign-in account remains.'}</li>
            <li>{ar ? '• لا يُلغى تفويض المزوّد الخارجي؛ ألغِه من إعدادات المزوّد.' : '• Provider-side authorisations are not revoked; revoke them at the provider.'}</li>
            <li>{ar ? '• بيانات هذا المتصفح (localStorage) لا تُمسح عن بُعد.' : '• Browser localStorage is not erased remotely.'}</li>
          </ul>

          <label htmlFor="purge-confirm-input" className="mt-3 block font-semibold">
            {ar ? `اكتب «${CONFIRM_WORD}» لطلب المعاينة` : `Type “${CONFIRM_WORD}” to request the preview`}
          </label>
          <input
            id="purge-confirm-input"
            type="text"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            disabled={busy || stage === 'confirming'}
            autoComplete="off"
            className="mt-1.5 w-full max-w-[12rem] px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:outline-none focus:border-red-500"
          />

          {stage === 'idle' ? (
            <button
              type="button"
              disabled={!ready || busy}
              onClick={requestPreview}
              className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 text-white font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Trash2 className="w-4 h-4" />
              {ar ? 'أنشئ معاينة المحو' : 'Create erasure preview'}
            </button>
          ) : (
            <div className="mt-3 space-y-2 rounded-xl border border-red-500/30 p-3">
              <p className="font-semibold">{ar ? 'المعاينة المعتمدة: ' : 'Approved preview: '}<CountLine counts={preview} fallback="0" /></p>
              <p className="font-semibold text-red-600 dark:text-red-400">
                {ar ? 'ستُستهلك هذه الموافقة مرة واحدة، ثم يُعاد فحص النطاق قبل المحو.' : 'This approval is single-use, and scope is rechecked before erasure.'}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={commit}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 text-white font-semibold disabled:opacity-40"
                >
                  <Trash2 className="w-4 h-4" />
                  {ar ? 'امحُ النطاق المعروض نهائيًا' : 'Permanently erase this preview'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setStage('idle');
                    setToken('');
                    setPreview(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 font-semibold"
                >
                  {ar ? 'تراجع' : 'Back out'}
                </button>
              </div>
            </div>
          )}

          {message && <p role="alert" className="mt-3 text-amber-600 dark:text-amber-400">{message}</p>}
        </>
      )}
    </section>
  );
}
