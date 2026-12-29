import { NextRequest, NextResponse } from 'next/server';
import {
  AUTH_MAX_BODY_BYTES,
  checkRequestBodySize,
  payloadTooLargeResponse,
  readJsonBodyWithLimit,
  requestBodyTimeoutResponse,
} from '@/lib/bodyGuard';
import { requireUser } from '@/lib/requireAuth';
import { checkCookieSameOrigin } from '@/lib/csrfGuard';
import { enforceRateLimit } from '@/lib/rateLimit';
import { logStructuredEvent } from '@/lib/structuredLog';
import {
  getPcpGrantStore,
  isPcpEnabled,
  listUserGrants,
  mintGrant,
  revokeUserGrant,
} from '@/lib/pcp/grants';

const NO_STORE = { 'Cache-Control': 'private, no-store' } as const;

/**
 * إدارة روابط PCP الخاصة بالمالك الموثّق وحده: إصدار (POST) وقراءة قائمة
 * بلا رموز (GET) وإلغاء (POST بـ`{action:'revoke'}`). الرابط الخام يعود
 * مرة واحدة عند الإصدار فقط؛ المخزن لا يحتفظ به أصلًا. العلم `PCP_ENABLED`
 * يغلق كل شيء افتراضيًا، وغياب Redis يغلقه بصدقٍ معلن لا بصمت.
 */
export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const finish = <T extends Response>(res: T): T => (auth.applyCookies ? auth.applyCookies(res) : res);

  if (!isPcpEnabled()) {
    return finish(NextResponse.json(
      { ok: false, error: 'pcp-disabled', hintAr: 'روابط PCP مطفأة افتراضيًا. فعّلها المالك بـPCP_ENABLED=true في بيئة الخادم.' },
      { status: 503, headers: NO_STORE }
    ));
  }
  const store = getPcpGrantStore();
  if (!store) {
    return finish(NextResponse.json(
      { ok: false, error: 'pcp-store-not-configured', hintAr: 'مخزن المنح يحتاج Redis المكوَّن أصلًا (UPSTASH_REDIS_REST_URL/TOKEN).' },
      { status: 503, headers: NO_STORE }
    ));
  }

  const limit = await enforceRateLimit(`pcp-grants-read:${auth.user.id}`, 60, 60_000);
  if (!limit.ok) {
    return finish(NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec), ...NO_STORE } }
    ));
  }

  try {
    const grants = await listUserGrants(store, auth.user.id);
    return finish(NextResponse.json({ ok: true, grants }, { headers: NO_STORE }));
  } catch {
    return finish(NextResponse.json({ ok: false, error: 'pcp-grants-unavailable' }, { status: 502, headers: NO_STORE }));
  }
}

export async function POST(req: NextRequest) {
  const csrf = checkCookieSameOrigin(req);
  if (!csrf.ok) {
    return NextResponse.json(
      { ok: false, error: `csrf-${csrf.reason}` },
      { status: 403, headers: NO_STORE }
    );
  }

  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const finish = <T extends Response>(res: T): T => (auth.applyCookies ? auth.applyCookies(res) : res);

  if (!isPcpEnabled()) {
    return finish(NextResponse.json(
      { ok: false, error: 'pcp-disabled', hintAr: 'روابط PCP مطفأة افتراضيًا. فعّلها المالك بـPCP_ENABLED=true في بيئة الخادم.' },
      { status: 503, headers: NO_STORE }
    ));
  }
  const store = getPcpGrantStore();
  if (!store) {
    return finish(NextResponse.json(
      { ok: false, error: 'pcp-store-not-configured', hintAr: 'مخزن المنح يحتاج Redis المكوَّن أصلًا (UPSTASH_REDIS_REST_URL/TOKEN).' },
      { status: 503, headers: NO_STORE }
    ));
  }

  const limit = await enforceRateLimit(`pcp-grants-write:${auth.user.id}`, 20, 3_600_000);
  if (!limit.ok) {
    return finish(NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec), ...NO_STORE } }
    ));
  }

  const sizeCheck = checkRequestBodySize(req, AUTH_MAX_BODY_BYTES);
  if (!sizeCheck.ok) return finish(sizeCheck.response!);
  const bodyRead = await readJsonBodyWithLimit(req, AUTH_MAX_BODY_BYTES);
  if (!bodyRead.ok) {
    if (bodyRead.reason === 'payload-too-large') return finish(payloadTooLargeResponse(bodyRead.maxBytes));
    if (bodyRead.reason === 'timeout') return finish(requestBodyTimeoutResponse());
    return finish(NextResponse.json({ ok: false, error: 'pcp-body-invalid' }, { status: 400, headers: NO_STORE }));
  }
  const body: unknown = bodyRead.body;
  const input = (body ?? {}) as Record<string, unknown>;

  try {
    if (input.action === 'revoke') {
      const grantId = typeof input.grantId === 'string' ? input.grantId : '';
      const revoked = grantId ? await revokeUserGrant(store, auth.user.id, grantId) : false;
      logStructuredEvent('pcp-grant', revoked ? 'revoked' : 'revoke-missed', {});
      if (!revoked) {
        return finish(NextResponse.json({ ok: false, error: 'pcp-grant-not-found' }, { status: 404, headers: NO_STORE }));
      }
      return finish(NextResponse.json({ ok: true, revoked: true }, { headers: NO_STORE }));
    }

    const minted = await mintGrant(store, {
      userId: auth.user.id,
      label: typeof input.label === 'string' ? input.label : undefined,
      modules: Array.isArray(input.modules) ? input.modules.filter((m): m is string => typeof m === 'string') : [],
      ttlMinutes: typeof input.ttlMinutes === 'number' ? input.ttlMinutes : undefined,
    });
    if (!minted.ok) {
      return finish(NextResponse.json(
        { ok: false, error: minted.error, detailAr: minted.detailAr },
        { status: 400, headers: NO_STORE }
      ));
    }
    logStructuredEvent('pcp-grant', 'minted', { modules: minted.grant.modules.length });
    return finish(NextResponse.json(
      {
        ok: true,
        grantId: minted.grant.id,
        label: minted.grant.label,
        modules: minted.grant.modules,
        expiresAt: minted.grant.expiresAt,
        url: `${req.nextUrl.origin}${minted.urlPath}`,
        warningAr: 'هذا الرابط سرّ من الآن: من يملكه يستطيع استخدام صلاحياته حتى انتهائه أو إلغائه. لا يُعاد عرضه.',
      },
      { status: 201, headers: NO_STORE }
    ));
  } catch {
    return finish(NextResponse.json({ ok: false, error: 'pcp-grants-unavailable' }, { status: 502, headers: NO_STORE }));
  }
}
