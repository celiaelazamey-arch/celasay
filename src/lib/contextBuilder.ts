/**
 * P1-A — باني السياق (Context Builder) خلف علم `FF_CONTEXT_ENGINE_V2`.
 *
 * هذا الملف هو **العنصر الأول** من «ملحق أ» في تقرير الحوكمة
 * (`docs/PR-GOVERNANCE-VERIFICATION-2026-12-26-AR.md`): طبقات سياق مسماة،
 * سقوف توكنات حتمية، واقتطاع حسب الأولوية — بدل السقوف بالحرف المتناثرة في
 * `agentEngine.ts`.
 *
 * ## القاعدة الأولى: العلم مغلق ⇒ السلوك القديم حرفيًا
 * `buildContext` حين يكون العلم `OFF` (وهو الافتراضي) لا يقتطع شيئًا، ولا
 * يعيد ترتيب شيء، ولا يقيس شيئًا مؤثرًا: `prompt` يساوي
 * `layers.map(l => l.content).join('\n\n')` حرفًا بحرف، وكل المحتوى يبقى كما
 * وصل. أي أن تصريف هذا الملف بلا تفعيل لا يغيّر أي مخرج — وهذه ليست نيّة
 * مكتوبة بل مُثبتة في `tests/contextBuilder.test.ts`.
 *
 * ## القاعدة الثانية: الطبقة الثابتة لا تُقتطع مهما ضاقت الميزانية
 * `system_contract` و`policy_guardrails` غير قابلة للاقتطاع ولا للإسقاط تحت
 * أي ميزانية — ولو تجاوزتاها وحدها. عندها يُعاد `frozen-over-budget` صريحًا
 * وتُسقَط الطبقات المتغيّرة كلها بدل أن يُقتطع عقد النظام.
 *
 * ## القاعدة الثالثة: التقدير حتمي ومعلن الحدود
 * `estimateTokens` تقدير **هَشّ ومقصود** (codepoints ÷ 4): لا يستدعي أي
 * مُرمِّز توكنات (لا شبكة، لا نموذج)، ولا يدّعي الدقة. غايته قرارُ اقتطاع
 * ثابت قابل للاختبار، لا فاتورة. من يحتاج دقة المزوّد يقرأ `usage` من الرد.
 *
 * ما لا يفعله هذا الملف (حدود معلنة): لا يستدعي مزوّدًا، لا يقرأ متغيّرات
 * غير علمه، لا يعيد حالة `insufficient_context` (بند أ6 مؤجّل)، ولا يلمس
 * ترتيب رسائل المحادثة داخل الطبقة.
 */

/** اسم متغيّر البيئة كما في القائمة: `ff_context_engine_v2`. */
export const FF_CONTEXT_ENGINE_V2_ENV = 'FF_CONTEXT_ENGINE_V2';

/**
 * تحويل codepoints إلى توكنات: 4 codepoints ≈ توكن واحد.
 * مقصود أن يكون تقديرًا محافظًا لا دقيقًا — انظر «القاعدة الثالثة».
 */
export const CHARS_PER_TOKEN = 4;

export type ContextLayerId =
  | 'system_contract'
  | 'policy_guardrails'
  | 'rag_citations'
  | 'mcp_tool_schemas'
  | 'conversation_window';

/** الطبقات الثابتة: عقد النظام وسياج السياسات — لا اقتطاع ولا إسقاط. */
export const FROZEN_LAYER_IDS: readonly ContextLayerId[] = [
  'system_contract',
  'policy_guardrails',
];

/**
 * ترتيب الأولوية للطبقات المتغيّرة عند ضيق الميزانية: نافذة المحادثة أولًا
 * (السياق الأحدث أنفع للرد)، ثم الاستشهادات، ثم مخططات الأدوات (تُسقَط أولًا
 * لأن النموذج يستطيع طلب الأداة بلا مخطط كامل عند الضرورة).
 */
export const VARIABLE_PRIORITY: readonly ContextLayerId[] = [
  'conversation_window',
  'rag_citations',
  'mcp_tool_schemas',
];

/**
 * أيّ طرف **يُبقى** عند الاقتطاع: نافذة المحادثة تُبقي النهاية (الأحدث)،
 * والبقية تُبقي البداية (التعريف/العنوان). الثابت لا يُقتطع أصلًا، وقيمته هنا
 * للاكتمال فقط.
 */
export const TRUNCATION_KEEP: Readonly<Record<ContextLayerId, 'head' | 'tail'>> = {
  system_contract: 'head',
  policy_guardrails: 'head',
  rag_citations: 'head',
  mcp_tool_schemas: 'head',
  conversation_window: 'tail',
};

/** الحدّ الأدنى المعلن: طبقة واحدة كما تصل إلى الباني. */
export interface ContextLayer {
  id: ContextLayerId | string;
  content: string;
}

export interface ContextBudget {
  /** سقف التوكنات الكلي لهذا الطلب. غير صالح (NaN/سالب) يُعامل صفرًا. */
  budgetTokens: number;
}

export interface BuiltLayer {
  id: string;
  content: string;
  /** توكنات المحتوى بعد القرار. */
  tokens: number;
  /** توكنات المحتوى كما وصل (قبل أي اقتطاع) — للتليمترية والفرق. */
  originalTokens: number;
  truncated: boolean;
  dropped: boolean;
  /** `frozen` لا يُقتطع ولا يُسقط؛ `variable` يخضع للأولوية والميزانية. */
  kind: 'frozen' | 'variable';
}

export interface BuiltContext {
  mode: 'legacy' | 'v2';
  /** النص النهائي: الطبقات المنبعثة بترتيب القرار، مفصولة بسطرين. */
  prompt: string;
  layers: BuiltLayer[];
  tokens: {
    budget: number;
    frozen: number;
    used: number;
    estimatedBefore: number;
    estimatedAfter: number;
  };
  /** أسباب حتمية بالترتيب — لا نصوص حرّة ولا وقت ولا معرّفات. */
  notes: string[];
}

export interface BuildContextInput extends ContextBudget {
  layers: ContextLayer[];
  /** تجاوز العلم صراحةً (للاختبارات والنداء من مسار يحمل قراره). */
  enabled?: boolean;
  /**
   * فاصل الطبقات في الموجّه النهائي. الافتراضي `LAYER_SEPARATOR`.
   * `''` لمن يبني طبقاتٍ تحمل فواصلها بنفسها (مسار `/api/agent`) كي يكون
   * الناتج مطابقًا حرفيًا للقديم عند سعة كافية.
   */
  separator?: string;
  /**
   * `true` ⇒ يُرسَل بالترتيب الذي وصلت به الطبقات، والأولوية تحكم **الاقتطاع
   * وحده**. الافتراضي `false` (يُرسَل بترتيب الأولوية).
   */
  preserveOrder?: boolean;
}

/** فصل الطبقات في الموجّه النهائي — ثابت واحد كي لا يختلف مساران. */
export const LAYER_SEPARATOR = '\n\n';

/**
 * هل العلم مفعّل؟ الافتراضي `OFF`؛ ولا يُفعّله إلا قيمة صريحة.
 * المقبول للتفعيل: `1`, `true`, `on`, `yes` (بعد trim + lowercase).
 */
export function isContextEngineV2Enabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  const value = (env[FF_CONTEXT_ENGINE_V2_ENV] ?? '').trim().toLowerCase();
  return value === '1' || value === 'true' || value === 'on' || value === 'yes';
}

/**
 * تقدير التوكنات الحتمي: عدد codepoints ÷ 4 مقرّبًا لأعلى.
 * codepoints (لا وحدات UTF-16) كي يُحسب الإيموجي/المحارف الرباعية مرة واحدة.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(Array.from(text).length / CHARS_PER_TOKEN);
}

/** codepoints → مصفوفة، كي يكون القصّ على حدود المحارف لا على وحدات UTF-16. */
function toCodepoints(text: string): string[] {
  return Array.from(text);
}

/**
 * قصّ حتمي إلى سقف توكنات، مع احترام حدود الكلمات حين يكون ذلك ممكنًا.
 * `keep = 'head'`: نُبقي البداية. `keep = 'tail'`: نُبقي النهاية.
 * لا يُضاف أي وسم داخل المحتوى: القرار يُبلَّغ بالحقل `truncated` وحده، فلا
 * يُفسد المحتوى المقصوص على حساب تقدير التوكنات.
 */
export function truncateToTokens(
  content: string,
  maxTokens: number,
  keep: 'head' | 'tail'
): string {
  if (maxTokens <= 0) return '';
  const limitChars = maxTokens * CHARS_PER_TOKEN;
  const points = toCodepoints(content);
  if (points.length <= limitChars) return content;

  const sliced = keep === 'tail' ? points.slice(-limitChars) : points.slice(0, limitChars);
  const candidate = sliced.join('');

  // احترام حدّ الكلمة: لا نقطع كلمة في منتصفها إلا إذا لم يوجد فراغ أصلًا.
  if (keep === 'tail') {
    const firstSpace = candidate.search(/\s/);
    return firstSpace > 0 ? candidate.slice(firstSpace + 1) : candidate;
  }
  const lastSpace = candidate.search(/\s\S*$/);
  return lastSpace > 0 ? candidate.slice(0, lastSpace) : candidate;
}

function isFrozen(id: string): boolean {
  return (FROZEN_LAYER_IDS as readonly string[]).includes(id);
}

/** ترتيب متغيّر: الأولوية المعروفة أولًا ثم غير المعروف بترتيب وصوله. */
function variableRank(id: string): number {
  const index = (VARIABLE_PRIORITY as readonly string[]).indexOf(id);
  return index === -1 ? VARIABLE_PRIORITY.length : index;
}

function normalizeBudget(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}

/**
 * المسار القديم: لا اقتطاع، لا إعادة ترتيب، لا أثر للميزانية على المحتوى.
 * `budget` تُنسخ إلى النتيجة للقراءة فقط، و`notes` تُعلن الوضع.
 */
function buildLegacy(
  layers: ContextLayer[],
  budgetTokens: number,
  separator: string
): BuiltContext {
  const built: BuiltLayer[] = layers.map((layer) => {
    const tokens = estimateTokens(layer.content);
    return {
      id: String(layer.id),
      content: layer.content,
      tokens,
      originalTokens: tokens,
      truncated: false,
      dropped: false,
      kind: isFrozen(String(layer.id)) ? 'frozen' : 'variable',
    };
  });
  const used = built.reduce((sum, l) => sum + l.tokens, 0);
  return {
    mode: 'legacy',
    prompt: built.map((l) => l.content).join(separator),
    layers: built,
    tokens: { budget: budgetTokens, frozen: 0, used, estimatedBefore: used, estimatedAfter: used },
    notes: ['legacy-mode'],
  };
}

/**
 * المسار v2: ثابت أولًا بلا اقتطاع، ثم متغيّر بالأولوية حتى نفاد الميزانية.
 * نقي وحتمي: نفس المدخلات ⇒ نفس المخرجات، بلا وقت ولا عشوائية.
 */
function buildV2(
  layers: ContextLayer[],
  rawBudget: number,
  separator: string,
  preserveOrder: boolean
): BuiltContext {
  const notes: string[] = ['v2-mode'];
  if (!Number.isFinite(rawBudget) || rawBudget < 0) notes.push('invalid-budget-treated-as-zero');
  const budget = normalizeBudget(rawBudget);

  const indexed = layers.map((layer, index) => ({ layer, index }));
  const frozenEntries = indexed.filter((entry) => isFrozen(String(entry.layer.id)));
  const variableEntries = indexed
    .filter((entry) => !isFrozen(String(entry.layer.id)))
    .sort((a, b) => {
      const rankDiff =
        variableRank(String(a.layer.id)) - variableRank(String(b.layer.id));
      return rankDiff !== 0 ? rankDiff : a.index - b.index;
    });

  for (const { layer } of variableEntries) {
    if (variableRank(String(layer.id)) === VARIABLE_PRIORITY.length) {
      notes.push(`unknown-layer-treated-as-variable:${String(layer.id).slice(0, 40)}`);
    }
  }

  const decided: { index: number; layer: BuiltLayer }[] = [];
  let frozenUsed = 0;
  for (const { layer, index } of frozenEntries) {
    const tokens = estimateTokens(layer.content);
    frozenUsed += tokens;
    decided.push({
      index,
      layer: {
        id: String(layer.id),
        content: layer.content,
        tokens,
        originalTokens: tokens,
        truncated: false,
        dropped: false,
        kind: 'frozen',
      },
    });
  }
  if (frozenUsed > budget) notes.push('frozen-over-budget');

  let remaining = budget - frozenUsed;
  for (const { layer, index } of variableEntries) {
    const id = String(layer.id);
    const originalTokens = estimateTokens(layer.content);
    const keep = TRUNCATION_KEEP[id as ContextLayerId] ?? 'head';
    if (remaining <= 0) {
      notes.push(`dropped-no-budget:${id.slice(0, 40)}`);
      decided.push({
        index,
        layer: {
          id,
          content: '',
          tokens: 0,
          originalTokens,
          truncated: false,
          dropped: true,
          kind: 'variable',
        },
      });
      continue;
    }
    if (originalTokens <= remaining) {
      remaining -= originalTokens;
      decided.push({
        index,
        layer: {
          id,
          content: layer.content,
          tokens: originalTokens,
          originalTokens,
          truncated: false,
          dropped: false,
          kind: 'variable',
        },
      });
      continue;
    }
    const content = truncateToTokens(layer.content, remaining, keep);
    const tokens = estimateTokens(content);
    remaining -= tokens;
    notes.push(`truncated-to-budget:${id.slice(0, 40)}`);
    decided.push({
      index,
      layer: {
        id,
        content,
        tokens,
        originalTokens,
        truncated: true,
        dropped: content.length === 0,
        kind: 'variable',
      },
    });
  }

  // الترتيب: افتراضيًا قرار الباني (الثابت ثم المتغيّر بالأولوية)؛
  // و`preserveOrder` يُبقي ترتيب الوصول كي يظل الموجّه مطابقًا للقديم.
  const ordered = preserveOrder
    ? [...decided].sort((a, b) => a.index - b.index)
    : decided;
  const built: BuiltLayer[] = ordered.map((entry) => entry.layer);

  const emitted = built.filter((l) => !l.dropped);
  const before = built.reduce((sum, l) => sum + l.originalTokens, 0);
  const used = emitted.reduce((sum, l) => sum + l.tokens, 0);
  return {
    mode: 'v2',
    prompt: emitted.map((l) => l.content).join(separator),
    layers: built,
    tokens: { budget, frozen: frozenUsed, used, estimatedBefore: before, estimatedAfter: used },
    notes,
  };
}

/**
 * نقطة الدخول الوحيدة. العلم مغلق ⇒ `buildLegacy` بلا أي أثر آخر.
 * لا يُعدَّل `input.layers` ولا أي كائن يصل من الخارج.
 */
export function buildContext(input: BuildContextInput): BuiltContext {
  const layers = Array.isArray(input?.layers) ? input.layers : [];
  const budget = Number(input?.budgetTokens);
  const enabled = input?.enabled ?? isContextEngineV2Enabled();
  const separator = typeof input?.separator === 'string' ? input.separator : LAYER_SEPARATOR;
  const preserveOrder = input?.preserveOrder === true;
  return enabled
    ? buildV2(layers, budget, separator, preserveOrder)
    : buildLegacy(layers, Number.isFinite(budget) ? budget : 0, separator);
}
