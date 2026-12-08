'use client';

import React, { useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { Language } from '@/types/arena';

/**
 * «احذف بياناتي» — أخطر زرّ في التطبيق، ويُبنى كأخطر زرّ.
 *
 * أربعة قرارات مرئية هنا، وكلها مقصودة:
 * 1. **الكلمة المكتوبة** تُفتح الزرّ؛ لا مربّع اختيار ولا «موافق». المستخدم
 *    يكتب فعل الحذف بيده، فيمرّ على معنى ما يفعله مرّة واحدة على الأقل.
 * 2. **خطوتان**: الطلب الأول لا يحذف شيئًا، بل يستلم رمز تأكيد من الخادم
 *    (مهلة دقيقة). الحذف يقع في الخطوة الثانية وحدها، بتأكيد صريح ثانٍ.
 * 3. **لا رجعة مكتوبة** قبل الزرّ لا في نافذة تنبيه بعده.
 * 4. **الأعداد فقط** تُعرض بعد النجاح؛ لا نُعيد أي نصّ حُذف إلى الواجهة.
 */

interface PurgeDataSectionProps {
  lang: Language;
}

const CONFIRM_WORD = 'احذف';

export default function PurgeDataSection({ lang }: PurgeDataSectionProps) {
  const ar = lang === 'ar';
  const [typed, setTyped] = useState('');
  const [stage, setStage] = useState<'idle' | 'confirming' | 'done'>('idle');
  const [token, setToken] = useState('');
  const [message, setMessage] = useState<string>('');
  const [deleted, setDeleted] = useState<Record<string, number> | null>(null);
  const [busy, setBusy] = useState(false);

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

  const requestToken = async () => {
    setBusy(true);
    setMessage('');
    try {
      const { status, data } = await post({ confirm: typed.trim() });
      if (status === 200 && typeof data.confirmToken === 'string') {
        setToken(data.confirmToken);
        setStage('confirming');
      } else {
        setMessage(
          String(data.error ?? '') === 'purge-rate-limited'
            ? ar
              ? 'تجاوزت الحدّ (محاولتان في الساعة). لم يُحذف شيء.'
              : 'Rate limited (two attempts per hour). Nothing was deleted.'
            : ar
              ? 'تعذّر بدء الحذف. لم يُحذف شيء.'
              : 'Could not start deletion. Nothing was deleted.'
        );
      }
    } catch {
      setMessage(ar ? 'تعذّر الاتصال. لم يُحذف شيء.' : 'Network error. Nothing was deleted.');
    } finally {
      setBusy(false);
    }
  };

  const commit = async () => {
    setBusy(true);
    try {
      const { status, data } = await post({ confirm: typed.trim(), step: 'commit', confirmToken: token });
      if (status === 200) {
        setDeleted((data.deleted as Record<string, number>) ?? {});
        setStage('done');
      } else {
        setStage('idle');
        setToken('');
        setMessage(
          ar
            ? 'انتهت صلاحية التأكيد أو رُفض. لم يُحذف شيء. ابدأ من جديد.'
            : 'The confirmation expired or was rejected. Nothing was deleted.'
        );
      }
    } catch {
      setMessage(ar ? 'تعذّر الاتصال. لم يُحذف شيء.' : 'Network error. Nothing was deleted.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="mt-6 pt-5 border-t border-red-500/25 text-xs"
      aria-labelledby="purge-heading"
    >
      <h3 id="purge-heading" className="flex items-center gap-2 font-bold text-red-600 dark:text-red-400">
        <AlertTriangle className="w-4 h-4" />
        {ar ? 'منطقة الخطر: حذف بياناتي' : 'Danger zone: delete my data'}
      </h3>

      {stage === 'done' ? (
        <p className="mt-3 leading-relaxed" role="status">
          {ar
            ? 'حُذفت بياناتك. الأعداد: '
            : 'Your data was deleted. Counts: '}
          <span dir="ltr" className="font-mono">
            {Object.entries(deleted ?? {})
              .map(([k, v]) => `${k}=${v}`)
              .join(' · ') || (ar ? 'لا صفوف' : 'no rows')}
          </span>
        </p>
      ) : (
        <>
          <p className="mt-2 leading-relaxed text-zinc-600 dark:text-zinc-400">
            {ar
              ? 'هذا الحذف نهائي: تُحذف جلساتك ورسائلك وملفات مساحة العمل ورموز موصّلاتك. لا رجعة، ولا نسخة احتياطية تستعيدها من هنا.'
              : 'This deletion is permanent: your sessions, messages, workspace files and connector tokens are removed. There is no undo and no backup restores it from here.'}
          </p>

          {/*
            نطاق الحذف مكتوب **قبل** الزر لا بعده: المستخدم يجب أن يعرف ما لن
            يُحذف بأكثر مما يعرف ما سيُحذف، لأن المتوقع خطأً («حذف حسابي») هو
            مصدر الندم الأول. القائمة هنا مرآة `docs/DATA-RETENTION.md` §3-ب.
          */}
          <ul className="mt-2 space-y-1 leading-relaxed text-zinc-600 dark:text-zinc-400">
            <li>
              {ar
                ? '• يبقى حساب الدخول نفسه (Supabase Auth): تستطيع تسجيل الدخول مجددًا بعد الحذف.'
                : '• Your sign-in account itself stays (Supabase Auth): you can sign in again afterwards.'}
            </li>
            <li>
              {ar
                ? '• لا يُلغى تفويض Google أو Notion أو GitHub أو غيرها؛ لإلغائه اذهب إلى إعدادات المزوّد نفسه.'
                : '• Authorisations at Google, Notion, GitHub and others are NOT revoked; revoke them in that provider’s settings.'}
            </li>
            <li>
              {ar
                ? '• بيانات هذا المتصفح (localStorage) لا تُمسح عن بُعد.'
                : '• Data in this browser (localStorage) is not cleared remotely.'}
            </li>
          </ul>

          <label htmlFor="purge-confirm-input" className="mt-3 block font-semibold">
            {ar ? `اكتب «${CONFIRM_WORD}» للتأكيد` : `Type “${CONFIRM_WORD}” to confirm`}
          </label>
          <input
            id="purge-confirm-input"
            type="text"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            disabled={busy || stage === 'confirming'}
            autoComplete="off"
            className="mt-1.5 w-full max-w-[12rem] px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:outline-none focus:border-red-500"
          />

          {stage === 'idle' ? (
            <button
              type="button"
              disabled={!ready || busy}
              onClick={requestToken}
              className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 text-white font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Trash2 className="w-4 h-4" />
              {ar ? 'متابعة إلى التأكيد الأخير' : 'Continue to final confirmation'}
            </button>
          ) : (
            <div className="mt-3 space-y-2 rounded-xl border border-red-500/30 p-3">
              <p className="font-semibold text-red-600 dark:text-red-400">
                {ar
                  ? 'هذه هي الخطوة الأخيرة. بعدها لا شيء يعود.'
                  : 'This is the last step. Nothing comes back after it.'}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={commit}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 text-white font-semibold disabled:opacity-40"
                >
                  <Trash2 className="w-4 h-4" />
                  {ar ? 'احذف نهائيًا الآن' : 'Delete permanently now'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setStage('idle');
                    setToken('');
                  }}
                  className="px-4 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 font-semibold"
                >
                  {ar ? 'تراجع' : 'Back out'}
                </button>
              </div>
            </div>
          )}

          {message && (
            <p role="alert" className="mt-3 text-amber-600 dark:text-amber-400">
              {message}
            </p>
          )}
        </>
      )}
    </section>
  );
}
