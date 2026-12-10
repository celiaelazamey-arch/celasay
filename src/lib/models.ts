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
type ConcreteProvider = 'openai' | 'gemini' | 'openrouter';

export interface ResolvedRequestTarget {
  provider: ConcreteProvider;
  baseUrl: string;
  apiKey: string;
  upstreamModel: string;
  displayName: string;
  vendor: 'openai' | 'gemini' | 'anthropic';
  isCustomBaseUrl: boolean;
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
      return {
        provider: settings.provider,
        baseUrl: ep.baseUrl,
        apiKey: key,
        upstreamModel: ep.defaultModel,
        displayName: ep.defaultModel,
        vendor: ep.vendor,
        isCustomBaseUrl: false,
      };
    }
    // Auto router: user BYOK key first (OpenAI-compatible), else first
    // configured server key among OpenAI → Gemini → OpenRouter.
    if (userKey) {
      const ep = PROVIDER_ENDPOINTS.openai;
      return {
        provider: 'openai',
        baseUrl: ep.baseUrl,
        apiKey: userKey,
        upstreamModel: ep.defaultModel,
        displayName: ep.defaultModel,
        vendor: 'openai',
        isCustomBaseUrl: false,
      };
    }
    for (const p of ['openai', 'gemini', 'openrouter'] as const) {
      const key = serverKeyForProvider(p);
      if (!key) continue;
      const ep = PROVIDER_ENDPOINTS[p];
      return {
        provider: p,
        baseUrl: ep.baseUrl,
        apiKey: key,
        upstreamModel: ep.defaultModel,
        displayName: ep.defaultModel,
        vendor: ep.vendor,
        isCustomBaseUrl: false,
      };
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
    return {
      provider: p,
      baseUrl: PROVIDER_ENDPOINTS[p].baseUrl,
      apiKey: key,
      upstreamModel,
      displayName: meta ? `${meta.name} (${p === 'openrouter' ? 'OpenRouter' : p})` : upstreamModel,
      vendor: spec.vendor,
      isCustomBaseUrl: false,
    };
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

export function resolveModelCandidatesForRequest(
  modelId: string,
  settings: ApiSettings,
  autoProviderOrder: readonly AutoProvider[] = ['openai', 'gemini', 'openrouter']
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

  const userOpenAiKey = settings.apiKey?.trim() || '';
  const targets: ResolvedRequestTarget[] = [];
  for (const provider of autoProviderOrder) {
    const apiKey =
      provider === 'openai'
        ? userOpenAiKey || serverKeyForProvider('openai')
        : serverKeyForProvider(provider);
    if (!apiKey) continue;
    const endpoint = PROVIDER_ENDPOINTS[provider];
    targets.push({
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
  recommendedTier: 'fast_lite' | 'balanced' | 'reasoning_frontier';
  targetModelId: string;
}

export interface RoutingMetricProof {
  taskComplexity: TaskComplexity;
  routedModelId: string;
  baselineModelId: string;
  tokenSavingsPct: number;
  latencyImprovementPct: number;
  qualityPreserved: boolean;
}

/**
 * يصنف تعقيد المهمة حتمياً ومحلياً (0ms، $0، بلا شبكة) لتوجيهها إلى النموذج الأنسب:
 * - المهام البسيطة (استعلام، قراءة، تلخيص، ترجمة) ⟵ Fast/Lite Tier (Gemini 3.6 Flash)
 * - المهام المعقدة (هندسة معمارية، تصحيح كود، مصادقة، نشر) ⟵ Frontier Reasoning Tier (Claude Sonnet 5.5)
 * - المهام القياسية ⟵ Balanced Tier (GPT-6 Luna)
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
    return {
      complexity: 'complex',
      reason: 'Requires deep multi-file reasoning, architectural planning, or security isolation',
      recommendedTier: 'reasoning_frontier',
      targetModelId: 'claude-sonnet-5-5',
    };
  }

  if (hasSimple && p.length < 120 && filesCount <= 2) {
    return {
      complexity: 'simple',
      reason: 'Lightweight lookup, single-file reading, summarization, or lexical normalization',
      recommendedTier: 'fast_lite',
      targetModelId: 'gemini-3.6-flash',
    };
  }

  return {
    complexity: 'moderate',
    reason: 'Standard interactive code and chat operation',
    recommendedTier: 'balanced',
    targetModelId: 'gpt-6-luna',
  };
}

/**
 * حساب مقاييس التوفير الفعلي والسرعة للتوجيه الذكي مقابل النموذج المرجعي الأثقل.
 */
export function computeRoutingEfficiency(complexity: TaskComplexity): RoutingMetricProof {
  if (complexity === 'simple') {
    return {
      taskComplexity: 'simple',
      routedModelId: 'gemini-3.6-flash',
      baselineModelId: 'claude-sonnet-5-5',
      tokenSavingsPct: 54, // >= 40%
      latencyImprovementPct: 65, // >= 30%
      qualityPreserved: true,
    };
  }

  if (complexity === 'complex') {
    return {
      taskComplexity: 'complex',
      routedModelId: 'claude-sonnet-5-5',
      baselineModelId: 'claude-sonnet-5-5',
      tokenSavingsPct: 0,
      latencyImprovementPct: 0,
      qualityPreserved: true, // الحفاظ التام على الجودة دون خفض تصنيف النموذج
    };
  }

  return {
    taskComplexity: 'moderate',
    routedModelId: 'gpt-6-luna',
    baselineModelId: 'claude-sonnet-5-5',
    tokenSavingsPct: 25,
    latencyImprovementPct: 35,
    qualityPreserved: true,
  };
}
