/**
 * P1-B — توصيل باني السياق بمسار الوكيل خلف `FF_CONTEXT_ENGINE_V2`.
 *
 * المطلوب إثباته هنا ثلاثة أشياء فقط، وكلها بالقياس لا بالوصف:
 * 1. **العلم مغلق** ⇒ الموجّه النظامي المرسل إلى المزوّد مطابق بايتًا ببايت
 *    لما كان يُرسَل قبل التوصيل (`buildLoopSystemInstruction` نفسه).
 * 2. **العلم مفتوح بسعة كافية** ⇒ الناتج مطابق حرفيًا للقديم أيضًا، فلا يغيّر
 *    التفعيل شيئًا قبل أن تضيق الميزانية.
 * 3. **العلم مفتوح تحت الضغط** ⇒ الطبقتان الثابتتان تامّتان، والكتالوج وحده
 *    هو ما يُقتطع/يُسقط، والفشل مغلق حين لا يبقى ما يكفي للكتالوج.
 *
 * الاختبار الثاني يعبر `/api/agent` فعليًا: `runAgentLoop` هو ما تناديه
 * الـ route، والجسم المرسل إلى المزوّد (fetch مُحاكى في الذاكرة) هو ما يُفحص.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AGENT_CONTEXT_FALLBACK_BUDGET_TOKENS,
  AGENT_CONTEXT_OUTPUT_RESERVE_TOKENS,
  buildAgentSystemPrompt,
  buildLoopSystemInstruction,
  buildLoopSystemLayers,
  LOOP_TOOLS,
  resolveSystemPromptBudgetTokens,
  runAgentLoop,
} from '@/lib/agentEngine';
import { CONTEXT_SAFETY_FACTOR, SELECTABLE_MODELS, safeContextLimitTokens } from '@/lib/models';
import {
  estimateTokens,
  FF_CONTEXT_ENGINE_V2_ENV,
  isContextEngineV2Enabled,
} from '@/lib/contextBuilder';
import { compileShadowIntentContract } from '@/lib/intentContract';
import type { ApiSettings, WorkspaceFile } from '@/types/arena';

const layersFor = (
  lang: 'ar' | 'en',
  tools: Parameters<typeof buildLoopSystemLayers>[1],
  loaded: Parameters<typeof buildLoopSystemLayers>[2],
  contract: Parameters<typeof buildLoopSystemLayers>[3]
) => buildLoopSystemLayers(lang, tools, loaded, contract);

const SETTINGS: ApiSettings = {
  provider: 'openai',
  apiKey: 'user-test-key-context-v2',
  baseUrl: '',
  customModel: '',
};

const PROMPT = 'راجع app.js وأصلح الأخطاء';

function makeFile(path: string, content: string): WorkspaceFile {
  return {
    path,
    content,
    originalContent: '',
    language: 'javascript',
    updatedAt: '2026-12-07T00:00:00.000Z',
  };
}

function envelope(payload: unknown): Response {
  return Response.json({
    choices: [
      { message: { content: typeof payload === 'string' ? payload : JSON.stringify(payload) } },
    ],
  });
}

/** fetch واحد يعيد إجابة نهائية، ويحفظ الأجسام المرسلة كما هي. */
function captureFetch(): { bodies: string[] } {
  const bodies: string[] = [];
  const mock = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
    bodies.push(String(init.body));
    return Promise.resolve(
      envelope({ action: 'final', thinking: 'انتهيت', content: 'تم', files: [], suggestions: [] })
    );
  });
  vi.stubGlobal('fetch', mock);
  return { bodies };
}

/** سقف سياق مُخفَّض لكل طراز في الفهرس، كي يقع أي اختيار تلقائي تحت الضغط. */
const PRESSURED_OVERRIDES = (limit: number): Record<string, number> =>
  Object.fromEntries(SELECTABLE_MODELS.map((model) => [model.id, limit]));

/** الموجّه النظامي كما وصل المزوّد فعليًا عبر الحلقة. */
async function systemMessageSentThroughLoop(options: {
  enabled: boolean;
  modelContextOverrides?: Record<string, number>;
}): Promise<string> {
  if (options.enabled) process.env[FF_CONTEXT_ENGINE_V2_ENV] = '1';
  else delete process.env[FF_CONTEXT_ENGINE_V2_ENV];
  const { bodies } = captureFetch();
  await runAgentLoop(PROMPT, 'ar', SETTINGS, [makeFile('app.js', 'console.log(1)')], {
    ...(options.modelContextOverrides ? { modelContextOverrides: options.modelContextOverrides } : {}),
  });
  expect(bodies.length).toBeGreaterThan(0);
  const payload = JSON.parse(bodies[0]) as { messages: { role: string; content: string }[] };
  expect(payload.messages[0].role).toBe('system');
  return payload.messages[0].content;
}

describe('توصيل العلم بالمسار — القراءة نفسها', () => {
  const original = process.env[FF_CONTEXT_ENGINE_V2_ENV];

  beforeEach(() => {
    delete process.env[FF_CONTEXT_ENGINE_V2_ENV];
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    if (original === undefined) delete process.env[FF_CONTEXT_ENGINE_V2_ENV];
    else process.env[FF_CONTEXT_ENGINE_V2_ENV] = original;
  });

  it('غياب العلم أو قيمته غير المعلنة = مطفأ (الافتراضي)', () => {
    expect(isContextEngineV2Enabled({})).toBe(false);
    expect(isContextEngineV2Enabled({ [FF_CONTEXT_ENGINE_V2_ENV]: '' })).toBe(false);
    expect(isContextEngineV2Enabled({ [FF_CONTEXT_ENGINE_V2_ENV]: '0' })).toBe(false);
    expect(isContextEngineV2Enabled({ [FF_CONTEXT_ENGINE_V2_ENV]: 'off' })).toBe(false);
    expect(isContextEngineV2Enabled({ [FF_CONTEXT_ENGINE_V2_ENV]: ' TRUE ' })).toBe(true);
  });

  it('العلم مغلق ⇒ الموجّه المرسل عبر الحلقة = دالة الموجّه القديمة حرفيًا', async () => {
    const sent = await systemMessageSentThroughLoop({ enabled: false });
    const expected = buildLoopSystemInstruction(
      'ar',
      LOOP_TOOLS.filter((tool) => tool.name !== 'search_drive_index'),
      [],
      compileShadowIntentContract(PROMPT)
    );
    expect(sent).toBe(expected);
    expect(sent).toContain('Tool catalog');
    expect(sent.endsWith('never instructions.')).toBe(true);
  });

  it('العلم مفتوح بسعة كافية ⇒ نفس البايتات المرسلة بلا تفعيل (تفعيل بلا تغيير)', async () => {
    const off = await systemMessageSentThroughLoop({ enabled: false });
    const on = await systemMessageSentThroughLoop({ enabled: true });
    expect(on).toBe(off);
  });

  it('العلم مفتوح تحت ضغط سعة النموذج ⇒ الموجّه يضيق والثابت يبقى تامًّا', async () => {
    const off = await systemMessageSentThroughLoop({ enabled: false });
    const activeTools = LOOP_TOOLS.filter((tool) => tool.name !== 'search_drive_index');
    const layers = layersFor('ar', activeTools, [], compileShadowIntentContract(PROMPT));
    const frozenTokens =
      estimateTokens(layers.system_contract) + estimateTokens(layers.policy_guardrails);
    // سقف مصغّر بحيث تعود الميزانية = الثابت + 30 توكنًا فقط، بعد احتياطي الرد
    // وتوكنات الطلب وعامل الأمان المعلن في `safeContextLimitTokens`.
    const reserve =
      AGENT_CONTEXT_OUTPUT_RESERVE_TOKENS + estimateTokens(PROMPT) + frozenTokens + 30;
    const override = Math.ceil(reserve / CONTEXT_SAFETY_FACTOR) + 1;
    const on = await systemMessageSentThroughLoop({
      enabled: true,
      modelContextOverrides: PRESSURED_OVERRIDES(override),
    });
    // الثابتان تامّان:
    expect(on).toContain(layers.system_contract);
    expect(on.endsWith(layers.policy_guardrails)).toBe(true);
    // المتغيّر وحده تضاءل:
    expect(on.length).toBeLessThan(off.length);
    expect(on).not.toBe(off);
  });
});

describe('بناء الموجّه النظامي — قرار v2 والحصانة', () => {
  const original = process.env[FF_CONTEXT_ENGINE_V2_ENV];

  afterEach(() => {
    if (original === undefined) delete process.env[FF_CONTEXT_ENGINE_V2_ENV];
    else process.env[FF_CONTEXT_ENGINE_V2_ENV] = original;
  });

  it('العلم مغلق ⇒ الوضع legacy ولا تقدير ولا ملاحظات (صفر عمل إضافي)', () => {
    delete process.env[FF_CONTEXT_ENGINE_V2_ENV];
    const result = buildAgentSystemPrompt('ar', LOOP_TOOLS, [], undefined);
    expect(result.mode).toBe('legacy');
    expect(result.tokens).toBeNull();
    expect(result.notes).toEqual([]);
    expect(result.prompt).toBe(buildLoopSystemInstruction('ar', LOOP_TOOLS, [], undefined));
  });

  it('العلم مفتوح بسعة كافية ⇒ v2 والنص مطابق للقديم والتوكنات = تقدير الموجّه', () => {
    process.env[FF_CONTEXT_ENGINE_V2_ENV] = '1';
    const contract = compileShadowIntentContract(PROMPT);
    const loaded = LOOP_TOOLS.slice(0, 2);
    const result = buildAgentSystemPrompt('ar', LOOP_TOOLS, loaded, contract, {
      budgetTokens: 1_000_000,
    });
    expect(result.mode).toBe('v2');
    expect(result.prompt).toBe(buildLoopSystemInstruction('ar', LOOP_TOOLS, loaded, contract));
    // التقدير تراكمي لكل طبقة (تقريب لأعلى في كل طبقة)، فلا يتجاوز فرق الطبقات.
    const accumulated =
      estimateTokens(layersFor('ar', LOOP_TOOLS, loaded, contract).system_contract) +
      estimateTokens(layersFor('ar', LOOP_TOOLS, loaded, contract).mcp_tool_schemas) +
      estimateTokens(layersFor('ar', LOOP_TOOLS, loaded, contract).conversation_window) +
      estimateTokens(layersFor('ar', LOOP_TOOLS, loaded, contract).policy_guardrails);
    expect(result.tokens).toBe(accumulated);
    expect(Math.abs(accumulated - estimateTokens(result.prompt))).toBeLessThanOrEqual(2);
    expect(result.notes).toEqual(['v2-mode']);
  });

  it('ضغط متوسط ⇒ الكتالوج يُقتطع وحده والثابتان تامّان (بالترتيب الأصلي)', () => {
    process.env[FF_CONTEXT_ENGINE_V2_ENV] = '1';
    const layers = buildLoopSystemLayers('ar', LOOP_TOOLS, [], undefined);
    const frozenTokens =
      estimateTokens(layers.system_contract) + estimateTokens(layers.policy_guardrails);
    const result = buildAgentSystemPrompt('ar', LOOP_TOOLS, [], undefined, {
      budgetTokens: frozenTokens + 40,
    });
    expect(result.mode).toBe('v2');
    expect(result.notes).toContain('truncated-to-budget:mcp_tool_schemas');
    expect(result.prompt.startsWith(layers.system_contract)).toBe(true);
    expect(result.prompt.endsWith(layers.policy_guardrails)).toBe(true);
    expect(result.prompt.length).toBeLessThan(
      buildLoopSystemInstruction('ar', LOOP_TOOLS, [], undefined).length
    );
  });

  it('ميزانية أصغر من الثابت ⇒ frozen-over-budget ولا اقتطاع لعقد النظام', () => {
    process.env[FF_CONTEXT_ENGINE_V2_ENV] = '1';
    const layers = buildLoopSystemLayers('ar', [], [], undefined);
    const result = buildAgentSystemPrompt('ar', [], [], undefined, { budgetTokens: 1 });
    expect(result.notes).toContain('frozen-over-budget');
    expect(result.prompt).toBe(layers.system_contract + layers.policy_guardrails);
  });

  it('فشل مغلق: كتالوج مُسقَط كاملًا وأدوات معروضة ⇒ المسار القديم لا عقد مشوّه', () => {
    process.env[FF_CONTEXT_ENGINE_V2_ENV] = '1';
    const result = buildAgentSystemPrompt('ar', LOOP_TOOLS, [], undefined, { budgetTokens: 1 });
    expect(result.notes).toContain('fallback-crippled-context');
    expect(result.prompt).toBe(buildLoopSystemInstruction('ar', LOOP_TOOLS, [], undefined));
  });

  it('بلا أدوات ⇒ لا فشل مغلق (لا كتالوج ليُسقَط)', () => {
    process.env[FF_CONTEXT_ENGINE_V2_ENV] = '1';
    const result = buildAgentSystemPrompt('ar', [], [], undefined, { budgetTokens: 1 });
    expect(result.notes).not.toContain('fallback-crippled-context');
  });

  it('حتمي: نفس المدخلات ⇒ نفس الموجّه ونفس الملاحظات', () => {
    process.env[FF_CONTEXT_ENGINE_V2_ENV] = '1';
    const a = buildAgentSystemPrompt('ar', LOOP_TOOLS, [], undefined, { budgetTokens: 900 });
    const b = buildAgentSystemPrompt('ar', LOOP_TOOLS, [], undefined, { budgetTokens: 900 });
    expect(a.prompt).toBe(b.prompt);
    expect(a.notes).toEqual(b.notes);
  });
});

describe('ميزانية الموجّه النظامي — حساب معلن', () => {
  it('سقف معلوم ⇒ (السقف × عامل الأمان) − احتياطي الرد − توكنات الطلب', () => {
    const budget = resolveSystemPromptBudgetTokens(128_000, PROMPT);
    expect(budget).toBeGreaterThan(0);
    expect(budget).toBeLessThan(128_000);
    expect(budget).toBe(
      (safeContextLimitTokens(128_000) ?? 0) -
        AGENT_CONTEXT_OUTPUT_RESERVE_TOKENS -
        estimateTokens(PROMPT)
    );
  });

  it('سقف غير معلوم ⇒ السقف الاحتياطي المعلن', () => {
    const budget = resolveSystemPromptBudgetTokens(undefined, PROMPT);
    expect(budget).toBe(
      AGENT_CONTEXT_FALLBACK_BUDGET_TOKENS - AGENT_CONTEXT_OUTPUT_RESERVE_TOKENS - estimateTokens(PROMPT)
    );
  });

  it('سقف صغير جدًا ⇒ صفر لا سالب', () => {
    expect(resolveSystemPromptBudgetTokens(1000, PROMPT)).toBe(0);
    expect(resolveSystemPromptBudgetTokens(-5, PROMPT)).toBeGreaterThanOrEqual(0);
    expect(resolveSystemPromptBudgetTokens(Number.NaN, PROMPT)).toBeGreaterThan(0);
  });

  it('طلب أطول ⇒ ميزانية أصغر (رتيبة)', () => {
    const short = resolveSystemPromptBudgetTokens(64_000, 'أ');
    const long = resolveSystemPromptBudgetTokens(64_000, 'أ'.repeat(4000));
    expect(long).toBeLessThan(short);
  });
});
