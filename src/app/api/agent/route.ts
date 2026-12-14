import { admitAgent } from '@/lib/agentAllowance';
import {
  estimateTaskCost,
  evaluateTaskBudget,
  resolveBudgetCap,
} from '@/lib/taskBudget';
import { recordSpendEntry } from '@/lib/spendLedger';
import { sunnahAnswer } from '@/lib/sunnah';
import { checkTurn, charterNotice } from '@/lib/quranCharter';
import { NextRequest, NextResponse } from 'next/server';
import {
  runAgentLoop,
  runBuiltinAgent,
  runCouncil,
  sanitizePriorDecisions,
  runExternalLLM,
  sanitizeFallbackReason,
  streamExternalLLM,
  type AgentTurnResult,
  type HistoryTurn,
  councilSummary,
} from '@/lib/agentEngine';
import { clientKey, enforceRateLimit } from '@/lib/rateLimit';
import {
  buildPromptHash,
  isCacheEligible,
  lookupCachedResponse,
  resolveResponseCacheEnv,
  storeCachedResponse,
  type CachedResponse,
} from '@/lib/responseCache';
import { CACHE_SIMILARITY_THRESHOLD } from '@/lib/semanticMemory';
import { maybeRecordProbe, trackProbeTask } from '@/lib/semanticProbeHook';
import { resolveProbeEnv } from '@/lib/semanticProbe';
import { recordCacheLookup } from '@/lib/agentMetrics';
import {
  deriveIdempotencyKey,
  enqueueOfflineJob,
  isDeferrableFailure,
  isQueueEligible,
  payloadByteSize,
  resolveQueueEnv,
  type OfflineJobPayload,
} from '@/lib/offlineQueue';
import { AgentMode, ApiSettings, BattleCandidate, Language, WorkspaceFile } from '@/types/arena';
import { languageForPath, sanitizeWorkspacePath } from '@/lib/workspace';
import { requireUser } from '@/lib/requireAuth';
import { normalizeModelId, resolveBattlePair, resolveModelForRequest } from '@/lib/models';
import { createBattleReceipt } from '@/lib/battleReceipt';
import { checkCookieSameOrigin } from '@/lib/csrfGuard';
import {
  createPiiVault,
  createStreamRehydrator,
  redactPii,
  rehydratePii,
  vaultSummary,
  type PiiVault,
} from '@/lib/piiGuard';
import { checkRequestBodySize, WORKSPACE_MAX_BODY_BYTES } from '@/lib/bodyGuard';

const MAX_PROMPT_LENGTH = 20_000;
const MAX_FILES = 50;
const MAX_FILE_CONTENT_LENGTH = 300_000;
const MAX_HISTORY = 16;
const MAX_HISTORY_CONTENT = 4_000;
const AGENT_RATE_LIMIT = 15; // requests / minute / verified user
const AGENT_RATE_WINDOW_MS = 60_000;
const STREAM_FALLBACK_BUDGET_MS = 45_000;

export const maxDuration = 60;

type AgentPayload = AgentTurnResult & { fallbackReason?: string };

function sanitizeApiSettings(raw: unknown): ApiSettings {
  const fallback: ApiSettings = {
    provider: 'auto',
    apiKey: '',
    baseUrl: '',
    customModel: '',
  };
  if (typeof raw !== 'object' || raw === null) return fallback;
  const obj = raw as Record<string, unknown>;
  const providers: ApiSettings['provider'][] = [
    'auto',
    'builtin',
    'openrouter',
    'openai',
    'gemini',
  ];
  const provider = providers.includes(obj.provider as ApiSettings['provider'])
    ? (obj.provider as ApiSettings['provider'])
    : 'auto';
  const sampling: Pick<ApiSettings, 'temperature' | 'topP' | 'seed'> = {};
  const clamp = (value: unknown, min: number, max: number): number | undefined => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
    return Math.min(max, Math.max(min, value));
  };
  const temperature = clamp(obj.temperature, 0, 1.5);
  if (temperature !== undefined) sampling.temperature = temperature;
  const topP = clamp(obj.topP, 0.01, 1);
  if (topP !== undefined) sampling.topP = topP;
  const seed = clamp(obj.seed, 0, 2_147_483_647);
  if (seed !== undefined) sampling.seed = Math.floor(seed);

  return {
    provider,
    apiKey: typeof obj.apiKey === 'string' ? obj.apiKey.slice(0, 500) : '',
    baseUrl: typeof obj.baseUrl === 'string' ? obj.baseUrl.slice(0, 300) : '',
    customModel: typeof obj.customModel === 'string' ? obj.customModel.slice(0, 200) : '',
    ...sampling,
  };
}

function sanitizeFiles(raw: unknown): WorkspaceFile[] {
  if (!Array.isArray(raw)) return [];
  const out: WorkspaceFile[] = [];
  for (const item of raw.slice(0, MAX_FILES)) {
    if (typeof item !== 'object' || item === null) continue;
    const f = item as Record<string, unknown>;
    const path = sanitizeWorkspacePath(String(f.path ?? ''));
    if (!path) continue; // reject ../, leading /, backslashes
    const content =
      typeof f.content === 'string' ? f.content.slice(0, MAX_FILE_CONTENT_LENGTH) : '';
    out.push({
      path,
      content,
      originalContent:
        typeof f.originalContent === 'string'
          ? f.originalContent.slice(0, MAX_FILE_CONTENT_LENGTH)
          : '',
      language: languageForPath(path),
      updatedAt: typeof f.updatedAt === 'string' ? f.updatedAt : new Date().toISOString(),
    });
  }
  return out;
}

function sanitizeHistory(raw: unknown): HistoryTurn[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (t): t is Record<string, unknown> => typeof t === 'object' && t !== null
    )
    .filter((t) => (t.role === 'user' || t.role === 'assistant') && typeof t.content === 'string')
    .slice(-MAX_HISTORY)
    .map((t) => ({
      role: t.role as 'user' | 'assistant',
      content: String(t.content).slice(0, MAX_HISTORY_CONTENT),
    }));
}

/**
 * Restores the user's own redacted values into the provider's answer before
 * it is shown (the vault never left the server), and appends an honest,
 * value-free disclosure line when any PII was redacted from the outbound
 * context. Only text fields are walked; the vault itself is never serialized.
 */
function rehydratePayload<T extends AgentPayload>(payload: T, vault: PiiVault): T {
  if (vault.total === 0) return payload;
  const rh = (s: string) => rehydratePii(s, vault);
  const note = `🔒 pii-guard: redacted ${vault.total} item(s) from outbound context (${vaultSummary(vault)}) — restored locally in this reply`;
  return {
    ...payload,
    content: rh(payload.content),
    thinking: rh(payload.thinking),
    suggestions: payload.suggestions.map(rh),
    terminalOutput: [...(payload.terminalOutput ?? []), note],
    updatedFiles: payload.updatedFiles?.map((f) => ({ ...f, content: rh(f.content) })),
    battleCandidates: payload.battleCandidates?.map((c) => ({
      ...c,
      content: rh(c.content),
      thinking: rh(c.thinking),
    })) as T['battleCandidates'],
  };
}

/**
 * حمولة إجابة مسترجعة من الذاكرة الدلالية — بنفس عقد AgentTurnResult، مع سطر
 * تتبع صريح يحمل التشابه الفعلي حتى لا يبدو الرد كأنه من النموذج لحظياً.
 */
function buildCachedResult(hit: CachedResponse, lang: Language): AgentPayload {
  return {
    thinking:
      lang === 'ar'
        ? 'سؤال مطابق دلالياً سبق الإجابة عنه — استُرجعت الإجابة المخزّنة.'
        : 'A semantically equivalent prompt was answered before — served from the stored response.',
    thinkingDurationMs: 0,
    toolCalls: [],
    content: hit.responseText,
    modelLabel: `${hit.model} · semantic-cache`,
    simulated: false,
    updatedFiles: [],
    terminalOutput: [
      `$ semantic-memory hit · cosine ${hit.similarity.toFixed(3)} ≥ ${CACHE_SIMILARITY_THRESHOLD}`,
    ],
    suggestions: [],
    traceId: crypto.randomUUID(),
  };
}

/**
 * يحاول حفظ الطلب كمهمة مؤجلة عند نفاد الحصة/انقطاع الشبكة.
 * يعيد {id, deduplicated} عند النجاح، أو null حين لا يجوز التأجيل أصلاً.
 * لا يُخزَّن أي مفتاح API في الحمولة، ولا أي طلب فيه بيانات شخصية محجوبة.
 */
async function tryEnqueueOfflineJob(params: {
  userId: string;
  prompt: string;
  lang: Language;
  mode: AgentMode;
  modelId: string;
  files: WorkspaceFile[];
  piiRedactions: number;
  wantsStream: boolean;
  optedOut: boolean;
  reason: string;
  budget: { estimatedUnits: number; capUnits: number };
}): Promise<{ id: string; deduplicated: boolean; reservedRecorded: boolean } | null> {
  const payload: OfflineJobPayload = {
    prompt: params.prompt.slice(0, MAX_PROMPT_LENGTH),
    lang: params.lang,
    mode: params.mode,
    modelId: params.modelId,
    budget: { estimatedUnits: params.budget.estimatedUnits, capUnits: params.budget.capUnits },
    ...(params.files.length > 0
      ? {
          files: params.files.slice(0, 20).map((f) => ({
            path: f.path,
            content: f.content.slice(0, 8_000),
            language: f.language,
          })),
        }
      : {}),
  };
  if (
    !isQueueEligible({
      wantsStream: params.wantsStream,
      mode: params.mode,
      piiRedactions: params.piiRedactions,
      prompt: payload.prompt,
      payloadBytes: payloadByteSize(payload),
      optedOut: params.optedOut,
    })
  ) {
    return null;
  }
  const idempotencyKey = await deriveIdempotencyKey(params.userId, payload);
  const queued = await enqueueOfflineJob(resolveQueueEnv(), {
    userId: params.userId,
    idempotencyKey,
    payload,
  });
  if (!queued) return null;
  // حجز في الدفتر عند الإدراج الفعلي فقط — التكرار لا يحجز ثانية (حجزه الأول قائم).
  const reservedRecorded = queued.deduplicated
    ? false
    : await recordSpendEntry(resolveQueueEnv(), {
        userId: params.userId,
        jobId: queued.id,
        kind: 'reserved',
        units: params.budget.estimatedUnits,
        estimatedUnits: params.budget.estimatedUnits,
        capUnits: params.budget.capUnits,
        mode: params.mode,
        basis: 'reserved-at-enqueue',
      });
  return { ...queued, reservedRecorded };
}

function sseResponse(
  producer: (
    emit: (event: 'chunk' | 'status' | 'done' | 'error', data: unknown) => void,
    signal: AbortSignal
  ) => Promise<void>,
  signal: AbortSignal
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const onAbort = () => {
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
      };
      signal.addEventListener('abort', onAbort, { once: true });
      const emit = (event: 'chunk' | 'status' | 'done' | 'error', data: unknown) => {
        if (closed || signal.aborted) return;
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };
      try {
        await producer(emit, signal);
      } catch {
        if (!signal.aborted) emit('error', { error: 'agent-stream-failed' });
      } finally {
        signal.removeEventListener('abort', onAbort);
        onAbort();
      }
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'private, no-store, no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}

async function runRealBattle(
  prompt: string,
  lang: Language,
  apiSettings: ApiSettings,
  currentFiles: WorkspaceFile[],
  history: HistoryTurn[],
  requestedPair: string[] | undefined,
  signal: AbortSignal
): Promise<AgentPayload | 'needs-second-model' | null> {
  if (apiSettings.provider === 'builtin') return null;

  let pair = resolveBattlePair(apiSettings);
  if (
    !apiSettings.customModel.trim() &&
    Array.isArray(requestedPair) &&
    requestedPair.length === 2 &&
    requestedPair[0] !== requestedPair[1]
  ) {
    const a = normalizeModelId(requestedPair[0]);
    const b = normalizeModelId(requestedPair[1]);
    const targetA = a !== 'auto' ? resolveModelForRequest(a, apiSettings) : null;
    const targetB = b !== 'auto' ? resolveModelForRequest(b, apiSettings) : null;
    if (
      a !== b &&
      targetA &&
      targetB &&
      (targetA.provider !== targetB.provider || targetA.upstreamModel !== targetB.upstreamModel)
    ) {
      pair = [a, b];
    }
  }

  if (pair.length < 2 || pair[0] === pair[1]) return 'needs-second-model';

  const battleController = new AbortController();
  const onParentAbort = () => battleController.abort(signal.reason);
  if (signal.aborted) {
    battleController.abort(signal.reason);
    return null;
  }
  signal.addEventListener('abort', onParentAbort, { once: true });

  const runSide = (sideModelId: string) =>
    runExternalLLM(prompt, lang, 'direct', apiSettings, currentFiles, {
      modelId: sideModelId,
      history,
      signal: battleController.signal,
    }).then(
      (res) => {
        if (!res) battleController.abort(new Error('battle-peer-empty'));
        return res;
      },
      (err) => {
        battleController.abort(err);
        throw err;
      }
    );

  let resA: PromiseSettledResult<AgentTurnResult | null>;
  let resB: PromiseSettledResult<AgentTurnResult | null>;
  try {
    [resA, resB] = await Promise.allSettled([runSide(pair[0]), runSide(pair[1])]);
  } finally {
    signal.removeEventListener('abort', onParentAbort);
  }

  if (signal.aborted) return null;

  const outA = resA.status === 'fulfilled' ? resA.value : null;
  const outB = resB.status === 'fulfilled' ? resB.value : null;
  if (!outA || !outB) {
    const codeA = resA.status === 'rejected' ? sanitizeFallbackReason(resA.reason) : 'empty';
    const codeB = resB.status === 'rejected' ? sanitizeFallbackReason(resB.reason) : 'empty';
    console.warn('Battle external call incomplete:', { codeA, codeB });
    return null;
  }

  const receipt = createBattleReceipt(pair[0], pair[1]);
  const toCandidate = (
    slot: 'A' | 'B',
    modelId: string,
    turn: AgentTurnResult
  ): BattleCandidate => ({
    slot,
    modelId,
    modelName: turn.modelLabel,
    provider: resolveModelForRequest(modelId, apiSettings)?.provider || 'unknown',
    live: Boolean(receipt),
    ...(receipt ? { receipt } : {}),
    thinking: turn.thinking,
    toolCalls: turn.toolCalls,
    content: turn.content,
  });

  return {
    content:
      lang === 'ar'
        ? 'اكتملت المواجهة الحية بين نموذجين مختلفين — صوّت للأفضل أدناه لكشف الهويتين.'
        : 'Live battle between two distinct models complete — vote below to reveal their identities.',
    thinking: `${outA.thinking}\n---\n${outB.thinking}`.trim(),
    thinkingDurationMs: Math.max(outA.thinkingDurationMs, outB.thinkingDurationMs),
    toolCalls: [],
    updatedFiles: outA.updatedFiles?.length ? outA.updatedFiles : outB.updatedFiles || [],
    terminalOutput: [],
    suggestions: [],
    modelLabel: 'Live Battle (2 distinct models)',
    simulated: false,
    battleCandidates: [
      toCandidate('A', pair[0], outA),
      toCandidate('B', pair[1], outB),
    ],
  };
}

export async function POST(req: NextRequest) {
  // 1. Mandatory authentication first — unauthenticated callers never hit
  //    rate-limit stores, DNS resolution, or upstream LLM APIs.
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const withCookies = <T extends Response>(res: T): T =>
    (auth.applyCookies ?? ((r: T) => r))(res);

  const csrf = checkCookieSameOrigin(req);
  if (!csrf.ok) {
    return withCookies(
      NextResponse.json({ error: `csrf-${csrf.reason}` }, { status: 403 })
    );
  }

  // 2. Distributed per-user rate limit (Upstash Redis when configured), plus a
  //    per-IP burst guard so shared-account abuse from one IP is also bounded.
  const [userLimit, ipLimit] = await Promise.all([
    enforceRateLimit(`agent:user:${auth.user.id}`, AGENT_RATE_LIMIT, AGENT_RATE_WINDOW_MS),
    enforceRateLimit(`agent:ip:${clientKey(req)}`, AGENT_RATE_LIMIT * 2, AGENT_RATE_WINDOW_MS),
  ]);
  const limit = !userLimit.ok ? userLimit : ipLimit;
  if (!limit.ok) {
    return withCookies(
      NextResponse.json(
        { error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
      )
    );
  }

  // 3. Request body size guard (10MB ceiling for workspace files and images)
  const bodySize = checkRequestBodySize(req, WORKSPACE_MAX_BODY_BYTES);
  if (!bodySize.ok && bodySize.response) {
    return withCookies(bodySize.response);
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return withCookies(NextResponse.json({ error: 'invalid-json' }, { status: 400 }));
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return withCookies(NextResponse.json({ error: 'invalid-json' }, { status: 400 }));
  }

  try {
    const rawPrompt: string = String(body?.prompt || '').trim();
    const lang: Language = body?.lang === 'en' ? 'en' : 'ar';
    const mode: AgentMode =
      body?.mode === 'battle' || body?.mode === 'direct' || body?.mode === 'council'
        ? body.mode
        : 'agent';
    const modelId = normalizeModelId(
      typeof body?.modelId === 'string' ? body.modelId.slice(0, 100) : 'auto'
    );
    const enabledConnectors: string[] = Array.isArray(body?.enabledConnectors)
      ? body.enabledConnectors
          .filter((c: unknown): c is string => typeof c === 'string')
          .map((c: string) => c.slice(0, 60))
          .slice(0, 20)
      : [];
    const apiSettings = sanitizeApiSettings(body?.apiSettings);
    const wantsStream = body?.stream === true && mode !== 'battle';
    const preferAlternativeProvider = body?.preferAlternativeProvider === true;
    const requestedPair: string[] | undefined = Array.isArray(body?.battleModels)
      ? body.battleModels.filter((m: unknown): m is string => typeof m === 'string').slice(0, 2)
      : undefined;

    if (!rawPrompt) {
      return withCookies(NextResponse.json({ error: 'Prompt is required' }, { status: 400 }));
    }
    if (rawPrompt.length > MAX_PROMPT_LENGTH) {
      return withCookies(
        NextResponse.json(
          { error: 'prompt-too-large', maxLength: MAX_PROMPT_LENGTH },
          { status: 413 }
        )
      );
    }

    // Enforce before council, cache lookup, streaming, queueing and local fallback.
    const files = sanitizeFiles(body?.files);
    const stop = checkTurn(rawPrompt, files);
    if (stop) {
      return withCookies(NextResponse.json(charterNotice(stop, lang), {
        status: stop.decision === 'block' ? 403 : 422,
      }));
    }

    const excerpt = sunnahAnswer(rawPrompt, lang);
    if (excerpt !== null) {
      const result = {
        source: 'sunnah-register', content: excerpt, modelLabel: lang === 'ar' ? 'سجل السنة المحلي' : 'Local Sunnah register',
        thinking: '', thinkingDurationMs: 0, toolCalls: [], updatedFiles: [],
        suggestions: [], terminalOutput: [], traceId: crypto.randomUUID(),
      };
      return withCookies(NextResponse.json(result));
    }

    const denied = await admitAgent(auth.user.id, mode);
    if (denied) {
      const headers = new Headers({ 'Cache-Control': 'private, no-store' });
      if ('retryAfterSec' in denied) headers.set('Retry-After', String(denied.retryAfterSec));
      return withCookies(NextResponse.json(denied, { status: denied.status, headers }));
    }

    // 3. PII guard: redact user data BEFORE any upstream LLM call. One vault
    //    per request keeps tokens consistent across prompt/history/files; it
    //    stays in this scope and is used only to rehydrate the reply — it is
    //    never sent to the provider.
    const piiVault = createPiiVault();
    const prompt = redactPii(rawPrompt, piiVault);
    const currentFiles = files.map((f) => ({
      ...f,
      content: redactPii(f.content, piiVault),
      originalContent: redactPii(f.originalContent, piiVault),
    }));
    const history = sanitizeHistory(body?.history).map((t) => ({
      ...t,
      content: redactPii(t.content, piiVault),
    }));

    // ميزانية المهمة: تقدير كلفة قبل أي اتصال مزوّد وسقفٌ عليها. التجاوز
    // يُرفض بـ422 والتقدير معروض — لا حرقٌ ثم اعتذار. (مسار السجل المحلي
    // أعلاه $0 فلا يمرّ هنا؛ المحاكاة المدمجة كذلك ولا تُسوّى في الدفتر.)
    const budgetCap = resolveBudgetCap(body?.budgetCapUnits);
    if (!budgetCap.ok) {
      return withCookies(NextResponse.json({ error: 'invalid-budget-cap' }, { status: 422 }));
    }
    const taskEstimate = estimateTaskCost({ prompt, files: currentFiles, mode });
    const budgetVerdict = evaluateTaskBudget(taskEstimate, budgetCap.capUnits);
    if (!budgetVerdict.within) {
      return withCookies(
        NextResponse.json(
          {
            error: 'budget-exceeded',
            estimatedUnits: budgetVerdict.estimatedUnits,
            capUnits: budgetVerdict.capUnits,
            overBy: budgetVerdict.overBy,
            basis: taskEstimate.basis,
            message:
              lang === 'ar'
                ? `التكلفة المقدّرة (${budgetVerdict.estimatedUnits} وحدة) تتجاوز سقف ميزانية المهمة (${budgetVerdict.capUnits}). ارفع budgetCapUnits أو اختصر الطلب.`
                : `Estimated cost (${budgetVerdict.estimatedUnits} units) exceeds this task's budget cap (${budgetVerdict.capUnits}). Raise budgetCapUnits or shorten the request.`,
          },
          { status: 422 }
        )
      );
    }
    const settleDirectSpend = async (): Promise<void> => {
      await recordSpendEntry(resolveQueueEnv(), {
        userId: auth.user.id,
        kind: 'settled',
        units: taskEstimate.estimatedUnits,
        estimatedUnits: taskEstimate.estimatedUnits,
        capUnits: budgetCap.capUnits,
        mode,
        basis: 'pre-run-estimate',
      });
    };

    if (mode === 'council') {
      // `modelId` هنا اختيار المستخدم لا ثابت: تثبيته على `auto` كان يُلغي
      // اختياره من القائمة. `assignSeatModels` يحترم الاختيار الصريح.
      // ذاكرة القرار: العميل يرسل آخر قرارات المجلس (بلا آراء ولا اعتراضات)،
      // وتُمرَّر على نزع البيانات الشخصية قبل أي مقعد — نفس مسار الطلب.
      const priorDecisions = sanitizePriorDecisions(body?.priorDecisions).map((d) => ({
        ...d,
        rationale: redactPii(d.rationale, piiVault).slice(0, 240),
        prompt: redactPii(d.prompt, piiVault).slice(0, 120),
      }));
      const { session, routing } = await runCouncil(prompt, lang, apiSettings, currentFiles, {
        history,
        signal: req.signal,
        modelId,
        preferAlternativeProvider,
        priorDecisions,
      });
      // النصّ النهائي من دالة العرض نفسها: لا نسخة ثانية تتقادم في الواجهة.
      const content = councilSummary(session, lang);
      // تسوية في الدفتر فقط عند مقاعد حية فعلًا — المجلس القالبي الكلي $0.
      if (session.liveSeats > 0) await settleDirectSpend();
      return withCookies(
        NextResponse.json(
          rehydratePayload(
            {
              content,
              thinking:
                lang === 'ar'
                  ? `عقد المجلس على ${session.opinions.length} مقاعد؛ الاعتراضات الموسومة: ${session.objections.length}.`
                  : `Convened ${session.opinions.length} seats; tagged objections: ${session.objections.length}.`,
              thinkingDurationMs: 0,
              toolCalls: [],
              updatedFiles: [],
              terminalOutput: [],
              suggestions:
                lang === 'ar'
                  ? ['ارفع الاعتراض المانع بشروط', 'حوّل الشروط إلى مهام Kanban']
                  : ['Resolve the blocking objection', 'Turn conditions into Kanban tasks'],
              modelLabel:
                session.liveSeats > 0
                  ? `Council · ${session.liveSeats} live / ${session.simulatedSeats} template · ${new Set(routing.map((r) => r.modelId)).size} model(s)`
                  : 'Council · all-template (no provider configured)',
              simulated: session.liveSeats === 0,
              council: {
                prompt: session.prompt,
                opinions: session.opinions,
                decision: session.decision,
                rationale: lang === 'ar' ? session.rationaleAr : session.rationaleEn,
                liveSeats: session.liveSeats,
                simulatedSeats: session.simulatedSeats,
                routing,
              },
            },
            piiVault
          )
        )
      );
    }

    if (mode === 'battle') {
      const battle = await runRealBattle(
        prompt,
        lang,
        apiSettings,
        currentFiles,
        history,
        requestedPair,
        req.signal
      );
      if (battle && battle !== 'needs-second-model') {
        await settleDirectSpend();
        return withCookies(NextResponse.json(rehydratePayload(battle, piiVault)));
      }
      const builtin = runBuiltinAgent(prompt, lang, mode, modelId, enabledConnectors, currentFiles);
      const fallbackReason =
        battle === 'needs-second-model'
          ? lang === 'ar'
            ? 'وضع المواجهة الحقيقية يحتاج مزوّدَي نماذج مختلفين مفعّلين (مثلاً Gemini + OpenRouter/OpenAI). المعروض الآن محاكاة تجريبية.'
            : 'A real battle requires two distinct configured model providers (e.g. Gemini + OpenRouter/OpenAI). Showing a simulated demo battle.'
          : 'battle-external-unavailable';
      return withCookies(NextResponse.json(rehydratePayload({ ...builtin, fallbackReason }, piiVault)));
    }

    if (wantsStream) {
      return withCookies(
        sseResponse(async (emit, signal) => {
          // Stream-safe PII rehydration: a placeholder may split across chunk
          // boundaries, so deltas pass through a hold-back rehydrator and the
          // authoritative 'done' payload is always fully rehydrated.
          const streamRh = createStreamRehydrator(piiVault);
          const emitDelta = (delta: string) => {
            const safe = streamRh.push(delta);
            if (safe) emit('chunk', { delta: safe });
          };
          const finishWith = (payload: AgentPayload) => {
            const tail = streamRh.flush();
            if (tail) emit('chunk', { delta: tail });
            emit('done', rehydratePayload(payload, piiVault));
          };
          if (apiSettings.provider !== 'builtin') {
            const streamStartedAt = Date.now();
            // Direct mode: true token-by-token upstream SSE (no file edits).
            if (mode === 'direct') {
              let emittedDelta = false;
              try {
                emit('status', { phase: 'streaming', simulated: false, modelId });
                const streamed = await streamExternalLLM(
                  prompt,
                  lang,
                  apiSettings,
                  currentFiles,
                  (delta) => {
                    emittedDelta = true;
                    emitDelta(delta);
                  },
                  { modelId, history, signal, preferAlternativeProvider }
                );
                if (streamed) {
                  finishWith(streamed);
                  return;
                }
              } catch (err) {
                if (signal.aborted) return;
                if (emittedDelta) emit('status', { phase: 'reset' });
                const streamErrCode = sanitizeFallbackReason(err);
                console.warn('External SSE unavailable:', streamErrCode);
                // Prevent 60s + 60s double-timeout or retrying after hard safety violations.
                const skipBufferedRetry =
                  streamErrCode === 'upstream-timeout' ||
                  streamErrCode === 'upstream-response-too-large' ||
                  streamErrCode === 'upstream-stream-line-too-long' ||
                  streamErrCode === 'invalid-custom-base-url' ||
                  Date.now() - streamStartedAt >= STREAM_FALLBACK_BUDGET_MS;
                if (skipBufferedRetry) {
                  const builtin = runBuiltinAgent(prompt, lang, mode, modelId, enabledConnectors, currentFiles);
                  finishWith({ ...builtin, fallbackReason: streamErrCode });
                  return;
                }
              }
            }

            // Agent mode (or SSE fallback): the tool loop (plan → execute →
            // verify) produces the envelope, then reveal it progressively.
            try {
              emit('status', { phase: 'generating', simulated: false, modelId });
              const external = await runAgentLoop(
                prompt,
                lang,
                apiSettings,
                currentFiles,
                {
                  modelId,
                  history,
                  signal,
                  preferAlternativeProvider,
                  onStep: (s) =>
                    emit('status', {
                      phase: 'tool',
                      simulated: false,
                      modelId,
                      step: s.step,
                      tool: s.tool,
                      ok: s.ok,
                    }),
                }
              );
              if (external) {
                const words = external.content.split(/(\s+)/);
                let buf = '';
                for (let i = 0; i < words.length; i++) {
                  if (signal.aborted) return;
                  buf += words[i];
                  if (buf.length >= 24 || i === words.length - 1) {
                    emitDelta(buf);
                    buf = '';
                  }
                }
                finishWith(external);
                return;
              }
            } catch (err) {
              if (signal.aborted) return;
              const reason = sanitizeFallbackReason(err);
              const builtin = runBuiltinAgent(prompt, lang, mode, modelId, enabledConnectors, currentFiles);
              finishWith({ ...builtin, fallbackReason: reason });
              return;
            }
          }

          const builtin = runBuiltinAgent(prompt, lang, mode, modelId, enabledConnectors, currentFiles);
          const words = builtin.content.split(/(\s+)/);
          let buf = '';
          for (let i = 0; i < words.length; i++) {
            if (signal.aborted) return;
            buf += words[i];
            if (buf.length >= 18 || i === words.length - 1) {
              emitDelta(buf);
              buf = '';
            }
            await new Promise((r) => setTimeout(r, 8));
          }
          finishWith(builtin);
        }, req.signal)
      );
    }

    // الذاكرة الدلالية: تُفحص قبل النموذج، ولا تُستخدم إلا لطلب بسيط خالٍ من
    // البيانات الشخصية والسياق المعقّد والبثّ (انظر isCacheEligible).
    const cacheEligible = isCacheEligible({
      mode,
      piiRedactions: piiVault.total,
      historyTurns: history.length,
      fileCount: currentFiles.length,
      connectorCount: enabledConnectors.length,
      prompt,
      provider: apiSettings.provider,
      streaming: false,
      usesStatefulTools: enabledConnectors.length > 0,
    });
    const cacheEnv = cacheEligible ? resolveResponseCacheEnv() : null;
    const cacheHash = cacheEligible ? await buildPromptHash(prompt, modelId, lang) : '';
    // قياس الطبقة الدلالية: صف ثانٍ من دالة المطابقة يُرجع الموجّه المطابق كي
    // تُقاس الكلمات الفارقة. معطّل افتراضياً (ENABLE_SEMANTIC_PROBE=1 فقط)،
    // وعند التعطيل لا يُضاف أي شيء على الطلب.
    const probeEnabled = cacheEligible && resolveProbeEnv().enabled;
    if (cacheEligible) {
      const hit = await lookupCachedResponse(cacheEnv, {
        userId: auth.user.id,
        promptHash: cacheHash,
        prompt,
        includeRunnerUp: probeEnabled,
      });
      if (hit) {
        if (probeEnabled) {
          // بعد الاختيار، وقبل الرد: لا يرمي، ولا يؤخّر أكثر من مهلته القصيرة.
          trackProbeTask(maybeRecordProbe(cacheEnv, auth.user.id, {
            cacheEligible,
            similarity: hit.similarity,
            prompt,
            matchedPrompt: hit.matchedPrompt ?? null,
          }));
        }
        // قياس الإصابة قبل الرد: عدّاد في الذاكرة + Redis اختياري، لا يؤخّر الرد.
        recordCacheLookup(hit.similarity === 1 ? 'hit-exact' : 'hit-semantic');
        return withCookies(NextResponse.json(rehydratePayload(buildCachedResult(hit, lang), piiVault)));
      }
      recordCacheLookup('miss');
    } else {
      // طلب غير مؤهّل للكاش (بيانات شخصية/سياق/أدوات) — يُقاس كي لا تُقرأ
      // نسبة الإصابة على أساس عيّنة منقوصة.
      recordCacheLookup('skipped');
    }

    let fallbackReason: string | undefined;
    if (apiSettings.provider !== 'builtin') {
      try {
        // الوضع agent يمر عبر حلقة الأدوات؛ direct يبقى استدعاءً واحداً مباشراً.
        const externalResult =
          mode === 'agent'
            ? await runAgentLoop(prompt, lang, apiSettings, currentFiles, {
                modelId,
                history,
                signal: req.signal,
                preferAlternativeProvider,
              })
            : await runExternalLLM(prompt, lang, mode, apiSettings, currentFiles, {
                modelId,
                history,
                signal: req.signal,
                preferAlternativeProvider,
              });
        if (externalResult) {
          // حفظ في الخلفية المنطقية: لا نؤخّر الرد أكثر من مهلة الكاش القصيرة،
          // وفشل الحفظ لا يؤثر على الإجابة إطلاقاً (best-effort).
          if (cacheEligible && externalResult.content.trim()) {
            await storeCachedResponse(cacheEnv, {
              userId: auth.user.id,
              promptHash: cacheHash,
              prompt,
              responseText: externalResult.content,
              model: externalResult.modelLabel,
            });
          }
          // تسوية بالتقدير قبل التشغيل (المحرك لا يعيد عدّاد الرموز للمسار)؛
          // النتائج المحاكاة $0 فلا تُسوّى.
          if (!externalResult.simulated) await settleDirectSpend();
          return withCookies(NextResponse.json(rehydratePayload(externalResult, piiVault)));
        }
        fallbackReason = 'no-api-key-configured';
      } catch (llmErr) {
        if (req.signal.aborted) {
          return withCookies(NextResponse.json({ error: 'aborted' }, { status: 499 }));
        }
        fallbackReason = sanitizeFallbackReason(llmErr);

        // نفاد حصة أو انقطاع شبكة ⟵ لا نرمي عمل المستخدم: مهمة مؤجلة (202).
        if (isDeferrableFailure(fallbackReason)) {
          const queued = await tryEnqueueOfflineJob({
            userId: auth.user.id,
            prompt,
            lang,
            mode,
            modelId,
            files: currentFiles,
            piiRedactions: piiVault.total,
            wantsStream: false,
            optedOut: body?.queueOnQuotaExhausted === false,
            reason: fallbackReason,
            budget: {
              estimatedUnits: taskEstimate.estimatedUnits,
              capUnits: budgetCap.capUnits,
            },
          });
          if (queued) {
            return withCookies(
              NextResponse.json(
                {
                  queued: true,
                  jobId: queued.id,
                  deduplicated: queued.deduplicated,
                  status: 'queued',
                  fallbackReason,
                  budget: {
                    estimatedUnits: taskEstimate.estimatedUnits,
                    capUnits: budgetCap.capUnits,
                    reservedRecorded: queued.reservedRecorded,
                  },
                  message:
                    lang === 'ar'
                      ? 'نفدت حصة المزوّد الآن — حُفظ طلبك في الطابور وسيُنفَّذ تلقائياً.'
                      : 'The provider quota is exhausted right now — your request was queued and will run automatically.',
                },
                { status: 202 }
              )
            );
          }
        }

        console.warn('External LLM call failed, using builtin demo engine:', fallbackReason);
      }
    }

    const result = runBuiltinAgent(prompt, lang, mode, modelId, enabledConnectors, currentFiles);
    return withCookies(NextResponse.json(rehydratePayload({ ...result, fallbackReason }, piiVault)));
  } catch (error) {
    console.error('Agent route error:', sanitizeFallbackReason(error));
    return withCookies(
      NextResponse.json(
        { error: 'Failed to process agent request' },
        { status: 500 }
      )
    );
  }
}
