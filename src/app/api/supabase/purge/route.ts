import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireAuth';
import {
  signPurgeToken,
  verifyPurgeToken,
  PURGE_TOKEN_CLOCK_SKEW_MS,
  PURGE_TOKEN_TTL_MS,
} from '@/lib/purgeToken';
import {
  computeApprovalBinding,
  consumePurgeApprovalOnce,
  evaluatePostExecute,
  hashPreviewTargets,
  isPurgeOpsEnabled,
  isPurgeOpsRuntimeStoreReady,
  isTargetSetImmutable,
  normalizePurgeCoverage,
  type PurgeCoverage,
} from '@/lib/purgeControl';
import { guardWriteRequest } from '@/lib/supabaseWriteGuard';
import { enforceRateLimit } from '@/lib/rateLimit';
import { DEFAULT_SUPABASE_URL, getSupabaseProjectRef } from '@/lib/supabaseConfig';
import { AUTH_MAX_BODY_BYTES, payloadTooLargeResponse, readJsonBodyWithLimit, requestBodyTimeoutResponse } from '@/lib/bodyGuard';

/**
 * `POST /api/supabase/purge` — محو محكوم لبيانات المستخدم الموثّق فقط.
 *
 * العلم `PURGE_OPS_ENABLED=true` يحكم المسار والواجهة الفعليين، والافتراضي
 * مغلق. عند فتحه تمر العملية بثلاثة حواجز لا تُختصر:
 *
 * 1. **Preview** من RPC قراءة فقط؛ يعيد أعدادًا، وتُجزّأ معرّفات الأهداف على
 *    الخادم ولا تصل إلى المتصفح.
 * 2. **Approval** موقّعة ومربوطة بالمستخدم وبصمة المعاينة و`jti`؛ تُستهلك
 *    ذرّيًا مرة واحدة قبل إعادة فحص الأهداف وأي حذف.
 * 3. **Execute + Verify**؛ يعاد تشغيل المعاينة بعد RPC الحذف. أي صف متبقٍ
 *    يعني `partial`، وتعذر التحقق يعني `unknown` — لا يُعلن نجاح كاذب.
 *
 * `p_user_id` لا يأتي من المدخل أبدًا: يُشتق من التوكن الموثّق وحده.
 */
export const PURGE_RATE_LIMIT = 2;
export const PURGE_RATE_WINDOW_MS = 60 * 60_000;
const PURGE_PHRASE = /^(احذف|delete)$/i;
const UPSTREAM_TIMEOUT_MS = 4500;
const PREVIEW_COUNT_KEYS = [
  'sessions',
  'messages',
  'files',
  'connectors',
  'idempotencyRows',
  'responseCacheRows',
  'offlineQueueRows',
  'driveFileRows',
  'totalTargets',
] as const;

const NO_STORE = { 'Cache-Control': 'private, no-store' } as const;

type PreviewCounts = Record<(typeof PREVIEW_COUNT_KEYS)[number], number>;
interface PurgePreview {
  counts: PreviewCounts;
  targets: string[];
  coverage: PurgeCoverage;
}

function getConfig() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return { url, serviceKey, configured: Boolean(serviceKey), projectRef: getSupabaseProjectRef(url) };
}

function buildHeaders(serviceKey: string): Record<string, string> {
  const headers: Record<string, string> = { apikey: serviceKey, 'Content-Type': 'application/json' };
  if (!serviceKey.startsWith('sb_')) headers.Authorization = `Bearer ${serviceKey}`;
  return headers;
}

function normalizePreview(value: unknown): PurgePreview | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (!raw.counts || typeof raw.counts !== 'object' || !Array.isArray(raw.targets)) return null;
  const coverage = normalizePurgeCoverage(raw.coverage);
  if (!coverage) return null;

  const counts = {} as PreviewCounts;
  const rawCounts = raw.counts as Record<string, unknown>;
  for (const key of PREVIEW_COUNT_KEYS) {
    const count = rawCounts[key];
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) return null;
    counts[key] = count;
  }

  const targets = raw.targets;
  if (!targets.every((target): target is string => typeof target === 'string' && target.length > 0)) {
    return null;
  }
  const countedTargets = PREVIEW_COUNT_KEYS
    .filter((key) => key !== 'totalTargets')
    .reduce((sum, key) => sum + counts[key], 0);
  if (
    new Set(targets).size !== targets.length ||
    counts.totalTargets !== targets.length ||
    countedTargets !== counts.totalTargets
  ) return null;
  return { counts, targets, coverage };
}

type RpcResult =
  | { ok: true; data: unknown }
  | { ok: false; reason: 'upstream-rejected' | 'upstream-unreachable' };

async function callRpc(
  cfg: ReturnType<typeof getConfig>,
  name: 'preview_user_data' | 'execute_previewed_purge',
  body: Record<string, unknown>
): Promise<RpcResult> {
  try {
    const res = await fetch(`${cfg.url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      redirect: 'error',
      headers: buildHeaders(cfg.serviceKey),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!res.ok) return { ok: false, reason: 'upstream-rejected' };
    return { ok: true, data: await res.json() };
  } catch {
    return { ok: false, reason: 'upstream-unreachable' };
  }
}

async function loadPreview(
  cfg: ReturnType<typeof getConfig>,
  userId: string
): Promise<
  | { ok: true; preview: PurgePreview }
  | { ok: false; reason: 'upstream-rejected' | 'upstream-unreachable' | 'preview-invalid' }
  | { ok: false; reason: 'coverage-incomplete'; preview: PurgePreview }
> {
  const result = await callRpc(cfg, 'preview_user_data', { p_user_id: userId });
  if (!result.ok) return result;
  const preview = normalizePreview(result.data);
  if (!preview) return { ok: false, reason: 'preview-invalid' };
  if (!preview.coverage.complete) return { ok: false, reason: 'coverage-incomplete', preview };
  return { ok: true, preview };
}

function disabledResponse() {
  return NextResponse.json(
    { ok: false, error: 'purge-disabled' },
    { status: 404, headers: NO_STORE }
  );
}

/** الواجهة تقرأ العلم من الخادم؛ عند الفشل تُخفي منطقة الحذف fail-closed. */
export async function GET() {
  return NextResponse.json(
    { ok: true, enabled: isPurgeOpsEnabled() },
    { headers: NO_STORE }
  );
}

export async function POST(req: NextRequest) {
  // بوابة العلم تسبق الشبكة والمصادقة: العلم المعطّل يعني صفر وصول إلى العملية.
  if (!isPurgeOpsEnabled()) return disabledResponse();

  const guard = await guardWriteRequest(
    req,
    {
      verifyUser: async (r) => {
        const auth = await requireUser(r);
        return auth.ok
          ? { ok: true as const, userId: auth.user.id, applyCookies: auth.applyCookies }
          : { ok: false as const, response: auth.response };
      },
      rateLimit: (key, limit, windowMs) => enforceRateLimit(key, limit, windowMs),
    },
    {
      rateLimit: PURGE_RATE_LIMIT,
      windowMs: PURGE_RATE_WINDOW_MS,
      rateKeyPrefix: 'supabase-purge',
      rateLimitedHint: `الحذف محدود بـ${PURGE_RATE_LIMIT} محاولات في الساعة لكل مستخدم.`,
    }
  );
  if (!guard.ok) return guard.response;
  const { userId, applyCookies } = guard;
  const reply = (body: Record<string, unknown>, status = 200) =>
    applyCookies(NextResponse.json(body, { status, headers: NO_STORE }));

  const bodyRead = await readJsonBodyWithLimit(req, AUTH_MAX_BODY_BYTES);
  if (!bodyRead.ok) {
    if (bodyRead.reason === 'payload-too-large') {
      return applyCookies(payloadTooLargeResponse(bodyRead.maxBytes));
    }
    if (bodyRead.reason === 'timeout') {
      return applyCookies(requestBodyTimeoutResponse());
    }
    return reply({ ok: false, error: 'invalid-json' }, 400);
  }
  const body = bodyRead.body as Record<string, unknown>;

  const cfg = getConfig();
  if (!cfg.configured) {
    return reply(
      { ok: false, error: 'supabase-not-configured', projectRef: cfg.projectRef },
      503
    );
  }
  if (!isPurgeOpsRuntimeStoreReady()) {
    return reply({ ok: false, error: 'purge-approval-store-not-ready' }, 503);
  }

  const phrase = typeof body.confirm === 'string' ? body.confirm.trim() : '';
  if (!PURGE_PHRASE.test(phrase)) {
    return reply(
      {
        ok: false,
        error: 'purge-confirmation-required',
        hint: 'اكتب كلمة التأكيد حرفيًا: «احذف» أو «delete».',
      },
      400
    );
  }

  // المرحلة الأولى: معاينة قراءة فقط، ثم موافقة مرتبطة ببصمتها.
  if (body.step !== 'commit') {
    const loaded = await loadPreview(cfg, userId);
    if (!loaded.ok) {
      if (loaded.reason === 'coverage-incomplete') {
        return reply({
          ok: false,
          error: 'purge-coverage-incomplete',
          outcome: 'not-executed',
          preview: loaded.preview.counts,
          coverage: loaded.preview.coverage,
        }, 409);
      }
      return reply({ ok: false, error: 'purge-preview-unavailable' }, 502);
    }
    if (loaded.preview.targets.length === 0) {
      return reply({
        ok: false,
        error: 'purge-nothing-to-delete',
        preview: loaded.preview.counts,
        coverage: loaded.preview.coverage,
      }, 409);
    }

    const previewHash = hashPreviewTargets(loaded.preview.targets);
    try {
      const confirmToken = await signPurgeToken(userId, previewHash, PURGE_TOKEN_TTL_MS);
      return reply({
        ok: true,
        step: 'preview',
        confirmToken,
        preview: loaded.preview.counts,
        coverage: loaded.preview.coverage,
        previewFingerprint: previewHash,
        expiresInSec: Math.floor(PURGE_TOKEN_TTL_MS / 1000),
        warning: 'الحذف نهائي: الجلسات والرسائل والملفات ورموز الموصّلات. لا رجعة.',
      });
    } catch {
      return reply(
        { ok: false, error: 'purge-not-configured', hint: 'اضبط PURGE_TOKEN_SECRET.' },
        503
      );
    }
  }

  // المرحلة الثانية: تحقق التوقيع والهوية ثم استهلاك jti مرة واحدة قبل أي تنفيذ.
  const token = typeof body.confirmToken === 'string' ? body.confirmToken : '';
  const verified = await verifyPurgeToken(token, userId);
  if (!verified.ok) return reply({ ok: false, error: verified.reason }, 403);

  const binding = computeApprovalBinding(
    userId,
    verified.payload.jti,
    verified.payload.previewHash
  );
  // يبقى سجل الاستهلاك حتى نهاية نافذة قبول الرمز (exp + clock skew). حذف
  // المفتاح عند exp وحده يفتح إعادة قصيرة أثناء هامش الساعة المسموح به.
  const consumed = await consumePurgeApprovalOnce(
    binding,
    Math.max(1000, verified.payload.exp + PURGE_TOKEN_CLOCK_SKEW_MS - Date.now())
  );
  if (!consumed.ok) {
    const duplicate = consumed.reason === 'already-used';
    return reply(
      { ok: false, error: duplicate ? 'purge-approval-already-used' : 'purge-approval-store-failed' },
      duplicate ? 409 : 503
    );
  }

  // إعادة المعاينة بعد الاستهلاك تمنع تنفيذ موافقة على مجموعة تغيّرت.
  const current = await loadPreview(cfg, userId);
  if (!current.ok) {
    if (current.reason === 'coverage-incomplete') {
      return reply({
        ok: false,
        error: 'purge-coverage-incomplete',
        outcome: 'not-executed',
        preview: current.preview.counts,
        coverage: current.preview.coverage,
      }, 409);
    }
    return reply({ ok: false, error: 'purge-preview-recheck-failed', outcome: 'not-executed' }, 502);
  }
  if (!isTargetSetImmutable(verified.payload.previewHash, current.preview.targets)) {
    return reply(
      { ok: false, error: 'purge-preview-changed', outcome: 'not-executed', preview: current.preview.counts },
      409
    );
  }

  // التنفيذ وإعادة الفحص الأول يحدثان داخل transaction واحدة وتحت أقفال قصيرة؛
  // يعيد SQL التحقق من exact target set، فيغلق نافذة TOCTOU بين الفحص والحذف.
  const executed = await callRpc(cfg, 'execute_previewed_purge', {
    p_user_id: userId,
    p_expected_targets: current.preview.targets,
  });
  if (!executed.ok || !executed.data || typeof executed.data !== 'object') {
    // بعد إرسال RPC لا نستطيع الجزم إن ضاعت الاستجابة قبل أو بعد commit.
    return reply({ ok: false, error: 'purge-outcome-unknown', outcome: 'unknown' }, 502);
  }
  const execution = executed.data as Record<string, unknown>;
  const executionStatus = execution.status;
  const deleted =
    execution.deleted && typeof execution.deleted === 'object'
      ? execution.deleted as Record<string, unknown>
      : {};

  if (executionStatus === 'coverage-incomplete') {
    const mayHaveExecuted = execution.executed === true;
    return reply({
      ok: false,
      error: 'purge-coverage-incomplete',
      outcome: mayHaveExecuted ? 'unknown' : 'not-executed',
      deleted: mayHaveExecuted ? deleted : undefined,
      remaining: execution.remaining,
      coverage: execution.coverage,
    }, mayHaveExecuted ? 502 : 409);
  }
  if (executionStatus === 'verified') {
    const executionCoverage = normalizePurgeCoverage(execution.coverage);
    if (!executionCoverage?.complete) {
      return reply({ ok: false, error: 'purge-outcome-unknown', outcome: 'unknown' }, 502);
    }
  }

  if (executionStatus === 'preview-changed') {
    return reply(
      {
        ok: false,
        error: 'purge-preview-changed',
        outcome: 'not-executed',
        preview: execution.remaining,
      },
      409
    );
  }
  if (executionStatus === 'partial') {
    return reply(
      {
        ok: false,
        error: 'purge-partial',
        outcome: 'partial',
        deleted,
        remaining: execution.remaining,
      },
      409
    );
  }
  if (executionStatus !== 'verified') {
    return reply({ ok: false, error: 'purge-outcome-unknown', outcome: 'unknown' }, 502);
  }

  // تحقق مستقل ثانٍ بعد transaction: يكشف أي كتابة عادت فور اكتمال العملية.
  const after = await loadPreview(cfg, userId);
  if (!after.ok) {
    if (after.reason === 'coverage-incomplete') {
      return reply({
        ok: false,
        error: 'purge-coverage-incomplete',
        outcome: 'unknown',
        deleted,
        coverage: after.preview.coverage,
      }, 502);
    }
    return reply(
      { ok: false, error: 'purge-verification-unavailable', outcome: 'unknown', deleted },
      502
    );
  }

  const verdict = evaluatePostExecute(
    after.preview.counts.totalTargets,
    after.preview.coverage.complete,
  );
  if (verdict === 'coverage-incomplete') {
    return reply({ ok: false, error: 'purge-coverage-incomplete', outcome: 'unknown', deleted }, 502);
  }
  if (verdict === 'partial') {
    console.error(`[purge] verification=partial remainingTargets=${after.preview.counts.totalTargets}`);
    return reply(
      {
        ok: false,
        error: 'purge-partial',
        outcome: 'partial',
        deleted,
        remaining: after.preview.counts,
      },
      409
    );
  }

  // سجل بلا محتوى: أعداد فقط، لتُثبت النتيجة دون تخزين نص المستخدم أو أهدافه.
  console.info(
    `[purge] verification=verified ` +
      `purgedSessions=${Number(deleted.deletedSessions ?? 0)} ` +
      `purgedConnectors=${Number(deleted.deletedConnectors ?? 0)} ` +
      `purgedIdempotencyRows=${Number(deleted.deletedIdempotencyRows ?? 0)}`
  );
  return reply({ ok: true, step: 'done', outcome: 'verified', deleted });
}
