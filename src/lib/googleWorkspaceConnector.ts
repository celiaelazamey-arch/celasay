import { readResponseTextWithLimit } from '@/lib/boundedResponse';
import { observeConnectorOperation } from '@/lib/connectorMetrics';
import {
  GOOGLE_CALENDAR_READONLY_SCOPE,
  GOOGLE_DOCS_READONLY_SCOPE,
  GOOGLE_GMAIL_COMPOSE_SCOPE,
  GOOGLE_GMAIL_READONLY_SCOPE,
  GOOGLE_SHEETS_READONLY_SCOPE,
  GOOGLE_SLIDES_READONLY_SCOPE,
  GOOGLE_WORKSPACE_SCOPES,
  getDriveConnectorRecord,
  resolveValidDriveAccessToken,
  type StoredConnectorRecord,
} from '@/lib/googleDriveConnector';

const UPSTREAM_TIMEOUT_MS = 8000;
const MAX_TEXT_CHARS = 20_000;
const MAX_UPSTREAM_JSON_BYTES = 2_000_000;

export type GoogleWorkspaceService = 'gmail' | 'calendar' | 'docs' | 'sheets' | 'slides';

export const GOOGLE_WORKSPACE_SERVICE_SCOPES: Record<GoogleWorkspaceService, readonly string[]> = {
  gmail: [GOOGLE_GMAIL_READONLY_SCOPE, GOOGLE_GMAIL_COMPOSE_SCOPE],
  calendar: [GOOGLE_CALENDAR_READONLY_SCOPE],
  docs: [GOOGLE_DOCS_READONLY_SCOPE],
  sheets: [GOOGLE_SHEETS_READONLY_SCOPE],
  slides: [GOOGLE_SLIDES_READONLY_SCOPE],
};

export function splitGoogleScopes(scope: string): Set<string> {
  return new Set(scope.split(/\s+/).map((item) => item.trim()).filter(Boolean));
}

export function missingGoogleScopes(
  grantedScope: string,
  required: readonly string[] = GOOGLE_WORKSPACE_SCOPES
): string[] {
  const granted = splitGoogleScopes(grantedScope);
  return required.filter((scope) => !granted.has(scope));
}

export function googleWorkspaceServiceGrants(scope: string): Record<GoogleWorkspaceService, boolean> {
  return {
    gmail: missingGoogleScopes(scope, GOOGLE_WORKSPACE_SERVICE_SCOPES.gmail).length === 0,
    calendar: missingGoogleScopes(scope, GOOGLE_WORKSPACE_SERVICE_SCOPES.calendar).length === 0,
    docs: missingGoogleScopes(scope, GOOGLE_WORKSPACE_SERVICE_SCOPES.docs).length === 0,
    sheets: missingGoogleScopes(scope, GOOGLE_WORKSPACE_SERVICE_SCOPES.sheets).length === 0,
    slides: missingGoogleScopes(scope, GOOGLE_WORKSPACE_SERVICE_SCOPES.slides).length === 0,
  };
}

export async function getGoogleWorkspaceStatus(userId: string): Promise<{
  record: StoredConnectorRecord | null;
  services: Record<GoogleWorkspaceService, boolean>;
  missingScopes: string[];
}> {
  const record = await getDriveConnectorRecord(userId);
  const scope = record?.scope || '';
  return {
    record,
    services: googleWorkspaceServiceGrants(scope),
    missingScopes: missingGoogleScopes(scope),
  };
}

export async function resolveGoogleWorkspaceAccessToken(
  userId: string,
  service: GoogleWorkspaceService
): Promise<{ accessToken: string; record: StoredConnectorRecord } | null> {
  const resolved = await resolveValidDriveAccessToken(userId);
  if (!resolved) return null;
  if (missingGoogleScopes(resolved.record.scope, GOOGLE_WORKSPACE_SERVICE_SCOPES[service]).length) {
    return null;
  }
  return resolved;
}

async function googleJson<T>(url: string, accessToken: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`google-workspace-upstream-${res.status}`);
  const text = await readResponseTextWithLimit(
    res,
    MAX_UPSTREAM_JSON_BYTES,
    'google-workspace-response-too-large'
  );
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error('google-workspace-invalid-json');
  }
}

function headerValue(
  headers: { name?: string; value?: string }[] | undefined,
  name: string
): string | null {
  const value = headers?.find((header) => header.name?.toLowerCase() === name.toLowerCase())?.value;
  return typeof value === 'string' ? value.slice(0, 500) : null;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string | null;
  from: string | null;
  subject: string | null;
  date: string | null;
  snippet: string;
}

async function listGmailMessagesUnobserved(accessToken: string): Promise<GmailMessageSummary[]> {
  const list = await googleJson<{ messages?: { id?: string; threadId?: string }[] }>(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=8&q=-in%3Aspam%20-in%3Atrash',
    accessToken
  );
  const refs = (Array.isArray(list.messages) ? list.messages : [])
    .filter((item): item is { id: string; threadId?: string } => Boolean(item?.id))
    .slice(0, 8);
  const messages = await Promise.all(
    refs.map((item) =>
      googleJson<{
        id?: string;
        threadId?: string;
        snippet?: string;
        payload?: { headers?: { name?: string; value?: string }[] };
      }>(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
          item.id
        )}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
        accessToken
      )
    )
  );
  return messages.map((message, index) => ({
    id: String(message.id || refs[index].id),
    threadId: message.threadId ? String(message.threadId) : null,
    from: headerValue(message.payload?.headers, 'From'),
    subject: headerValue(message.payload?.headers, 'Subject'),
    date: headerValue(message.payload?.headers, 'Date'),
    snippet: String(message.snippet || '').slice(0, 500),
  }));
}

export function listGmailMessages(accessToken: string): Promise<GmailMessageSummary[]> {
  return observeConnectorOperation('gmail', 'read', () =>
    listGmailMessagesUnobserved(accessToken)
  );
}

/** ملخص بريد غير مقروء: عدد دقيق + عيّنة، لا خلط بينهما. */
export interface UnreadMailDigest {
  /** عدد الرسائل غير المقروءة كما يعيده Gmail نفسه (resultSizeEstimate). */
  unreadCount: number;
  /** أول رسائل غير مقروءة فقط — لا رسائل مقروءة تتسلل إلى قائمة «غير مقروءة». */
  messages: GmailMessageSummary[];
}

const UNREAD_QUERY = 'is%3Aunread%20-in%3Aspam%20-in%3Atrash';

async function listUnreadGmailUnobserved(
  accessToken: string,
  limit: number
): Promise<UnreadMailDigest> {
  const capped = Math.min(Math.max(limit, 1), 10);
  const list = await googleJson<{
    messages?: { id?: string; threadId?: string }[];
    resultSizeEstimate?: number;
  }>(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${capped}&q=${UNREAD_QUERY}`,
    accessToken
  );
  const refs = (Array.isArray(list.messages) ? list.messages : [])
    .filter((item): item is { id: string; threadId?: string } => Boolean(item?.id))
    .slice(0, capped);
  const messages = await Promise.all(
    refs.map((item) =>
      googleJson<{
        id?: string;
        threadId?: string;
        snippet?: string;
        payload?: { headers?: { name?: string; value?: string }[] };
      }>(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
          item.id
        )}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
        accessToken
      )
    )
  );
  const summarised = messages.map((message, index) => ({
    id: String(message.id || refs[index].id),
    threadId: message.threadId ? String(message.threadId) : null,
    from: headerValue(message.payload?.headers, 'From'),
    subject: headerValue(message.payload?.headers, 'Subject'),
    date: headerValue(message.payload?.headers, 'Date'),
    snippet: String(message.snippet || '').slice(0, 500),
  }));
  // `resultSizeEstimate` is an estimate by Google's own naming. Report the
  // count we can actually see when it disagrees, so the number is never
  // larger than the evidence behind it.
  const estimate =
    typeof list.resultSizeEstimate === 'number' && Number.isFinite(list.resultSizeEstimate)
      ? Math.max(0, Math.trunc(list.resultSizeEstimate))
      : refs.length;
  return { unreadCount: Math.max(estimate, summarised.length), messages: summarised };
}

export function listUnreadGmail(
  accessToken: string,
  limit = 5
): Promise<UnreadMailDigest> {
  return observeConnectorOperation('gmail', 'read', () =>
    listUnreadGmailUnobserved(accessToken, limit)
  );
}

function safeMailHeader(value: string, max: number): string {
  return value.replace(/[\r\n]+/g, ' ').trim().slice(0, max);
}

async function createGmailDraftUnobserved(
  accessToken: string,
  input: { to: string; subject: string; body: string }
): Promise<{ id: string; messageId: string | null }> {
  const to = safeMailHeader(input.to, 320);
  const subject = safeMailHeader(input.subject, 500);
  const body = input.body.replace(/\u0000/g, '').slice(0, MAX_TEXT_CHARS);
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || !subject || !body.trim()) {
    throw new Error('invalid-draft');
  }
  const mime = [
    `To: ${to}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    body,
  ].join('\r\n');
  const result = await googleJson<{ id?: string; message?: { id?: string } }>(
    'https://gmail.googleapis.com/gmail/v1/users/me/drafts',
    accessToken,
    { method: 'POST', body: JSON.stringify({ message: { raw: Buffer.from(mime).toString('base64url') } }) }
  );
  if (!result.id) throw new Error('gmail-draft-response-invalid');
  return { id: result.id, messageId: result.message?.id || null };
}

export function createGmailDraft(
  accessToken: string,
  input: { to: string; subject: string; body: string }
): Promise<{ id: string; messageId: string | null }> {
  return observeConnectorOperation('gmail', 'write', () =>
    createGmailDraftUnobserved(accessToken, input)
  );
}

export interface CalendarEventSummary {
  id: string;
  summary: string;
  start: string | null;
  end: string | null;
  htmlLink: string | null;
}

async function listCalendarEventsUnobserved(accessToken: string): Promise<CalendarEventSummary[]> {
  const params = new URLSearchParams({
    maxResults: '10',
    singleEvents: 'true',
    orderBy: 'startTime',
    timeMin: new Date().toISOString(),
  });
  const result = await googleJson<{
    items?: {
      id?: string;
      summary?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
      htmlLink?: string;
    }[];
  }>(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`, accessToken);
  return (Array.isArray(result.items) ? result.items : []).slice(0, 10).map((event) => ({
    id: String(event.id || ''),
    summary: String(event.summary || '(untitled)').slice(0, 500),
    start: event.start?.dateTime || event.start?.date || null,
    end: event.end?.dateTime || event.end?.date || null,
    htmlLink: event.htmlLink || null,
  }));
}

export function listCalendarEvents(accessToken: string): Promise<CalendarEventSummary[]> {
  return observeConnectorOperation('calendar', 'read', () =>
    listCalendarEventsUnobserved(accessToken)
  );
}

function collectDocsText(value: unknown, output: string[]): void {
  if (!value || output.join('').length >= MAX_TEXT_CHARS) return;
  if (Array.isArray(value)) {
    for (const item of value) collectDocsText(item, output);
    return;
  }
  if (typeof value !== 'object') return;
  const object = value as Record<string, unknown>;
  const textRun = object.textRun as { content?: unknown } | undefined;
  if (typeof textRun?.content === 'string') output.push(textRun.content);
  for (const [key, child] of Object.entries(object)) {
    if (key !== 'textRun') collectDocsText(child, output);
  }
}

async function readGoogleDocUnobserved(
  accessToken: string,
  documentId: string
): Promise<{ id: string; title: string; text: string }> {
  const result = await googleJson<{ documentId?: string; title?: string; body?: unknown }>(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`,
    accessToken
  );
  const chunks: string[] = [];
  collectDocsText(result.body, chunks);
  return {
    id: String(result.documentId || documentId),
    title: String(result.title || 'Untitled document').slice(0, 500),
    text: chunks.join('').slice(0, MAX_TEXT_CHARS),
  };
}

export function readGoogleDoc(
  accessToken: string,
  documentId: string
): Promise<{ id: string; title: string; text: string }> {
  return observeConnectorOperation('docs', 'read', () =>
    readGoogleDocUnobserved(accessToken, documentId)
  );
}

async function readGoogleSheetUnobserved(
  accessToken: string,
  spreadsheetId: string,
  range: string
): Promise<{ range: string; values: string[][] }> {
  const result = await googleJson<{ range?: string; values?: unknown[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(range)}`,
    accessToken
  );
  const rows = (Array.isArray(result.values) ? result.values : []).slice(0, 100).map((row) =>
    (Array.isArray(row) ? row : []).slice(0, 30).map((cell) => String(cell ?? '').slice(0, 1000))
  );
  return { range: String(result.range || range).slice(0, 500), values: rows };
}

export function readGoogleSheet(
  accessToken: string,
  spreadsheetId: string,
  range: string
): Promise<{ range: string; values: string[][] }> {
  return observeConnectorOperation('sheets', 'read', () =>
    readGoogleSheetUnobserved(accessToken, spreadsheetId, range)
  );
}

function collectSlidesText(value: unknown, output: string[]): void {
  if (!value || output.join('').length >= MAX_TEXT_CHARS) return;
  if (Array.isArray(value)) {
    for (const item of value) collectSlidesText(item, output);
    return;
  }
  if (typeof value !== 'object') return;
  const object = value as Record<string, unknown>;
  const textRun = object.textRun as { content?: unknown } | undefined;
  if (typeof textRun?.content === 'string') output.push(textRun.content);
  for (const [key, child] of Object.entries(object)) {
    if (key !== 'textRun') collectSlidesText(child, output);
  }
}

async function readGoogleSlidesUnobserved(
  accessToken: string,
  presentationId: string
): Promise<{ id: string; title: string; slides: number; text: string }> {
  const result = await googleJson<{
    presentationId?: string;
    title?: string;
    slides?: unknown[];
  }>(
    `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(presentationId)}`,
    accessToken
  );
  const chunks: string[] = [];
  collectSlidesText(result.slides, chunks);
  return {
    id: String(result.presentationId || presentationId),
    title: String(result.title || 'Untitled presentation').slice(0, 500),
    slides: Array.isArray(result.slides) ? result.slides.length : 0,
    text: chunks.join('\n').slice(0, MAX_TEXT_CHARS),
  };
}

export function readGoogleSlides(
  accessToken: string,
  presentationId: string
): Promise<{ id: string; title: string; slides: number; text: string }> {
  return observeConnectorOperation('slides', 'read', () =>
    readGoogleSlidesUnobserved(accessToken, presentationId)
  );
}
