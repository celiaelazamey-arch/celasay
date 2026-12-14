import { admitAgent } from '@/lib/agentAllowance';
import { blockProjectTraffic } from '@/lib/tenantPolicy';
import { NextRequest, NextResponse } from 'next/server';

import { runAgentLoop, runExternalLLM, sanitizeFallbackReason } from '@/lib/agentEngine';
import { safeEquals } from '@/lib/connectorAuth';
import { checkCookieSameOrigin } from '@/lib/csrfGuard';
import {
  QUEUE_DRAIN_BATCH,
  QueueClaimError,
  drainOfflineQueue,
  resolveQueueEnv,
  type OfflineJob,
} from '@/lib/offlineQueue';
import { probeQueueTable } from '@/lib/queueStats';
import { recordSpendEntry } from '@/lib/spendLedger';
import { estimateTaskCost } from '@/lib/taskBudget';
import { clientKey, enforceRateLimit } from '@/lib/rateLimit';
import { requireUser } from '@/lib/requireAuth';
import { languageForPath } from '@/lib/workspace';
import type { AgentMode, ApiSettings, Language, WorkspaceFile } from '@/types/arena';

/**
 * معالج تصريف طابور الوضع غير المتصل.
 *
 * الهوية المزدوجة:
 * 1) `Authorization: Bearer $CRON_SECRET` (أو `x-cron-secret`) — تصريف كل الطابور
 *    (مهمة مجدولة/Sentinel). مقارنة ثابتة الزمن عبر safeEquals.
 * 2) مستخدم موثَّق عبر requireUser — تصريف **مهامه هو فقط**، بحدّ معدل ضيق.
 *
 * الحدود: دفعة صغيرة (3 افتراضياً) احتراماً لمهلة 60s في Vercel، ومنفّذ واحد
 * لكل مهمة يستخدم **مزوّدي الخادم فقط** — لا مفاتيح مستخدم مخزّنة إطلاقاً.
 */

export const maxDuration = 60;

const DRAIN_RATE_LIMIT = 6; // تصريفات / دقيقة / مستخدم
const DRAIN_RATE_WINDOW_MS = 60_000;
const MAX_BATCH = 5;

/** إعدادات النموذج للمهمة المؤجلة: مزوّدو الخادم فقط، بلا BYOK. */
const SERVER_SETTINGS: ApiSettings = {
  provider: 'auto',
  apiKey: '',
  baseUrl: '',
  customModel: '',
};

function batchSize(req: NextRequest): number {
  const raw = Number(req.nextUrl.searchParams.get('limit') ?? QUEUE_DRAIN_BATCH);
  if (!Number.isFinite(raw)) return QUEUE_DRAIN_BATCH;
  return Math.min(MAX_BATCH, Math.max(1, Math.floor(raw)));
}

/** ينفّذ مهمة واحدة ويعيد نص النتيجة — أو يرمي سبباً مقروءاً. */
async function executeJob(job: OfflineJob): Promise<string> {
  const payload = job.payload;
  const lang: Language = payload.lang === 'en' ? 'en' : 'ar';
  const mode: AgentMode = payload.mode === 'direct' ? 'direct' : 'agent';
  const files: WorkspaceFile[] = Array.isArray(payload.files)
    ? payload.files.slice(0, 50).map((f) => ({
        path: f.path,
        content: f.content,
        originalContent: '',
        language: languageForPath(f.path),
        updatedAt: new Date().toISOString(),
      }))
    : [];

  const denied = await admitAgent(job.user_id, mode);
  if (denied) throw new Error(denied.error);
  const optionsFor = { modelId: payload.modelId, signal: AbortSignal.timeout(45_000) };
  const result =
    mode === 'agent'
      ? await runAgentLoop(payload.prompt, lang, SERVER_SETTINGS, files, optionsFor)
      : await runExternalLLM(payload.prompt, lang, mode, SERVER_SETTINGS, files, optionsFor);

  if (!result) throw new Error('no-server-provider');
  return result.content;
}

export async function POST(req: NextRequest) {
  const cronSecret = (process.env.CRON_SECRET || process.env.SENTINEL_SECRET || '').trim();
  const presented =
    (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim() ||
    (req.headers.get('x-cron-secret') || '').trim();

  let scopeUserId: string | null = null;
  let applyCookies = <T extends Response>(res: T): T => res;

  if (cronSecret && presented && safeEquals(presented, cronSecret)) {
    scopeUserId = null; // تصريف كامل
  } else {
    const auth = await requireUser(req);
    if (!auth.ok) return auth.response;
    applyCookies = auth.applyCookies ?? applyCookies;
    const csrf = checkCookieSameOrigin(req);
    if (!csrf.ok) {
      return applyCookies(
        NextResponse.json({ error: `csrf-${csrf.reason}` }, { status: 403 })
      );
    }
    const [userLimit, ipLimit] = await Promise.all([
      enforceRateLimit(`drain:user:${auth.user.id}`, DRAIN_RATE_LIMIT, DRAIN_RATE_WINDOW_MS),
      enforceRateLimit(`drain:ip:${clientKey(req)}`, DRAIN_RATE_LIMIT * 2, DRAIN_RATE_WINDOW_MS),
    ]);
    const limit = !userLimit.ok ? userLimit : ipLimit;
    if (!limit.ok) {
      return applyCookies(
        NextResponse.json(
          { error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
          { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
        )
      );
    }
    scopeUserId = auth.user.id;
  }

  if (blockProjectTraffic() || process.env.AGENT_EXECUTION_PAUSED === 'true') {
    return applyCookies(NextResponse.json({ error: 'queue-paused' }, { status: 503 }));
  }
  const env = resolveQueueEnv();
  if (!env) {
    return applyCookies(
      NextResponse.json({ ok: false, error: 'queue-not-configured' }, { status: 503 })
    );
  }

  try {
    // حالة الجدول تُعلَن في كل استجابة: `claimed: 0` وحدها لا تفرّق بين
    // «طابور فارغ» و«الترحيل 12 غير مطبَّق» — والمجدول يعمل كل 10 دقائق،
    // فالصفر الصامت كان سيبدو نجاحاً إلى الأبد.
    const queueState = await probeQueueTable(env);
    const summary = await drainOfflineQueue(env, {
      limit: batchSize(req),
      userId: scopeUserId,
      run: executeJob,
      // تسوية الدفتر عند كل نتيجة نهائية: نجاحٌ بتقدير المهمة المخزّن
      // (أو مُعاد عند غيابه للمهام القديمة)، وفشلٌ بصفر. المحلي $0 يُتخطى.
      onOutcome: async (job, outcome) => {
        if (outcome.local) return;
        const mode = job.payload.mode === 'direct' ? 'direct' : 'agent';
        const stored = job.payload.budget;
        if (outcome.status === 'completed') {
          const units =
            stored?.estimatedUnits ??
            estimateTaskCost({
              prompt: job.payload.prompt,
              files: job.payload.files ?? [],
              mode,
            }).estimatedUnits;
          await recordSpendEntry(env, {
            userId: job.user_id,
            jobId: job.id,
            kind: 'settled',
            units,
            estimatedUnits: units,
            capUnits: stored?.capUnits,
            mode,
            basis: stored ? 'queue-estimate' : 'recomputed-estimate',
          });
        } else {
          await recordSpendEntry(env, {
            userId: job.user_id,
            jobId: job.id,
            kind: 'failed',
            units: 0,
            estimatedUnits: stored?.estimatedUnits,
            capUnits: stored?.capUnits,
            mode,
            basis: outcome.reason ? `failed:${outcome.reason}` : 'failed',
          });
        }
      },
    });
    return applyCookies(
      NextResponse.json({
        ok: true,
        scope: scopeUserId ? 'user' : 'global',
        queueState,
        ...summary,
      })
    );
  } catch (error) {
    if (error instanceof QueueClaimError) {
      // Log only a bounded operational classification, never the response body,
      // service key, or user identifier.
      console.error('[queue] claim failed', error.reason, error.status ?? 'unknown');
      return applyCookies(
        NextResponse.json(
          { ok: false, error: 'queue-claim-failed' },
          { status: 503 }
        )
      );
    }
    // لا نكسر المعالج بسبب مهمة واحدة: أي فشل هنا يُبلَّغ برمز صادق.
    return applyCookies(
      NextResponse.json(
        { ok: false, error: sanitizeFallbackReason(error) },
        { status: 500 }
      )
    );
  }
}
