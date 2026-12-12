'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Loader2, Mail, RefreshCw, FileText } from 'lucide-react';
import type { Language } from '@/types/arena';

/**
 * الملخص الصباحي: يقرأ **غير المقروء** والمواعيد القادمة، ثم يجهّز مسوّدة.
 *
 * ثلاثة قرارات مقصودة:
 * 1. «غير المقروء» يعني غير المقروء — الخدمة `unread` تستعلم `is:unread`،
 *    ولا تعيد رسائل مقروءة تحت هذا العنوان.
 * 2. العدد يأتي من Gmail (`resultSizeEstimate`) ويُعرض كتقدير لا كحقيقة قاطعة،
 *    لأن هذا ما يسمّيه Google نفسه.
 * 3. لا إرسال. المسوّدة تُنشأ عبر `gmail.compose` وتبقى في مسوداتك لتراجعها.
 */

interface UnreadMessage {
  id: string;
  from: string | null;
  subject: string | null;
  snippet: string;
}

interface UnreadDigest {
  unreadCount: number;
  messages: UnreadMessage[];
}

interface CalendarEvent {
  id: string;
  summary: string;
  start: string | null;
}

interface Props {
  lang: Language;
}

const COPY = {
  ar: {
    title: 'الملخص الصباحي',
    subtitle: 'غير المقروء ومواعيد اليوم — ثم مسوّدة جاهزة لمراجعتك',
    refresh: 'تحديث',
    unread: 'غير المقروء',
    estimate: 'تقدير من Gmail',
    events: 'المواعيد القادمة',
    noUnread: 'لا رسائل غير مقروءة',
    noEvents: 'لا مواعيد قادمة',
    draft: 'جهّز مسوّدة',
    drafting: 'يجهّز…',
    drafted: 'أُنشئت المسودة في Gmail — راجعها قبل الإرسال',
    notConnected: 'لم تُمنح صلاحية القراءة بعد',
    loadFailed: 'تعذّر القراءة من Google',
    needsSignIn: 'سجّل الدخول أولًا',
    draftSubject: 'الملخص الصباحي',
    from: 'من',
  },
  en: {
    title: 'Morning digest',
    subtitle: 'Unread mail and upcoming events — then a draft for your review',
    refresh: 'Refresh',
    unread: 'Unread',
    estimate: 'Gmail estimate',
    events: 'Upcoming events',
    noUnread: 'No unread mail',
    noEvents: 'No upcoming events',
    draft: 'Prepare draft',
    drafting: 'Preparing…',
    drafted: 'Draft created in Gmail — review it before sending',
    notConnected: 'Read permission not granted yet',
    loadFailed: 'Could not read from Google',
    needsSignIn: 'Sign in first',
    draftSubject: 'Morning digest',
    from: 'from',
  },
} as const;

function formatWhen(lang: Language, iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleString(lang === 'ar' ? 'ar' : 'en-GB', {
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export default function MorningDigest({ lang }: Props) {
  const t = COPY[lang];
  const [unread, setUnread] = useState<UnreadDigest | null>(null);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draftState, setDraftState] = useState<'idle' | 'working' | 'done' | 'failed'>('idle');
  // المسوّدة تحتاج عنوانًا صالحًا؛ «me» ليس بريدًا ويرفضه المحلّل. بريد الحساب
  // المتصل هو العنوان الوحيد المؤكد — فنستخدمه بدلًا من قيمة مُلفَّقة.
  const [accountEmail, setAccountEmail] = useState<string | null>(null);

  const load = useCallback(async () => {
    // التحديث المتزامن داخل التأثير يسبب رندرات متسلسلة، وتمنعه قاعدة
    // react-hooks/set-state-in-effect. فكل ما قبل أول await هنا يُعيد قيمة،
    // ولا يلمس الحالة؛ الحالة تُكتب بعد الاستجابة فقط.
    try {
      const [unreadRes, eventsRes, statusRes] = await Promise.all([
        fetch('/api/connectors/google-workspace?service=unread&limit=5', { cache: 'no-store' }),
        fetch('/api/connectors/google-workspace?service=calendar', { cache: 'no-store' }),
        fetch('/api/connectors/google-workspace?service=status', { cache: 'no-store' }),
      ]);
      const statusBody = await statusRes.json().catch(() => null);
      setAccountEmail(
        typeof statusBody?.accountEmail === 'string' && statusBody.accountEmail.includes('@')
          ? statusBody.accountEmail
          : null
      );
      const unreadBody = await unreadRes.json().catch(() => null);
      const eventsBody = await eventsRes.json().catch(() => null);

      if (unreadRes.status === 401 || unreadRes.status === 403) {
        setError(t.needsSignIn);
        return;
      }
      if (!unreadBody?.ok) {
        // الأكواد من المسار الحقيقي: `insufficient-google-scope` و
        // `google-workspace-not-connected`. أي كود آخر يُعرَض عامًّا بدل تخمين سببه.
        const code = String(unreadBody?.error || '');
        setError(
          code === 'insufficient-google-scope' || code === 'google-workspace-not-connected'
            ? t.notConnected
            : t.loadFailed
        );
        return;
      }
      setUnread({
        unreadCount: Number(unreadBody.unreadCount) || 0,
        messages: Array.isArray(unreadBody.messages) ? unreadBody.messages : [],
      });
      setEvents(
        eventsBody?.ok && Array.isArray(eventsBody.events) ? (eventsBody.events as CalendarEvent[]) : []
      );
    } catch {
      setError(t.loadFailed);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      await load();
      if (cancelled) return;
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [load]);

  const refresh = useCallback(() => {
    setLoading(true);
    setError(null);
    void load();
  }, [load]);

  const composeBody = useCallback(() => {
    const lines: string[] = [];
    const count = unread?.unreadCount ?? 0;
    lines.push(
      lang === 'ar'
        ? `${t.unread}: ${count} (${t.estimate})`
        : `${t.unread}: ${count} (${t.estimate})`,
      ''
    );
    for (const message of unread?.messages ?? []) {
      lines.push(
        `- ${message.subject || '(no subject)'} — ${t.from} ${message.from || 'unknown'}`
      );
      if (message.snippet) lines.push(`  ${message.snippet.slice(0, 160)}`);
    }
    lines.push('', `${t.events}:`);
    if (events.length === 0) {
      lines.push(`- ${t.noEvents}`);
    } else {
      for (const event of events.slice(0, 10)) {
        lines.push(`- ${formatWhen(lang, event.start)} · ${event.summary}`);
      }
    }
    return lines.join('\n');
  }, [unread, events, lang, t]);

  const prepareDraft = useCallback(async () => {
    if (!accountEmail) {
      // بلا عنوان صالح لن تُنشأ المسوّدة — والفشل الصريح أصدق من طلب مرفوض.
      setDraftState('failed');
      return;
    }
    setDraftState('working');
    try {
      const res = await fetch('/api/connectors/google-workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create-gmail-draft',
          to: accountEmail,
          subject: t.draftSubject,
          body: composeBody(),
        }),
      });
      const payload = await res.json().catch(() => null);
      setDraftState(res.ok && payload?.ok ? 'done' : 'failed');
    } catch {
      setDraftState('failed');
    }
  }, [accountEmail, composeBody, t]);

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-4">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white">{t.title}</h3>
          <p className="text-xs text-zinc-500 mt-0.5">{t.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-200 text-xs"
        >
          {loading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          <span>{t.refresh}</span>
        </button>
      </header>

      {error && (
        <p className="mt-3 text-xs text-amber-400" role="status">
          {error}
        </p>
      )}

      {unread && (
        <div className="mt-3">
          <div className="flex items-baseline gap-2">
            <Mail className="w-3.5 h-3.5 text-zinc-400" />
            <span className="text-xs text-zinc-300">{t.unread}</span>
            <span className="text-lg font-semibold text-white">{unread.unreadCount}</span>
            <span className="text-[10px] text-zinc-600">{t.estimate}</span>
          </div>
          {unread.messages.length === 0 ? (
            <p className="text-xs text-zinc-500 mt-1">{t.noUnread}</p>
          ) : (
            <ul className="mt-2 space-y-1">
              {unread.messages.map((message) => (
                <li key={message.id} className="text-xs text-zinc-400 truncate">
                  <span className="text-zinc-200">{message.subject || '(no subject)'}</span>
                  {message.from && <span className="text-zinc-600"> — {message.from}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="mt-3">
        <div className="flex items-center gap-2">
          <CalendarDays className="w-3.5 h-3.5 text-zinc-400" />
          <span className="text-xs text-zinc-300">{t.events}</span>
        </div>
        {events.length === 0 ? (
          <p className="text-xs text-zinc-500 mt-1">{t.noEvents}</p>
        ) : (
          <ul className="mt-2 space-y-1">
            {events.slice(0, 10).map((event) => (
              <li key={event.id} className="text-xs text-zinc-400 truncate">
                <span className="text-zinc-600">{formatWhen(lang, event.start)}</span>{' '}
                <span className="text-zinc-200">{event.summary}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => void prepareDraft()}
          disabled={draftState === 'working' || loading || Boolean(error) || !accountEmail}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-200 text-xs"
        >
          {draftState === 'working' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <FileText className="w-3.5 h-3.5" />
          )}
          <span>{draftState === 'working' ? t.drafting : t.draft}</span>
        </button>
        {draftState === 'done' && (
          <span className="text-xs text-emerald-400" role="status">
            {t.drafted}
          </span>
        )}
      </div>
    </section>
  );
}
