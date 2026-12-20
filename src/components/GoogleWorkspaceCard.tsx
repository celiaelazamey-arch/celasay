'use client';

import React, { useEffect, useState } from 'react';
import { CalendarDays, FileText, Mail, Presentation, RefreshCw, Sheet } from 'lucide-react';
import type { Language } from '@/types/arena';

export interface GoogleWorkspaceStatus {
  ok?: boolean;
  configured?: boolean;
  connected?: boolean;
  fullyGranted?: boolean;
  accountEmail?: string | null;
  services?: Record<'gmail' | 'calendar' | 'docs' | 'sheets' | 'slides', boolean>;
  error?: string;
}

function resourceId(value: string): string {
  const trimmed = value.trim();
  if (/^[A-Za-z0-9_-]{10,200}$/.test(trimmed)) return trimmed;
  const match = trimmed.match(/\/(?:document|spreadsheets|presentation)\/d\/([A-Za-z0-9_-]{10,200})/);
  return match?.[1] || '';
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  return (await res.json().catch(() => ({ error: `http-${res.status}` }))) as Record<string, unknown>;
}

export default function GoogleWorkspaceCard({
  lang,
  onStatusChange,
}: {
  lang: Language;
  onStatusChange?: (status: GoogleWorkspaceStatus) => void;
}) {
  const ar = lang === 'ar';
  const [status, setStatus] = useState<GoogleWorkspaceStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resource, setResource] = useState('');
  const [sheetRange, setSheetRange] = useState('A1:Z100');
  const [draft, setDraft] = useState({ to: '', subject: '', body: '' });

  const refreshStatus = async () => {
    try {
      const res = await fetch('/api/connectors/google-workspace?service=status', {
        cache: 'no-store',
      });
      const next = (await res.json()) as GoogleWorkspaceStatus;
      setStatus(next);
      onStatusChange?.(next);
    } catch {
      const next = { ok: false, error: 'network-error' };
      setStatus(next);
      onStatusChange?.(next);
    }
  };

  useEffect(() => {
    let cancelled = false;
    fetch('/api/connectors/google-workspace?service=status', { cache: 'no-store' })
      .then((response) => response.json() as Promise<GoogleWorkspaceStatus>)
      .then((data) => {
        if (!cancelled) {
          setStatus(data);
          onStatusChange?.(data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          const next = { ok: false, error: 'network-error' };
          setStatus(next);
          onStatusChange?.(next);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [onStatusChange]);

  const load = async (service: 'gmail' | 'calendar' | 'docs' | 'sheets' | 'slides') => {
    setBusy(service);
    setError(null);
    setResult(null);
    try {
      const params = new URLSearchParams({ service });
      if (service === 'docs' || service === 'sheets' || service === 'slides') {
        const id = resourceId(resource);
        if (!id) {
          setError(ar ? 'أدخل رابطًا أو معرّفًا صالحًا للمورد.' : 'Enter a valid resource URL or ID.');
          return;
        }
        params.set('id', id);
        if (service === 'sheets') params.set('range', sheetRange);
      }
      const res = await fetch(`/api/connectors/google-workspace?${params}`, { cache: 'no-store' });
      const data = await readJson(res);
      if (!res.ok) throw new Error(String(data.error || `http-${res.status}`));
      setResult(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'request-failed');
    } finally {
      setBusy(null);
    }
  };

  const createDraft = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy('draft');
    setError(null);
    setResult(null);
    try {
      const res = await fetch('/api/connectors/google-workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create-gmail-draft', ...draft }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(String(data.error || `http-${res.status}`));
      setResult(data);
      setDraft({ to: '', subject: '', body: '' });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'request-failed');
    } finally {
      setBusy(null);
    }
  };

  const services = status?.services;
  // A partial OAuth grant should not block services the user already approved.
  const ready = status?.configured && status?.connected;
  const serviceButtons = [
    { id: 'gmail' as const, label: ar ? 'آخر الرسائل' : 'Latest mail', Icon: Mail },
    { id: 'calendar' as const, label: ar ? 'الأحداث القادمة' : 'Upcoming events', Icon: CalendarDays },
    { id: 'docs' as const, label: ar ? 'قراءة المستند' : 'Read document', Icon: FileText },
    { id: 'sheets' as const, label: ar ? 'قراءة النطاق' : 'Read range', Icon: Sheet },
    { id: 'slides' as const, label: ar ? 'قراءة العرض' : 'Read deck', Icon: Presentation },
  ];

  return (
    <section className="rounded-2xl border border-blue-500/30 bg-blue-500/[0.04] p-4 space-y-3" aria-label="Google Workspace">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className={`text-xs font-bold ${ready ? 'text-emerald-400' : 'text-blue-400'}`}>
            Google Workspace — {ready ? (status?.fullyGranted ? (ar ? 'جاهز' : 'Ready') : ar ? 'متصل — صلاحيات جزئية' : 'Connected — partial access') : ar ? 'موافقة تدريجية' : 'Incremental consent'}
          </div>
          <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400 max-w-2xl">
            {ar
              ? 'Gmail: قراءة وإنشاء مسودة فقط بلا إرسال. Calendar وDocs وSheets وSlides: قراءة فقط. الرموز مشفّرة ولا تعود للمتصفح.'
              : 'Gmail: read and create drafts only, never send. Calendar, Docs, Sheets, and Slides: read-only. Tokens stay encrypted and never reach the browser.'}
          </p>
          {status?.accountEmail ? (
            <div className="mt-1 text-[11px] font-mono text-zinc-400">{status.accountEmail}</div>
          ) : null}
        </div>
        {(!ready || !status?.fullyGranted) ? (
          status?.configured === false ? (
            <button disabled className="rounded-md bg-brand-red-500 px-3 py-2 text-xs font-semibold text-white opacity-50">
              {ar ? 'يلزم إعداد Google OAuth' : 'Google OAuth setup required'}
            </button>
          ) : (
            <a href="/api/connectors/google-drive/connect?workspace=1" className="rounded-xl bg-brand-red-500 hover:bg-brand-red-400 px-3 py-2 text-xs font-semibold text-white transition">
              {status?.connected
                ? ar ? 'ترقية الصلاحيات الآمنة' : 'Upgrade safe permissions'
                : ar ? 'ربط Google Workspace' : 'Connect Google Workspace'}
            </a>
          )
        ) : (
          <button type="button" onClick={() => void refreshStatus()} className="inline-flex items-center gap-1 rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 py-2 text-xs">
            <RefreshCw className="h-3.5 w-3.5" /> {ar ? 'إعادة الفحص' : 'Re-check'}
          </button>
        )}
      </div>

      {services ? (
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(services).map(([name, granted]) => (
            <span key={name} className={`rounded-full px-2 py-1 text-[10px] font-medium ${granted ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'}`}>
              {granted ? '✓' : '○'} {name}
            </span>
          ))}
        </div>
      ) : null}

      {ready ? (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              value={resource}
              onChange={(event) => setResource(event.target.value)}
              placeholder={ar ? 'رابط/معرّف Docs أو Sheets أو Slides' : 'Docs, Sheets, or Slides URL/ID'}
              className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white/70 dark:bg-zinc-950 px-3 py-2 text-xs outline-none"
            />
            <input
              value={sheetRange}
              onChange={(event) => setSheetRange(event.target.value)}
              placeholder="A1:Z100"
              className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white/70 dark:bg-zinc-950 px-3 py-2 text-xs font-mono outline-none"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {serviceButtons.map(({ id, label, Icon }) => (
              <button key={id} type="button" disabled={Boolean(busy) || !services?.[id]} title={!services?.[id] ? (ar ? 'تحتاج إلى الموافقة على صلاحية هذه الخدمة' : 'Approve this service permission to use it') : undefined} onClick={() => void load(id)} className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 py-2 text-xs hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50">
                <Icon className="h-3.5 w-3.5" /> {busy === id ? '…' : label}
              </button>
            ))}
          </div>

          <form onSubmit={createDraft} className="grid gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 p-3">
            <div className="text-[11px] font-bold">{ar ? 'إنشاء مسودة Gmail — لا يوجد زر إرسال' : 'Create Gmail draft — there is no send action'}</div>
            <div className="grid gap-2 sm:grid-cols-2">
              <input required type="email" value={draft.to} onChange={(event) => setDraft((value) => ({ ...value, to: event.target.value }))} placeholder={ar ? 'إلى' : 'To'} className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2.5 py-2 text-xs" />
              <input required value={draft.subject} onChange={(event) => setDraft((value) => ({ ...value, subject: event.target.value }))} placeholder={ar ? 'الموضوع' : 'Subject'} className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2.5 py-2 text-xs" />
            </div>
            <textarea required value={draft.body} onChange={(event) => setDraft((value) => ({ ...value, body: event.target.value }))} placeholder={ar ? 'نص المسودة' : 'Draft body'} rows={3} className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2.5 py-2 text-xs" />
            <button disabled={Boolean(busy) || !services?.gmail} className="justify-self-start rounded-md border border-brand-red-500/50 px-3 py-2 text-xs font-semibold text-brand-red-600 transition hover:bg-brand-red-500/10 disabled:opacity-50 dark:text-brand-red-400">
              {busy === 'draft' ? '…' : ar ? 'حفظ كمسودة فقط' : 'Save draft only'}
            </button>
          </form>
        </>
      ) : null}

      {error ? <div role="alert" className="text-[11px] text-red-400">⚠ {error}</div> : null}
      {result ? (
        <pre className="max-h-64 overflow-auto rounded-xl bg-zinc-950 p-3 text-[10px] leading-relaxed text-zinc-300" dir="ltr">
          {JSON.stringify(result, null, 2)}
        </pre>
      ) : null}
    </section>
  );
}
