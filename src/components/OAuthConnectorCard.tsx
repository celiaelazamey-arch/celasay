'use client';

import React from 'react';
import { RefreshCw, Unlink } from 'lucide-react';
import type { Language } from '@/types/arena';

/** Normalized OAuth status shape returned by every /api/connectors/<name>/status. */
export interface OAuthConnectorStatus {
  ok?: boolean;
  configured?: boolean;
  connected?: boolean;
  accountEmail?: string | null;
  updatedAt?: string | null;
}

export const CHECKING_STATUS_MESSAGE: Record<Language, string> = {
  ar: 'جارٍ التحقق من الحالة…',
  en: 'Checking status…',
};

/**
 * Relative "last updated" rendering for a connector's `updatedAt`. Returns
 * null for missing/invalid timestamps so the card simply omits the line
 * instead of printing a fabricated time.
 */
export function formatUpdatedAt(iso: string | null | undefined, lang: Language): string | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return null;
  const diffSec = Math.round((at - Date.now()) / 1000);
  const abs = Math.abs(diffSec);
  const fmt = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
  if (abs >= 86400) return fmt.format(Math.round(diffSec / 86400), 'day');
  if (abs >= 3600) return fmt.format(Math.round(diffSec / 3600), 'hour');
  if (abs >= 60) return fmt.format(Math.round(diffSec / 60), 'minute');
  return fmt.format(diffSec, 'second');
}

/** Visible, announced failures for one card: status-probe or disconnect. */
export function ConnectorAlerts({ messages }: { messages: (string | null | undefined)[] }) {
  return (
    <>
      {messages
        .filter((m): m is string => Boolean(m))
        .map((message) => (
          <div key={message} role="alert" className="text-[11px] text-red-400">
            ⚠ {message}
          </div>
        ))}
    </>
  );
}

/** Per-connector status refresh: re-fetches this card's status only. */
export function ReCheckButton({
  label,
  refreshing,
  disabled,
  onClick,
}: {
  label: string;
  refreshing: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || refreshing}
      aria-busy={refreshing}
      className="inline-flex items-center gap-1 px-3 py-2 rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-60 text-xs font-semibold transition"
    >
      <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
      <span>{label}</span>
    </button>
  );
}

export interface LocalizedText {
  ar: string;
  en: string;
}

export interface OAuthConnectorCardProps {
  lang: Language;
  /** Icon shown next to the title and inside the connect controls. */
  icon: React.ReactNode;
  title: { connected: LocalizedText; disconnected: LocalizedText };
  connectLabel: LocalizedText;
  unconfiguredMessage: LocalizedText;
  hint: LocalizedText;
  accountFallback: string;
  status: OAuthConnectorStatus | null;
  statusError?: string | null;
  disconnectError?: string | null;
  disconnectBusy: boolean;
  refreshing: boolean;
  /** 'red' is the Notion accent; the other connectors use the dark accent. */
  variant: 'red' | 'dark';
  connectHref: string;
  recheckLabel: LocalizedText;
  onDisconnect: () => void;
  onRecheck: () => void;
  /** Extra controls shown next to Disconnect while connected (e.g. Dropbox identity). */
  extraConnectedActions?: React.ReactNode;
  /** Content rendered inside the flex row after the actions (e.g. Linear issues). */
  footer?: React.ReactNode;
}

/**
 * Unified OAuth connector card. One state machine for every provider that
 * follows the status/connect/disconnect contract: loading → error →
 * unconfigured → connect link, connected → disconnect, plus an honest
 * last-updated line and announced failures. Providers with richer surfaces
 * (Google Drive) keep their own card.
 */
export default function OAuthConnectorCard({
  lang,
  icon,
  title,
  connectLabel,
  unconfiguredMessage,
  hint,
  accountFallback,
  status,
  statusError,
  disconnectError,
  disconnectBusy,
  refreshing,
  variant,
  connectHref,
  recheckLabel,
  onDisconnect,
  onRecheck,
  extraConnectedActions,
  footer,
}: OAuthConnectorCardProps) {
  const primaryButtonClass =
    variant === 'red'
      ? 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-brand-red-500 hover:bg-brand-red-400 text-white text-xs font-semibold transition'
      : 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold transition';
  const disabledButtonClass =
    variant === 'red'
      ? 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-brand-red-500 disabled:opacity-50 text-white text-xs font-semibold'
      : 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-zinc-900 dark:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold';

  return (
    <div
      className={`rounded border p-4 space-y-3 ${
        status?.connected
          ? 'border-emerald-500/35 bg-emerald-500/[0.05]'
          : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0f1219]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div
            className={`flex items-center gap-2 text-xs font-bold ${
              status?.connected ? 'text-emerald-400' : 'text-zinc-700 dark:text-zinc-200'
            }`}
          >
            {icon}
            <span>
              {status?.connected
                ? lang === 'ar'
                  ? title.connected.ar
                  : title.connected.en
                : lang === 'ar'
                ? title.disconnected.ar
                : title.disconnected.en}
            </span>
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
            {status?.connected
              ? status.accountEmail || accountFallback
              : statusError
              ? null
              : !status
              ? CHECKING_STATUS_MESSAGE[lang]
              : status.configured === false
              ? lang === 'ar'
                ? unconfiguredMessage.ar
                : unconfiguredMessage.en
              : lang === 'ar'
              ? hint.ar
              : hint.en}
          </div>
          {status?.connected && formatUpdatedAt(status.updatedAt, lang) && (
            <div className="text-[10px] text-zinc-500 dark:text-zinc-500">
              {lang === 'ar' ? 'آخر تحديث' : 'Last updated'}:{' '}
              {formatUpdatedAt(status.updatedAt, lang)}
            </div>
          )}
          <ConnectorAlerts messages={[statusError, disconnectError]} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {status?.connected ? (
            <>
              <button
                type="button"
                onClick={onDisconnect}
                disabled={disconnectBusy}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-md border border-brand-red-500/40 text-brand-red-400 hover:bg-brand-red-500/10 text-xs font-semibold transition"
              >
                <Unlink className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'فصل' : 'Disconnect'}</span>
              </button>
              {extraConnectedActions}
            </>
          ) : !status && !statusError ? (
            <button
              type="button"
              disabled
              aria-busy="true"
              className={disabledButtonClass}
            >
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              <span>{CHECKING_STATUS_MESSAGE[lang]}</span>
            </button>
          ) : statusError ? null : status?.configured === false ? (
            <button type="button" disabled className={disabledButtonClass}>
              {icon}
              <span>{lang === 'ar' ? connectLabel.ar : connectLabel.en}</span>
            </button>
          ) : (
            <a href={connectHref} className={primaryButtonClass}>
              {icon}
              <span>{lang === 'ar' ? connectLabel.ar : connectLabel.en}</span>
            </a>
          )}
          <ReCheckButton
            label={lang === 'ar' ? recheckLabel.ar : recheckLabel.en}
            refreshing={refreshing}
            disabled={!status && !statusError}
            onClick={onRecheck}
          />
        </div>
        {footer}
      </div>
    </div>
  );
}
