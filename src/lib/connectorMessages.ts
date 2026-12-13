import type { Language } from '@/types/arena';

/**
 * Connector callback errors, allowlisted.
 *
 * Same boundary as `?auth_error=`: the value arrives in a redirect URL, so the
 * sender controls it. Two sources exist today:
 *
 * 1. Codes this application emits itself (see the connector_error= values in
 *    src/app/api/connectors/<provider>/callback/route.ts).
 * 2. A provider's own `error` description, which the callback forwards
 *    verbatim (`oauthErr.slice(0, 120)`).
 *
 * Only (1) may be rendered. Anything else collapses to a fixed message, so a
 * crafted `?connector_error=` link cannot put a stranger's sentence — a fake
 * support notice, a phone number — inside the connectors dialog.
 */

const KNOWN_CODES = [
  'invalid_oauth_state',
  'missing_refresh_token',
  'dropbox_not_configured',
  'dropbox_connect_failed',
  'github_not_configured',
  'github_connect_failed',
  'google_drive_not_configured',
  'google_drive_connect_failed',
  'google_drive_account_changed',
  'linear_not_configured',
  'linear_connect_failed',
  'notion_not_configured',
  'notion_connect_failed',
] as const;

export type ConnectorErrorCode = (typeof KNOWN_CODES)[number] | 'unknown';

const KNOWN: ReadonlySet<string> = new Set(KNOWN_CODES);

export function isTrustedConnectorErrorCode(raw: string | null | undefined): boolean {
  return Boolean(raw) && KNOWN.has(String(raw).trim());
}

export function parseConnectorError(raw: string | null | undefined): ConnectorErrorCode {
  if (!raw) return 'unknown';
  const value = raw.trim();
  return KNOWN.has(value) ? (value as ConnectorErrorCode) : 'unknown';
}

const MESSAGES: Record<Language, Record<ConnectorErrorCode, string>> = {
  ar: {
    invalid_oauth_state: 'انتهت صلاحية طلب الربط أو أُلغي. ابدأ الربط من جديد.',
    missing_refresh_token: 'المزوّد لم يُمكّن الوصول الدائم. أعد الربط ووافق على الصلاحيات كاملة.',
    dropbox_not_configured: 'Dropbox غير مهيّأ على هذا الخادم.',
    dropbox_connect_failed: 'تعذّر إتمام ربط Dropbox. أعد المحاولة.',
    github_not_configured: 'GitHub غير مهيّأ على هذا الخادم.',
    github_connect_failed: 'تعذّر إتمام ربط GitHub. أعد المحاولة.',
    google_drive_not_configured: 'Google Drive غير مهيّأ على هذا الخادم.',
    google_drive_account_changed: 'تعذّر تأكيد تطابق حساب Google. استخدم الحساب المرتبط أو افصله أولًا.',
    google_drive_connect_failed: 'تعذّر إتمام ربط Google Drive. أعد المحاولة.',
    linear_not_configured: 'Linear غير مهيّأ على هذا الخادم.',
    linear_connect_failed: 'تعذّر إتمام ربط Linear. أعد المحاولة.',
    notion_not_configured: 'Notion غير مهيّأ على هذا الخادم.',
    notion_connect_failed: 'تعذّر إتمام ربط Notion. أعد المحاولة.',
    unknown: 'تعذّر إتمام ربط الموصّل. أعد المحاولة من قائمة الموصّلات.',
  },
  en: {
    invalid_oauth_state: 'The connection request expired or was cancelled. Start again.',
    missing_refresh_token: 'The provider did not grant lasting access. Reconnect and approve all scopes.',
    dropbox_not_configured: 'Dropbox is not configured on this server.',
    dropbox_connect_failed: 'Connecting Dropbox did not complete. Try again.',
    github_not_configured: 'GitHub is not configured on this server.',
    github_connect_failed: 'Connecting GitHub did not complete. Try again.',
    google_drive_not_configured: 'Google Drive is not configured on this server.',
    google_drive_account_changed: 'Google account mismatch. Use the linked account or disconnect it first.',
    google_drive_connect_failed: 'Connecting Google Drive did not complete. Try again.',
    linear_not_configured: 'Linear is not configured on this server.',
    linear_connect_failed: 'Connecting Linear did not complete. Try again.',
    notion_not_configured: 'Notion is not configured on this server.',
    notion_connect_failed: 'Connecting Notion did not complete. Try again.',
    unknown: 'The connector could not be linked. Try again from the connectors list.',
  },
};

export function connectorErrorMessage(raw: string | null | undefined, lang: Language): string {
  return MESSAGES[lang][parseConnectorError(raw)];
}
