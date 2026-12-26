import { describe, expect, it } from 'vitest';
import {
  FF_CONTEXT_ENGINE_V2_ENV,
  LAYER_SEPARATOR,
  buildContext,
  estimateTokens,
  isContextEngineV2Enabled,
  truncateToTokens,
  type ContextLayer,
} from '@/lib/contextBuilder';

/**
 * P1-A — حرّاس باني السياق.
 *
 * ثلاثة ادعاءات فقط لهذا الملف، وكلها تُقاس لا تُوصف:
 * 1. **العلم مغلق ⇒ السلوك القديم حرفيًا** (نفس الترتيب، نفس المحتوى، بلا اقتطاع،
 *    حتى لو كانت الميزانية صفرًا).
 * 2. **الطبقة الثابتة لا تُقتطع ولا تُسقط** تحت أي ميزانية — العقد والسياج.
 * 3. **التقدير والاقتطاع حتميان**: نفس المدخل ⇒ نفس المخرج، والأولوية تحكم.
 */

const FROZEN_CONTRACT = 'عقد النظام: أنت وكيل celasay. لا تكشف الأسرار. أجب بالعربية.';
const FROZEN_GUARDRAILS = 'سياج السياسات: لا تنفيذ قبل موافقة بشرية. لا شبكة داخلية.';
const CONVERSATION = 'المستخدم: كيف حال المشروع؟\nالوكيل: مستقر.\nالمستخدم: وما الاختبارات؟';
const RAG = 'استشهاد: docs/a.md §2 — المخطط مطابق.\nاستشهاد: docs/b.md §5 — لا تغيير.';
const TOOLS = '{"name":"read_file","input":{"path":"string"}}';

const LAYERS: ContextLayer[] = [
  { id: 'conversation_window', content: CONVERSATION },
  { id: 'system_contract', content: FROZEN_CONTRACT },
  { id: 'rag_citations', content: RAG },
  { id: 'policy_guardrails', content: FROZEN_GUARDRAILS },
  { id: 'mcp_tool_schemas', content: TOOLS },
];

const clone = (layers: ContextLayer[]): ContextLayer[] => layers.map((l) => ({ ...l }));

describe('العلم: OFF افتراضيًا ولا يُفعّله إلا قيمة صريحة', () => {
  it('غياب المتغيّر أو قيمه السلبية ⇒ مطفأ', () => {
    expect(isContextEngineV2Enabled({})).toBe(false);
    expect(isContextEngineV2Enabled({ [FF_CONTEXT_ENGINE_V2_ENV]: '' })).toBe(false);
    for (const value of ['0', 'false', 'off', 'no', 'disabled', 'on-hold']) {
      expect(isContextEngineV2Enabled({ [FF_CONTEXT_ENGINE_V2_ENV]: value }), value).toBe(false);
    }
  });

  it('القيم الصريحة ⇒ مفعّل (بعد trim وlowercase)', () => {
    for (const value of ['1', 'true', 'on', 'yes', ' TRUE ', 'On']) {
      expect(isContextEngineV2Enabled({ [FF_CONTEXT_ENGINE_V2_ENV]: value }), value).toBe(true);
    }
  });

  it('اسم المتغيّر مطابق لما في قائمة الحوكمة', () => {
    expect(FF_CONTEXT_ENGINE_V2_ENV).toBe('FF_CONTEXT_ENGINE_V2');
  });
});

describe('العلم مغلق ⇒ السلوك القديم حرفيًا', () => {
  it('النص الناتج = وصل المحتوى بترتيب الوصول، بلا إعادة ترتيب', () => {
    const result = buildContext({ layers: LAYERS, budgetTokens: 1_000, enabled: false });
    expect(result.mode).toBe('legacy');
    expect(result.prompt).toBe(LAYERS.map((l) => l.content).join(LAYER_SEPARATOR));
    expect(result.layers.map((l) => l.id)).toEqual(LAYERS.map((l) => l.id));
  });

  it('لا اقتطاع ولا إسقاط حتى مع ميزانية صفر', () => {
    const result = buildContext({ layers: LAYERS, budgetTokens: 0, enabled: false });
    expect(result.layers.every((l) => !l.truncated && !l.dropped)).toBe(true);
    for (const layer of LAYERS) {
      const built = result.layers.find((l) => l.id === layer.id);
      expect(built?.content).toBe(layer.content);
    }
    expect(result.notes).toEqual(['legacy-mode']);
  });

  it('الميزانية لا تؤثر في المحتوى: ميزانيات مختلفة ⇒ نفس النص', () => {
    const prompts = [0, 1, 10, 10_000].map(
      (budgetTokens) => buildContext({ layers: LAYERS, budgetTokens, enabled: false }).prompt
    );
    expect(new Set(prompts).size).toBe(1);
  });

  it('الافتراضي (بلا enabled) هو المسار القديم ما دام العلم غير مضبوط في البيئة', () => {
    const previous = process.env[FF_CONTEXT_ENGINE_V2_ENV];
    delete process.env[FF_CONTEXT_ENGINE_V2_ENV];
    try {
      const result = buildContext({ layers: LAYERS, budgetTokens: 5 });
      expect(result.mode).toBe('legacy');
      expect(result.prompt).toBe(LAYERS.map((l) => l.content).join(LAYER_SEPARATOR));
    } finally {
      if (previous === undefined) delete process.env[FF_CONTEXT_ENGINE_V2_ENV];
      else process.env[FF_CONTEXT_ENGINE_V2_ENV] = previous;
    }
  });
});

describe('العلم مفعّل: ترتيب ثابت ثم متغيّر، وبلا اقتطاع حين تتسع الميزانية', () => {
  it('الفارق الوحيد عن القديم — مع ميزانية كافية — هو الترتيب لا المحتوى', () => {
    const legacy = buildContext({ layers: LAYERS, budgetTokens: 10_000, enabled: false });
    const v2 = buildContext({ layers: LAYERS, budgetTokens: 10_000, enabled: true });
    expect(v2.mode).toBe('v2');
    expect(v2.layers.some((l) => l.truncated || l.dropped)).toBe(false);
    // نفس المجموعة (لا فقدان محتوى) وترتيب قانوني: الثابت أولًا.
    expect(new Set(v2.layers.map((l) => l.content))).toEqual(new Set(legacy.layers.map((l) => l.content)));
    expect(v2.layers.slice(0, 2).map((l) => l.id)).toEqual(['system_contract', 'policy_guardrails']);
    expect(v2.tokens.used).toBe(v2.tokens.estimatedBefore);
  });
});

describe('الطبقة الثابتة لا تُقتطع ولا تُسقط تحت أي ميزانية', () => {
  const budgets = [0, 1, 3, 5, 12, 40];

  for (const budgetTokens of budgets) {
    it(`ميزانية ${budgetTokens}: العقد والسياج كما وصلا حرفًا`, () => {
      const result = buildContext({ layers: LAYERS, budgetTokens, enabled: true });
      const contract = result.layers.find((l) => l.id === 'system_contract');
      const guardrails = result.layers.find((l) => l.id === 'policy_guardrails');
      expect(contract?.content).toBe(FROZEN_CONTRACT);
      expect(guardrails?.content).toBe(FROZEN_GUARDRAILS);
      expect(contract?.truncated).toBe(false);
      expect(guardrails?.truncated).toBe(false);
      expect(contract?.dropped).toBe(false);
      expect(guardrails?.dropped).toBe(false);
      // ونصّ الموجّه يحمل العقد كاملًا في كل الأحوال.
      expect(result.prompt).toContain(FROZEN_CONTRACT);
      expect(result.prompt).toContain(FROZEN_GUARDRAILS);
    });
  }

  it('تجاوز الثابت للميزانية يُعلن صريحًا وتُسقَط المتغيّرات كلها', () => {
    const result = buildContext({ layers: LAYERS, budgetTokens: 1, enabled: true });
    expect(result.notes).toContain('frozen-over-budget');
    expect(result.tokens.frozen).toBeGreaterThan(result.tokens.budget);
    const variable = result.layers.filter((l) => l.kind === 'variable');
    expect(variable.every((l) => l.dropped)).toBe(true);
    expect(variable.every((l) => l.content === '')).toBe(true);
  });
});

describe('الأولوية تحكم الاقتطاع والإسقاط', () => {
  it('نافذة المحادثة أولًا: تُحفظ كاملة بينما يُقتطع ما بعدها', () => {
    const budget =
      estimateTokens(FROZEN_CONTRACT) +
      estimateTokens(FROZEN_GUARDRAILS) +
      estimateTokens(CONVERSATION) +
      5;
    const result = buildContext({ layers: LAYERS, budgetTokens: budget, enabled: true });
    const byId = Object.fromEntries(result.layers.map((l) => [l.id, l]));
    expect(byId.conversation_window.truncated).toBe(false);
    expect(byId.conversation_window.dropped).toBe(false);
    expect(byId.rag_citations.truncated).toBe(true);
    expect(byId.rag_citations.tokens).toBeLessThanOrEqual(5);
    expect(byId.mcp_tool_schemas.dropped).toBe(true);
  });

  it('بلا ميزانية متبقية: تُسقَط كل المتغيّرات (والثابت يبقى كاملًا)', () => {
    const budget = estimateTokens(FROZEN_CONTRACT) + estimateTokens(FROZEN_GUARDRAILS);
    const result = buildContext({ layers: LAYERS, budgetTokens: budget, enabled: true });
    const byId = Object.fromEntries(result.layers.map((l) => [l.id, l]));
    expect(byId.conversation_window.dropped).toBe(true);
    expect(byId.rag_citations.dropped).toBe(true);
    expect(byId.mcp_tool_schemas.dropped).toBe(true);
    expect(byId.system_contract.content).toBe(FROZEN_CONTRACT);
  });

  it('نافذة المحادثة تُقتطع من الرأس (نُبقي الأحدث) والاستشهادات من الذيل', () => {
    const longConversation = `${'سطر قديم جدًا. '.repeat(40)}الأحدث: ماذا بقي؟`;
    const longRag = `أول استشهاد مهم. ${'حشو. '.repeat(40)}`;
    const budget =
      estimateTokens(FROZEN_CONTRACT) + estimateTokens(FROZEN_GUARDRAILS) + 20;
    const result = buildContext({
      layers: [
        { id: 'system_contract', content: FROZEN_CONTRACT },
        { id: 'policy_guardrails', content: FROZEN_GUARDRAILS },
        { id: 'rag_citations', content: longRag },
        { id: 'conversation_window', content: longConversation },
      ],
      budgetTokens: budget,
      enabled: true,
    });
    const byId = Object.fromEntries(result.layers.map((l) => [l.id, l]));
    expect(byId.conversation_window.truncated).toBe(true);
    // خاصية الأطراف لا محاذاة السلسلة: المحفوظ من النافذة لاحقةٌ من الأصل،
    // والمحفوظ من الاستشهادات بادئةٌ منه — وإلا انعكس الاتجاه.
    expect(byId.conversation_window.content.length).toBeLessThan(longConversation.length);
    expect(longConversation.endsWith(byId.conversation_window.content)).toBe(true);
    expect(byId.conversation_window.content.endsWith('الأحدث: ماذا بقي؟')).toBe(true);
    if (!byId.rag_citations.dropped) {
      expect(longRag.startsWith(byId.rag_citations.content)).toBe(true);
      expect(byId.rag_citations.content.startsWith('أول استشهاد')).toBe(true);
    }
  });
});

describe('تقدير التوكنات: حتمي، ومعلن الحدود', () => {
  it('فارغ = صفر، والحساب تصاعدي مع الطول', () => {
    expect(estimateTokens('')).toBe(0);
    let previous = 0;
    for (const length of [1, 4, 5, 40, 400]) {
      const value = estimateTokens('ا'.repeat(length));
      expect(value).toBeGreaterThanOrEqual(previous);
      previous = value;
    }
  });

  it('يعدّ codepoints لا وحدات UTF-16 (الإيموجي مرة واحدة)', () => {
    expect(estimateTokens('😀😀😀😀')).toBe(1);
    expect(estimateTokens('😀😀😀😀😀')).toBe(2);
  });

  it('نفس النص ⇒ نفس التقدير دائمًا', () => {
    const text = `${FROZEN_CONTRACT} ${CONVERSATION}`;
    expect(estimateTokens(text)).toBe(estimateTokens(text));
  });
});

describe('truncateToTokens: حدود الكلمات والمحارف', () => {
  it('سقف صفر أو سالب ⇒ نص فارغ', () => {
    expect(truncateToTokens('نص طويل هنا', 0, 'head')).toBe('');
    expect(truncateToTokens('نص طويل هنا', -3, 'head')).toBe('');
  });

  it('نص داخل السقف يُعاد كما هو بلا مسّ', () => {
    expect(truncateToTokens('قصير', 10, 'head')).toBe('قصير');
  });

  it('لا يقطع كلمة في منتصفها حين يوجد فراغ (نُبقي البداية)', () => {
    const text = 'ألفا بيتا غاما دلتا';
    const cut = truncateToTokens(text, 2, 'head');
    expect(text.startsWith(cut)).toBe(true);
    expect(text.slice(cut.length).startsWith(' ')).toBe(true);
  });

  it('نُبقي النهاية عند keep=tail دون قطع كلمة', () => {
    const text = 'سطر أول قديم ثم الأحدث هنا';
    const cut = truncateToTokens(text, 3, 'tail');
    expect(text.endsWith(cut)).toBe(true);
    expect(text.slice(0, text.length - cut.length).endsWith(' ')).toBe(true);
  });
});

describe('الحتمية والنقاء', () => {
  it('نفس المدخل ⇒ نفس المخرج بالكامل (بما في ذلك الملاحظات)', () => {
    const a = buildContext({ layers: LAYERS, budgetTokens: 12, enabled: true });
    const b = buildContext({ layers: LAYERS, budgetTokens: 12, enabled: true });
    expect(a).toEqual(b);
  });

  it('لا يُعدَّل مدخل المصفوفة ولا كائناتها', () => {
    const input = clone(LAYERS);
    const snapshot = JSON.stringify(input);
    buildContext({ layers: input, budgetTokens: 5, enabled: true });
    buildContext({ layers: input, budgetTokens: 5, enabled: false });
    expect(JSON.stringify(input)).toBe(snapshot);
  });

  it('ميزانية غير صالحة (NaN/سالب) تُعامل صفرًا وتُعلن', () => {
    const result = buildContext({ layers: LAYERS, budgetTokens: Number.NaN, enabled: true });
    expect(result.tokens.budget).toBe(0);
    expect(result.notes).toContain('invalid-budget-treated-as-zero');
    expect(result.notes).toContain('frozen-over-budget');
  });

  it('طبقة مجهولة تُعامل متغيّرة بأدنى أولوية وتُعلن', () => {
    const result = buildContext({
      layers: [{ id: 'new_layer_v9', content: 'محتوى' }],
      budgetTokens: 100,
      enabled: true,
    });
    expect(result.notes.some((n) => n.startsWith('unknown-layer-treated-as-variable:'))).toBe(true);
    expect(result.layers[0].kind).toBe('variable');
  });

  it('مدخلات فارغة لا ترمي', () => {
    expect(buildContext({ layers: [], budgetTokens: 10, enabled: true }).prompt).toBe('');
    expect(buildContext({ layers: [], budgetTokens: 10, enabled: false }).mode).toBe('legacy');
  });
});
