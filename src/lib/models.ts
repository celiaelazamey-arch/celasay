import capabilityProfilesConfig from '../../config/capability-profiles.json';
import type { ApiSettings, SelectableModel } from '@/types/arena';

/**
 * 2027-supported model catalog (verified against vendor deprecation docs as of
 * 2026-12-04):
 * - OpenAI: gpt-4o-mini / gpt-4.1 shut down 2027-01-14 → gpt-6-luna.
 * - Gemini: gemini-2.0-flash shut down 2026-06-01; 2.5 generation superseded →
 *   gemini-3.6-flash / gemini-3.6-pro.
 * - Anthropic: claude-sonnet-4 / 4-5 / 3-7 retired → claude-sonnet-4-6 /
 *   claude-sonnet-5-5.
 */
export const SELECTABLE_MODELS: SelectableModel[] = [
  {
    id: 'auto',
    name: 'Auto (2027 Router)',
    provider: 'Celasay Router',
    badge: 'Recommended',
    elo: 1412,
    speed: 'Balanced',
  },
  {
    id: 'gpt-6-luna',
    name: 'GPT-6 Luna',
    provider: 'OpenAI',
    badge: 'Coding',
    elo: 1408,
    speed: 'Fast',
  },
  {
    id: 'gemini-3.6-flash',
    name: 'Gemini 3.6 Flash',
    provider: 'Google',
    badge: '1M Context',
    elo: 1405,
    speed: 'Fast',
  },
  {
    id: 'claude-sonnet-4-6',
    name: 'Claude Sonnet 4.6',
    provider: 'Anthropic',
    badge: 'Top Agent',
    elo: 1410,
    speed: 'Balanced',
  },
  {
    id: 'claude-sonnet-5-5',
    name: 'Claude Sonnet 5.5',
    provider: 'Anthropic',
    badge: 'Frontier',
    elo: 1418,
    speed: 'Deep',
  },
];

/** Map legacy / retired IDs stored in localStorage or older sessions to 2027 IDs. */
const RETIRED_MODEL_MAP: Record<string, string> = {
  'claude-sonnet-4': 'claude-sonnet-4-6',
  'claude-sonnet-4-5': 'claude-sonnet-4-6',
  'claude-3-7-sonnet': 'claude-sonnet-4-6',
  'claude-3.7-sonnet': 'claude-sonnet-4-6',
  'anthropic/claude-3.7-sonnet': 'claude-sonnet-4-6',
  'gpt-4.1': 'gpt-6-luna',
  'gpt-4o': 'gpt-6-luna',
  'gpt-4o-mini': 'gpt-6-luna',
  'openai/gpt-4o-mini': 'gpt-6-luna',
  'gemini-2.0-flash': 'gemini-3.6-flash',
  'gemini-2.5-flash': 'gemini-3.6-flash',
  'gemini-2.5-pro': 'gemini-3.6-flash',
  'deepseek-r1': 'auto',
  'qwen-3-coder': 'auto',
};

export function normalizeModelId(raw: string | null | undefined): string {
  const id = (raw || 'auto').trim();
  if (SELECTABLE_MODELS.some((m) => m.id === id)) return id;
  if (RETIRED_MODEL_MAP[id]) return RETIRED_MODEL_MAP[id];
  return 'auto';
}

export interface ResolvedModel {
  catalogId: string;
  /** Exact model string sent to the upstream provider. */
  upstreamModel: string;
  displayName: string;
  vendor: 'openai' | 'gemini' | 'anthropic';
  /** Which OpenAI-compatible endpoint family can serve this model. */
  requiredProvider: 'openai' | 'gemini' | 'openrouter';
}

interface ModelSpec {
  vendor: 'openai' | 'gemini' | 'anthropic';
  bare: string;
  openrouter: string;
}

const MODEL_SPECS: Record<string, ModelSpec> = {
  'gpt-6-luna': {
    vendor: 'openai',
    bare: 'gpt-6-luna',
    openrouter: 'openai/gpt-6-luna',
  },
  'gemini-3.6-flash': {
    vendor: 'gemini',
    bare: 'gemini-3.6-flash',
    openrouter: 'google/gemini-3.6-flash',
  },
  'claude-sonnet-4-6': {
    vendor: 'anthropic',
    bare: 'claude-sonnet-4-6',
    openrouter: 'anthropic/claude-sonnet-4-6',
  },
  'claude-sonnet-5-5': {
    vendor: 'anthropic',
    bare: 'claude-sonnet-5-5',
    openrouter: 'anthropic/claude-sonnet-5-5',
  },
};

export const PROVIDER_ENDPOINTS = {
  openai: {
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-6-luna',
    vendor: 'openai' as const,
  },
  gemini: {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-3.6-flash',
    vendor: 'gemini' as const,
  },
  openrouter: {
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-6-luna',
    vendor: 'openai' as const,
  },
};

export function serverKeyForProvider(
  provider: 'openai' | 'gemini' | 'openrouter',
  env: Record<string, string | undefined> = process.env
): string {
  // Strict separation: Gemini ONLY reads GEMINI_API_KEY — never OPENAI_API_KEY.
  if (provider === 'gemini') return (env.GEMINI_API_KEY || '').trim();
  if (provider === 'openrouter') return (env.OPENROUTER_API_KEY || '').trim();
  return (env.OPENAI_API_KEY || '').trim();
}

/** True when an explicit customModel / customBaseUrl override is active. */
export function hasCustomEndpointOverride(settings: ApiSettings): boolean {
  return Boolean(settings.baseUrl?.trim() || settings.customModel?.trim());
}

/**
 * Resolves the UI dropdown selection (`modelId`) + provider settings into the
 * actual provider endpoint, API key source, and upstream model string.
 *
 * Rules:
 * - Explicit `customModel` / `baseUrl` (BYOK advanced override) wins as-is.
 * - With `modelId: 'auto'`: use the selected provider's 2027 default.
 * - With a specific 2027 model:
 *   - openai model → OpenAI provider (if provider is openai/auto or has key).
 *   - gemini model → Gemini provider (if provider is gemini or has key).
 *   - claude model → OpenRouter (Anthropic is served via OpenRouter or a
 *     custom OpenAI-compatible endpoint).
 *   - If the UI provider mismatches the model vendor and the matching provider
 *     has no key while OpenRouter does, route through OpenRouter and report
 *     the real routed model label.
 */
export type CapabilityProfileId = 'tier-fast' | 'tier-balanced' | 'tier-deep';

export interface CapabilityProfileSpec {
  profileId: CapabilityProfileId;
  legacyTier: 'fast_lite' | 'balanced' | 'reasoning_frontier';
  orderedModelIds: readonly string[];
}

export const CONTEXT_SAFETY_FACTOR: number =
  capabilityProfilesConfig.contextSafetyFactor;

export interface ModelCapabilitySpec {
  maxContextTokens: number;
  supportsToolLoop?: boolean;
  supportsStructuredJson?: boolean;
}

export const MODEL_CAPABILITIES: Readonly<
  Record<string, ModelCapabilitySpec>
> = capabilityProfilesConfig.modelCapabilities;

export const CAPABILITY_PROFILES: Readonly<
  Record<CapabilityProfileId, CapabilityProfileSpec>
> = capabilityProfilesConfig.profiles as unknown as Record<
  CapabilityProfileId,
  CapabilityProfileSpec
>;

export function isCapabilityProfileId(
  value: string | null | undefined
): value is CapabilityProfileId {
  return (
    value === 'tier-fast' ||
    value === 'tier-balanced' ||
    value === 'tier-deep'
  );
}

export function getCapabilityProfile(
  profileId: CapabilityProfileId
): CapabilityProfileSpec {
  return CAPABILITY_PROFILES[profileId];
}

export function maxContextTokensForModel(modelId: string): number | undefined {
  return MODEL_CAPABILITIES[modelId]?.maxContextTokens;
}

export function estimateMessagesTokens(
  messages: readonly { content: string }[]
): number {
  let totalChars = 0;
  for (const msg of messages) {
    if (typeof msg?.content === 'string') {
      totalChars += msg.content.length;
    }
  }
  return Math.ceil(totalChars / 3.5) + messages.length * 6;
}

export function safeContextLimitTokens(
  maxContextTokens: number | undefined,
  safetyFactor: number = CONTEXT_SAFETY_FACTOR
): number | null {
  if (
    typeof maxContextTokens !== 'number' ||
    !Number.isFinite(maxContextTokens) ||
    maxContextTokens <= 0
  ) {
    return null;
  }
  return Math.floor(maxContextTokens * safetyFactor);
}

export function exceedsModelContextWindow(
  estimatedInputTokens: number,
  maxContextTokens: number | undefined,
  safetyFactor: number = CONTEXT_SAFETY_FACTOR
): boolean {
  const limit = safeContextLimitTokens(maxContextTokens, safetyFactor);
  if (limit === null) return false;
  return estimatedInputTokens > limit;
}

type ConcreteProvider = 'openai' | 'gemini' | 'openrouter';

export interface ResolvedRequestTarget {
  provider: ConcreteProvider;
  baseUrl: string;
  apiKey: string;
  upstreamModel: string;
  displayName: string;
  vendor: 'openai' | 'gemini' | 'anthropic';
  isCustomBaseUrl: boolean;
  maxContextTokens?: number;
}

function attachContextBudget(target: ResolvedRequestTarget): ResolvedRequestTarget {
  if (target.isCustomBaseUrl || target.maxContextTokens !== undefined) {
    return target;
  }
  const maxCtx = maxContextTokensForModel(catalogIdFromTarget(target));
  return maxCtx !== undefined ? { ...target, maxContextTokens: maxCtx } : target;
}

export function resolveModelForRequest(
  modelId: string,
  settings: ApiSettings
): ResolvedRequestTarget | null {
  if (settings.provider === 'builtin') return null;

  const customBase = settings.baseUrl?.trim() || '';
  const userKey = settings.apiKey?.trim() || '';
  const customModel = settings.customModel?.trim() || '';
  const userProvider: ConcreteProvider =
    settings.provider === 'auto' ? 'openai' : settings.provider;

  if (customBase || customModel) {
    // Neither custom baseUrl nor arbitrary customModel overrides may use a
    // server-owned API key — both require the caller's own BYOK key so users
    // cannot exfiltrate server keys or route unapproved/high-cost models onto
    // server quota.
    const key = userKey;
    if (!key) return null;
    const endpoint = PROVIDER_ENDPOINTS[userProvider];
    const upstreamModel =
      customModel ||
      (userProvider === 'openrouter'
        ? MODEL_SPECS[normalizeModelId(modelId)]?.openrouter || endpoint.defaultModel
        : endpoint.defaultModel);
    return {
      provider: userProvider,
      baseUrl: customBase || endpoint.baseUrl,
      apiKey: key,
      upstreamModel,
      displayName: upstreamModel,
      vendor: endpoint.vendor,
      isCustomBaseUrl: Boolean(customBase),
    };
  }

  const normalized = normalizeModelId(modelId);

  if (normalized === 'auto') {
    if (settings.provider !== 'auto') {
      const key = userKey || serverKeyForProvider(settings.provider);
      if (!key) return null;
      const ep = PROVIDER_ENDPOINTS[settings.provider];
      return attachContextBudget({
        provider: settings.provider,
        baseUrl: ep.baseUrl,
        apiKey: key,
        upstreamModel: ep.defaultModel,
        displayName: ep.defaultModel,
        vendor: ep.vendor,
        isCustomBaseUrl: false,
      });
    }
    // Auto router: user BYOK key first (OpenAI-compatible), else first
    // configured server key among OpenAI → Gemini → OpenRouter.
    if (userKey) {
      const ep = PROVIDER_ENDPOINTS.openai;
      return attachContextBudget({
        provider: 'openai',
        baseUrl: ep.baseUrl,
        apiKey: userKey,
        upstreamModel: ep.defaultModel,
        displayName: ep.defaultModel,
        vendor: 'openai',
        isCustomBaseUrl: false,
      });
    }
    for (const p of ['openai', 'gemini', 'openrouter'] as const) {
      const key = serverKeyForProvider(p);
      if (!key) continue;
      const ep = PROVIDER_ENDPOINTS[p];
      return attachContextBudget({
        provider: p,
        baseUrl: ep.baseUrl,
        apiKey: key,
        upstreamModel: ep.defaultModel,
        displayName: ep.defaultModel,
        vendor: ep.vendor,
        isCustomBaseUrl: false,
      });
    }
    return null;
  }

  const spec = MODEL_SPECS[normalized];
  if (!spec) return null;
  const meta = SELECTABLE_MODELS.find((m) => m.id === normalized);

  // Candidate providers in preference order: exact vendor match first, then OpenRouter.
  const candidates: ConcreteProvider[] =
    spec.vendor === 'anthropic'
      ? ['openrouter']
      : [spec.vendor, 'openrouter'];

  // If the user explicitly picked a concrete provider in Settings, only use
  // providers compatible with the chosen model (never send an OpenAI key to Google).
  const allowed: ConcreteProvider[] =
    settings.provider !== 'auto' && !candidates.includes(settings.provider)
      ? []
      : [
          ...(settings.provider !== 'auto' ? [settings.provider] : []),
          ...candidates.filter((c) => c !== settings.provider),
        ];

  for (const p of allowed) {
    const useUserKey =
      p === settings.provider || (settings.provider === 'auto' && p === candidates[0]);
    const key = (useUserKey ? userKey : '') || serverKeyForProvider(p);
    if (!key) continue;
    const upstreamModel = p === 'openrouter' ? spec.openrouter : spec.bare;
    return attachContextBudget({
      provider: p,
      baseUrl: PROVIDER_ENDPOINTS[p].baseUrl,
      apiKey: key,
      upstreamModel,
      displayName: meta ? `${meta.name} (${p === 'openrouter' ? 'OpenRouter' : p})` : upstreamModel,
      vendor: spec.vendor,
      isCustomBaseUrl: false,
    });
  }

  return null;
}

/**
 * Ordered targets for the zero-configuration Auto router. The single-target
 * resolver above remains the compatibility contract for explicit model or
 * provider choices; only the exact `Auto + Auto` path may cross vendors.
 *
 * Key isolation is intentional: a user-supplied Auto key is treated as OpenAI
 * compatible, while Gemini and OpenRouter fallbacks can only read their own
 * server-side keys. A custom endpoint/model is never silently bypassed.
 */
export type AutoProvider = 'openai' | 'gemini' | 'openrouter';

/**
 * يستخرج معرّف الكتالوج الفعلي للنموذج الذي نُفِّذ لدى المزوّد (أو المعرّف المخصص).
 * يُستخدم لضمان تطابق سجل التوجيه (`routedModelId`) مع النموذج المستدعى فعلاً.
 */
export function catalogIdFromTarget(
  target: Pick<ResolvedRequestTarget, 'upstreamModel'>
): string {
  const raw = target.upstreamModel.trim();
  for (const [catalogId, spec] of Object.entries(MODEL_SPECS)) {
    if (raw === spec.bare || raw === spec.openrouter) {
      return catalogId;
    }
  }
  return raw || 'custom';
}

export function resolveModelCandidatesForRequest(
  modelId: string,
  settings: ApiSettings,
  autoProviderOrder: readonly AutoProvider[] = ['openai', 'gemini', 'openrouter'],
  capabilityProfileOrModelId?: CapabilityProfileId | string
): ResolvedRequestTarget[] {
  const normalized = normalizeModelId(modelId);
  if (
    normalized !== 'auto' ||
    settings.provider !== 'auto' ||
    hasCustomEndpointOverride(settings)
  ) {
    const target = resolveModelForRequest(modelId, settings);
    return target ? [target] : [];
  }

  const targets: ResolvedRequestTarget[] = [];
  const seen = new Set<string>();
  const pushUnique = (candidate: ResolvedRequestTarget | null) => {
    if (!candidate) return;
    const providerLabel =
      candidate.provider === 'openai'
        ? 'OpenAI'
        : candidate.provider === 'gemini'
          ? 'Gemini'
          : 'OpenRouter';
    const enriched = attachContextBudget({
      ...candidate,
      displayName: `${candidate.upstreamModel} (${providerLabel})`,
    });
    const key = `${enriched.provider}:${enriched.upstreamModel}`;
    if (seen.has(key)) return;
    seen.add(key);
    targets.push(enriched);
  };

  if (isCapabilityProfileId(capabilityProfileOrModelId)) {
    const profile = getCapabilityProfile(capabilityProfileOrModelId);
    for (const candidateModelId of profile.orderedModelIds) {
      pushUnique(resolveModelForRequest(candidateModelId, settings));
    }
  } else if (
    capabilityProfileOrModelId &&
    capabilityProfileOrModelId !== 'auto'
  ) {
    pushUnique(resolveModelForRequest(capabilityProfileOrModelId, settings));
  }

  const userOpenAiKey = settings.apiKey?.trim() || '';
  for (const provider of autoProviderOrder) {
    const apiKey =
      provider === 'openai'
        ? userOpenAiKey || serverKeyForProvider('openai')
        : serverKeyForProvider(provider);
    if (!apiKey) continue;
    const endpoint = PROVIDER_ENDPOINTS[provider];
    pushUnique({
      provider,
      baseUrl: endpoint.baseUrl,
      apiKey,
      upstreamModel: endpoint.defaultModel,
      displayName: `${endpoint.defaultModel} (${
        provider === 'openai' ? 'OpenAI' : provider === 'gemini' ? 'Gemini' : 'OpenRouter'
      })`,
      vendor: endpoint.vendor,
      isCustomBaseUrl: false,
    });
  }
  return targets;
}

/** Two distinct 2027 frontier models for real Battle mode. */
export function resolveBattlePair(settings: ApiSettings): string[] {
  if (hasCustomEndpointOverride(settings) && settings.provider !== 'builtin') {
    // OpenRouter with no single customModel override can route two distinct
    // catalog models; a single customModel/endpoint cannot form a 2-model battle.
    if (settings.provider === 'openrouter' && !settings.customModel.trim()) {
      return ['gpt-6-luna', 'claude-sonnet-4-6'];
    }
    return [];
  }
  const pair: string[] = [];
  for (const id of ['gpt-6-luna', 'claude-sonnet-4-6', 'gemini-3.6-flash']) {
    if (resolveModelForRequest(id, settings) && !pair.includes(id)) pair.push(id);
    if (pair.length === 2) break;
  }
  return pair;
}

// ---------------------------------------------------------------------------
// التوجيه الذكي للنماذج (Smart Model Routing) — كفاءة التكلفة والسرعة
// ---------------------------------------------------------------------------

export type TaskComplexity = 'simple' | 'moderate' | 'complex';

export interface ComplexityClassification {
  complexity: TaskComplexity;
  reason: string;
  capabilityProfileId: CapabilityProfileId;
  recommendedTier: 'fast_lite' | 'balanced' | 'reasoning_frontier';
  targetModelId: string;
}

export interface ModelRateSpec {
  inputMicroUsdPer1k: number;
  outputMicroUsdPer1k: number;
}

export type RateCardStatus = 'fresh' | 'stale';

export interface ReferenceRateCardMetadata {
  rateCardVersion: string;
  effectiveFrom: string;
  maxAgeDays: number;
}

/**
 * بطاقة أسعار مرجعية اصطناعية بوحدة micro-USD الصحيحة لكل 1000 توكن (`ref-tier-v1`)،
 * مع بيانات صلاحية (`effectiveFrom`, `maxAgeDays`) لكشف تقادم البطاقة في الإنتاج.
 */
export const REFERENCE_RATE_CARD_VERSION = 'ref-tier-v1' as const;

export const REFERENCE_RATE_CARD_METADATA: Readonly<ReferenceRateCardMetadata> =
  capabilityProfilesConfig.rateCardPolicy;

export const MODEL_REFERENCE_RATES: Readonly<Record<string, ModelRateSpec>> = {
  'gemini-3.6-flash': { inputMicroUsdPer1k: 400, outputMicroUsdPer1k: 1600 },
  'gpt-6-luna': { inputMicroUsdPer1k: 1500, outputMicroUsdPer1k: 6000 },
  'claude-sonnet-4-6': { inputMicroUsdPer1k: 2400, outputMicroUsdPer1k: 12000 },
  'claude-sonnet-5-5': { inputMicroUsdPer1k: 3000, outputMicroUsdPer1k: 15000 },
};

function hashDeterministicSnapshot(canonicalText: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < canonicalText.length; i += 1) {
    const code = canonicalText.charCodeAt(i);
    h1 ^= code & 0xff;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (code >>> 8) ^ (code & 0xff);
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  }
  return (
    h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')
  );
}

export function computeRateCardSnapshotHash(
  metadata: Readonly<ReferenceRateCardMetadata> = REFERENCE_RATE_CARD_METADATA,
  rates: Readonly<Record<string, ModelRateSpec>> = MODEL_REFERENCE_RATES
): string {
  const sortedModels = Object.keys(rates)
    .sort()
    .map((id) => `${id}:${rates[id].inputMicroUsdPer1k}:${rates[id].outputMicroUsdPer1k}`)
    .join('|');
  const canonical = `${metadata.rateCardVersion}|${metadata.effectiveFrom}|${metadata.maxAgeDays}|${sortedModels}`;
  return hashDeterministicSnapshot(canonical);
}

export function evaluateRateCardFreshness(
  evaluatedAtMs?: number,
  metadata: Readonly<ReferenceRateCardMetadata> = REFERENCE_RATE_CARD_METADATA,
  rates: Readonly<Record<string, ModelRateSpec>> = MODEL_REFERENCE_RATES
): {
  rateCardStatus: RateCardStatus;
  rateCardSnapshotHash: string;
} {
  const snapshotHash = computeRateCardSnapshotHash(metadata, rates);
  const effectiveMs = Date.parse(metadata.effectiveFrom);
  if (!Number.isFinite(effectiveMs)) {
    return { rateCardStatus: 'stale', rateCardSnapshotHash: snapshotHash };
  }
  const refMs =
    typeof evaluatedAtMs === 'number' && Number.isFinite(evaluatedAtMs)
      ? evaluatedAtMs
      : effectiveMs;
  const maxAgeMs = Math.max(0, metadata.maxAgeDays) * 86_400_000;
  const rateCardStatus: RateCardStatus =
    refMs > effectiveMs + maxAgeMs ? 'stale' : 'fresh';
  return { rateCardStatus, rateCardSnapshotHash: snapshotHash };
}

export function estimateTokensCostMicroUsd(
  modelId: string,
  inputTokens: number,
  outputTokens: number,
  rates: Readonly<Record<string, ModelRateSpec>> = MODEL_REFERENCE_RATES
): number | null {
  const rate = rates[modelId];
  if (!rate) return null;
  if (
    !Number.isFinite(inputTokens) ||
    !Number.isFinite(outputTokens) ||
    inputTokens < 0 ||
    outputTokens < 0
  ) {
    return null;
  }
  const inCount = Math.floor(inputTokens);
  const outCount = Math.floor(outputTokens);
  return Math.ceil(
    (inCount * rate.inputMicroUsdPer1k + outCount * rate.outputMicroUsdPer1k) /
      1000
  );
}

export interface RoutingTelemetryInput {
  /** النموذج الذي نفّذ الاستجابة فعلياً لدى المزوّد. */
  invokedModelId?: string;
  inputTokens?: number;
  outputTokens?: number;
  observedDurationMs?: number;
  /** زمن خط الأساس المقيس فعلياً في بيئة تقييم مقارنة فقط. */
  baselineDurationMs?: number;
  /** لحظة التقييم لفحص صلاحية بطاقة الأسعار في بيئة التشغيل الحية. */
  evaluatedAtMs?: number;
}

export interface RoutingMetricProof {
  taskComplexity: TaskComplexity;
  profileId: CapabilityProfileId;
  /** النموذج الموصى به ابتداءً من ملف القدرات (`CapabilityProfile`). */
  intendedModelId: string;
  /** النموذج الذي نُفِّذ فعلياً لدى المزوّد. */
  routedModelId: string;
  fallbackApplied: boolean;
  baselineModelId: string;
  rateCardVersion: string;
  rateCardStatus: RateCardStatus;
  rateCardSnapshotHash: string;
  measuredTokens: boolean;
  estimatedCostMicroUsd: number | null;
  baselineCostMicroUsd: number | null;
  /** نسبة فرق السعر المعياري أو المقيس مقابل خط الأساس؛ `null` لنموذج مخصص غير مسعّر. */
  unitCostReductionPct: number | null;
  observedDurationMs: number | null;
  /** يُحسب فقط عند تمرير زمن خط أساس مقيس فعلاً؛ وإلا `null` بلا ادعاء سرعة ثابتة. */
  latencyImprovementPct: number | null;
  qualityPreserved: boolean;
}

export function capabilityProfileForComplexity(
  complexity: TaskComplexity
): CapabilityProfileId {
  if (complexity === 'simple') return 'tier-fast';
  if (complexity === 'complex') return 'tier-deep';
  return 'tier-balanced';
}

function buildClassificationFromProfile(
  complexity: TaskComplexity,
  reason: string
): ComplexityClassification {
  const capabilityProfileId = capabilityProfileForComplexity(complexity);
  const profile = getCapabilityProfile(capabilityProfileId);
  return {
    complexity,
    reason,
    capabilityProfileId,
    recommendedTier: profile.legacyTier,
    targetModelId: profile.orderedModelIds[0],
  };
}

/**
 * يصنف تعقيد المهمة حتمياً ومحلياً (0ms، $0، بلا شبكة) ويربطه بملف قدرات مجرد (`CapabilityProfile`)
 * مفصول تماماً عن أسماء النماذج الثابتة عبر `config/capability-profiles.json`:
 * - المهام البسيطة (استعلام، قراءة، تلخيص، ترجمة) ⟵ `tier-fast`
 * - المهام المعقدة (هندسة معمارية، تصحيح كود، مصادقة، نشر) ⟵ `tier-deep`
 * - المهام القياسية ⟵ `tier-balanced`
 */
export function classifyTaskComplexity(
  prompt: string,
  options?: { filesCount?: number }
): ComplexityClassification {
  const p = prompt.trim();
  const normalized = p.toLowerCase();
  const filesCount = options?.filesCount ?? 0;

  const COMPLEX_TRIGGERS = [
    'معماري', 'هيكلة', 'إصلاح كود', 'تطوير شامل', 'full-stack', 'architecture',
    'refactor', 'debug', 'database migration', 'security audit', 'مزامنة سحابية',
    'multi-step', 'متعدد الملفات', 'بناء مشروع', 'خطة تنفيذ', 'بوابة دخول',
    'قواعد بيانات', 'ترحيل', 'أمان', 'مصادقة متعددة',
  ];

  const SIMPLE_TRIGGERS = [
    'اقرأ', 'قراءة', 'لخص', 'تلخيص', 'ترجم', 'ترجمة', 'ما هو', 'أين', 'read',
    'summarize', 'translate', 'what is', 'check syntax', 'normalize', 'تطبيع',
    'استعلم', 'سطر واحد', 'معنى',
  ];

  const hasComplex = COMPLEX_TRIGGERS.some((t) => normalized.includes(t)) || filesCount >= 5;
  const hasSimple = SIMPLE_TRIGGERS.some((t) => normalized.includes(t));

  if (hasComplex) {
    return buildClassificationFromProfile(
      'complex',
      'Requires deep multi-file reasoning, architectural planning, or security isolation'
    );
  }

  if (hasSimple && p.length < 120 && filesCount <= 2) {
    return buildClassificationFromProfile(
      'simple',
      'Lightweight lookup, single-file reading, summarization, or lexical normalization'
    );
  }

  return buildClassificationFromProfile(
    'moderate',
    'Standard interactive code and chat operation'
  );
}

function intendedModelForComplexity(complexity: TaskComplexity): string {
  const profile = getCapabilityProfile(capabilityProfileForComplexity(complexity));
  return profile.orderedModelIds[0];
}

/**
 * تقييم حتمي وصادق لتوجيه النموذج:
 * - يربط `routedModelId` بالنموذج المستدعى فعلاً (`invokedModelId`) بجانب `profileId` ويكشف أي تحويل احتياطي (`fallbackApplied`).
 * - يتحقق من صلاحية بطاقة الأسعار (`rateCardStatus`) ويثبّت بصمتها (`rateCardSnapshotHash`).
 * - يحسب فرق التكلفة بوحدة micro-USD الصحيحة من التوكنز الفعلية إن توفرت (`measuredTokens: true`)،
 *   أو كنسبة سعر الوحدة المرجعي (`measuredTokens: false`) دون اختراع عدّادات توكن.
 * - لا يدّعي أي نسبة تسريع زمني (`latencyImprovementPct = null`) ما لم يُمرَّر زمن خط أساس مقيس فعلاً.
 */
export function computeRoutingEfficiency(
  complexity: TaskComplexity,
  telemetry?: RoutingTelemetryInput
): RoutingMetricProof {
  const profileId = capabilityProfileForComplexity(complexity);
  const baselineModelId = getCapabilityProfile('tier-deep').orderedModelIds[0];
  const intendedModelId = intendedModelForComplexity(complexity);
  const routedModelId = telemetry?.invokedModelId?.trim() || intendedModelId;
  const fallbackApplied = routedModelId !== intendedModelId;
  const { rateCardStatus, rateCardSnapshotHash } = evaluateRateCardFreshness(
    telemetry?.evaluatedAtMs
  );

  const hasValidTokens =
    typeof telemetry?.inputTokens === 'number' &&
    Number.isFinite(telemetry.inputTokens) &&
    telemetry.inputTokens >= 0 &&
    typeof telemetry?.outputTokens === 'number' &&
    Number.isFinite(telemetry.outputTokens) &&
    telemetry.outputTokens >= 0;

  const estimatedCostMicroUsd = hasValidTokens
    ? estimateTokensCostMicroUsd(
        routedModelId,
        telemetry!.inputTokens!,
        telemetry!.outputTokens!
      )
    : null;
  const baselineCostMicroUsd = hasValidTokens
    ? estimateTokensCostMicroUsd(
        baselineModelId,
        telemetry!.inputTokens!,
        telemetry!.outputTokens!
      )
    : null;
  const measuredTokens =
    hasValidTokens &&
    estimatedCostMicroUsd !== null &&
    baselineCostMicroUsd !== null;

  let unitCostReductionPct: number | null = null;
  if (measuredTokens && baselineCostMicroUsd! > 0) {
    unitCostReductionPct = Math.round(
      ((baselineCostMicroUsd! - estimatedCostMicroUsd!) /
        baselineCostMicroUsd!) *
        100
    );
  } else if (MODEL_REFERENCE_RATES[routedModelId]) {
    // نسبة سعر الوحدة المرجعي عند مزيج 3:1 (إدخال:إخراج) مع وسم صريح measuredTokens=false
    const unitRouted = estimateTokensCostMicroUsd(routedModelId, 3000, 1000)!;
    const unitBase = estimateTokensCostMicroUsd(baselineModelId, 3000, 1000)!;
    unitCostReductionPct = Math.round(((unitBase - unitRouted) / unitBase) * 100);
  }

  const observedDurationMs =
    typeof telemetry?.observedDurationMs === 'number' &&
    Number.isFinite(telemetry.observedDurationMs) &&
    telemetry.observedDurationMs >= 0
      ? Math.round(telemetry.observedDurationMs)
      : null;

  const latencyImprovementPct =
    observedDurationMs !== null &&
    typeof telemetry?.baselineDurationMs === 'number' &&
    Number.isFinite(telemetry.baselineDurationMs) &&
    telemetry.baselineDurationMs > 0
      ? Math.round(
          ((telemetry.baselineDurationMs - observedDurationMs) /
            telemetry.baselineDurationMs) *
            100
        )
      : null;

  const balancedAllowed = getCapabilityProfile('tier-balanced').orderedModelIds.slice(0, 2);
  const qualityPreserved =
    complexity === 'complex'
      ? routedModelId === baselineModelId
      : complexity === 'moderate'
        ? balancedAllowed.includes(routedModelId) ||
          routedModelId === baselineModelId
        : Boolean(MODEL_REFERENCE_RATES[routedModelId]);

  return {
    taskComplexity: complexity,
    profileId,
    intendedModelId,
    routedModelId,
    fallbackApplied,
    baselineModelId,
    rateCardVersion: REFERENCE_RATE_CARD_VERSION,
    rateCardStatus,
    rateCardSnapshotHash,
    measuredTokens,
    estimatedCostMicroUsd,
    baselineCostMicroUsd,
    unitCostReductionPct,
    observedDurationMs,
    latencyImprovementPct,
    qualityPreserved,
  };
}
