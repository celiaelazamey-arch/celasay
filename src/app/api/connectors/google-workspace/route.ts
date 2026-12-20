import { NextRequest, NextResponse } from 'next/server';
import { getGoogleDriveConfig } from '@/lib/googleDriveConnector';
import {
  createGmailDraft,
  getGoogleWorkspaceStatus,
  listCalendarEvents,
  listGmailMessages,
  listUnreadGmail,
  readGoogleDoc,
  readGoogleSheet,
  readGoogleSlides,
  resolveGoogleWorkspaceAccessToken,
  type GoogleWorkspaceService,
} from '@/lib/googleWorkspaceConnector';
import { checkCookieSameOrigin } from '@/lib/csrfGuard';
import { recordConnectorRateLimit } from '@/lib/connectorMetrics';
import { operationalAudit } from '@/lib/operationalAudit';
import { enforceRateLimit } from '@/lib/rateLimit';
import { requireUser } from '@/lib/requireAuth';
import { DEFAULT_MAX_BODY_BYTES, payloadTooLargeResponse, readJsonBodyWithLimit, requestBodyTimeoutResponse } from '@/lib/bodyGuard';

const RESOURCE_ID_RE = /^[A-Za-z0-9_-]{10,200}$/;
// `unread` يقيس البريد غير المقروء بنفس صلاحية gmail.readonly — لا صلاحية جديدة.
const SERVICES = new Set<GoogleWorkspaceService | 'unread'>([
  'gmail',
  'unread',
  'calendar',
  'docs',
  'sheets',
  'slides',
]);

function privateJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

function parseService(value: string | null): GoogleWorkspaceService | 'unread' | null {
  return value && SERVICES.has(value as GoogleWorkspaceService | 'unread')
    ? (value as GoogleWorkspaceService | 'unread')
    : null;
}

function validResourceId(value: string): boolean {
  return RESOURCE_ID_RE.test(value);
}

function columnNumber(column: string): number {
  let value = 0;
  for (const char of column.toUpperCase()) value = value * 26 + char.charCodeAt(0) - 64;
  return value;
}

/** Bounded A1 ranges only: at most 100 rows and 30 columns. */
function validSheetRange(value: string): boolean {
  const match = value.match(/^(?:(?:'[^'\r\n]{1,80}'|[A-Za-z0-9_ -]{1,80})!)?([A-Za-z]{1,3})([1-9]\d{0,2}):([A-Za-z]{1,3})([1-9]\d{0,2})$/);
  if (!match) return false;
  const firstColumn = columnNumber(match[1]);
  const firstRow = Number(match[2]);
  const lastColumn = columnNumber(match[3]);
  const lastRow = Number(match[4]);
  return (
    firstColumn > 0 &&
    lastColumn >= firstColumn &&
    lastColumn - firstColumn + 1 <= 30 &&
    lastRow >= firstRow &&
    lastRow - firstRow + 1 <= 100
  );
}

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const finish = <T extends Response>(response: T): T =>
    auth.applyCookies ? auth.applyCookies(response) : response;

  const serviceValue = req.nextUrl.searchParams.get('service');
  const rateLimitedService = parseService(serviceValue);
  const limit = await enforceRateLimit(`google-workspace-read:${auth.user.id}`, 60, 60_000);
  if (!limit.ok) {
    // عدّاد المعدّل يسجّل **موصلًا**، لا اسم مسار: `unread` يستهلك ميزانية gmail.
    if (rateLimitedService) {
      recordConnectorRateLimit(rateLimitedService === 'unread' ? 'gmail' : rateLimitedService);
    }
    return finish(
      privateJson(
        { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
        429
      )
    );
  }

  const cfg = getGoogleDriveConfig();

  if (!serviceValue || serviceValue === 'status') {
    if (!cfg.configured) {
      return finish(
        privateJson({
          ok: true,
          configured: false,
          connected: false,
          fullyGranted: false,
          accountEmail: null,
          services: { gmail: false, calendar: false, docs: false, sheets: false, slides: false },
          missingScopes: [],
        })
      );
    }
    try {
      const status = await getGoogleWorkspaceStatus(auth.user.id);
      return finish(
        privateJson({
          ok: true,
          configured: true,
          connected: Boolean(status.record),
          fullyGranted: Boolean(status.record) && status.missingScopes.length === 0,
          accountEmail: status.record?.account_email ?? null,
          services: status.services,
          missingScopes: status.missingScopes,
          updatedAt: status.record?.updated_at ?? null,
        })
      );
    } catch {
      return finish(privateJson({ ok: false, error: 'status-unavailable' }, 503));
    }
  }

  const service = parseService(serviceValue);
  if (!service) return finish(privateJson({ ok: false, error: 'invalid-service' }, 400));
  if (!cfg.configured) {
    return finish(privateJson({ ok: false, error: 'google-workspace-not-configured' }, 503));
  }

  try {
    // `unread` خدمة قراءة جديدة لكنها تستهلك نفس منحة gmail — نمرّر الخدمة
    // المالكة للصلاحية لا اسم المسار، وإلا بحث المحلّل عن منحة غير موجودة.
    const scopeService: GoogleWorkspaceService = service === 'unread' ? 'gmail' : service;
    const resolved = await resolveGoogleWorkspaceAccessToken(auth.user.id, scopeService);
    if (!resolved) {
      const status = await getGoogleWorkspaceStatus(auth.user.id);
      return finish(
        privateJson(
          {
            ok: false,
            error: status.record ? 'insufficient-google-scope' : 'google-workspace-not-connected',
            reconnectUrl: '/api/connectors/google-drive/connect?workspace=1',
          },
          409
        )
      );
    }

    let data: unknown;
    if (service === 'unread') {
      const limitParam = Number.parseInt(req.nextUrl.searchParams.get('limit') || '5', 10);
      const limit = Number.isFinite(limitParam) ? limitParam : 5;
      data = await listUnreadGmail(resolved.accessToken, limit);
    } else if (service === 'gmail') {
      data = { messages: await listGmailMessages(resolved.accessToken) };
    } else if (service === 'calendar') {
      data = { events: await listCalendarEvents(resolved.accessToken) };
    } else {
      const id = (req.nextUrl.searchParams.get('id') || '').trim();
      if (!validResourceId(id)) {
        return finish(privateJson({ ok: false, error: 'invalid-resource-id' }, 400));
      }
      if (service === 'docs') {
        data = { document: await readGoogleDoc(resolved.accessToken, id) };
      } else if (service === 'sheets') {
        const range = (req.nextUrl.searchParams.get('range') || 'A1:Z100').trim();
        if (!validSheetRange(range)) {
          return finish(privateJson({ ok: false, error: 'invalid-sheet-range' }, 400));
        }
        data = { sheet: await readGoogleSheet(resolved.accessToken, id, range) };
      } else {
        data = { presentation: await readGoogleSlides(resolved.accessToken, id) };
      }
    }

    return finish(privateJson({ ok: true, service, ...(data as Record<string, unknown>) }));
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    return finish(
      privateJson(
        { ok: false, error: code === 'invalid-draft' ? code : 'google-workspace-upstream-failed' },
        code === 'invalid-draft' ? 400 : 502
      )
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const finish = <T extends Response>(response: T): T =>
    auth.applyCookies ? auth.applyCookies(response) : response;

  const csrf = checkCookieSameOrigin(req);
  if (!csrf.ok) {
    return finish(privateJson({ ok: false, error: `csrf-${csrf.reason}` }, 403));
  }

  const limit = await enforceRateLimit(`google-workspace-write:${auth.user.id}`, 10, 60_000);
  if (!limit.ok) {
    recordConnectorRateLimit('gmail');
    return finish(
      privateJson(
        { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
        429
      )
    );
  }

  const bodyRead = await readJsonBodyWithLimit(req, DEFAULT_MAX_BODY_BYTES);
  if (!bodyRead.ok) {
    if (bodyRead.reason === 'payload-too-large') {
      return finish(payloadTooLargeResponse(bodyRead.maxBytes));
    }
    if (bodyRead.reason === 'timeout') {
      return finish(requestBodyTimeoutResponse());
    }
    return finish(privateJson({ ok: false, error: 'invalid-json' }, 400));
  }
  const parsed = bodyRead.body;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return finish(privateJson({ ok: false, error: 'invalid-json' }, 400));
  }
  const body = parsed as Record<string, unknown>;

  if (body.action !== 'create-gmail-draft') {
    return finish(privateJson({ ok: false, error: 'unsupported-action' }, 400));
  }

  const cfg = getGoogleDriveConfig();
  if (!cfg.configured) {
    return finish(privateJson({ ok: false, error: 'google-workspace-not-configured' }, 503));
  }

  try {
    const resolved = await resolveGoogleWorkspaceAccessToken(auth.user.id, 'gmail');
    if (!resolved) {
      return finish(
        privateJson(
          {
            ok: false,
            error: 'gmail-compose-scope-required',
            reconnectUrl: '/api/connectors/google-drive/connect?workspace=1',
          },
          409
        )
      );
    }
    const draft = await createGmailDraft(resolved.accessToken, {
      to: typeof body.to === 'string' ? body.to : '',
      subject: typeof body.subject === 'string' ? body.subject : '',
      body: typeof body.body === 'string' ? body.body : '',
    });
    operationalAudit({
      component: 'google-workspace',
      action: 'draft-created',
      outcome: 'succeeded',
      count: 1,
    });
    return finish(privateJson({ ok: true, service: 'gmail', action: 'draft-created', draft }));
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    return finish(
      privateJson(
        { ok: false, error: code === 'invalid-draft' ? code : 'google-workspace-upstream-failed' },
        code === 'invalid-draft' ? 400 : 502
      )
    );
  }
}
