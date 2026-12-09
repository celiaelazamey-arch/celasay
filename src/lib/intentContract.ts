/**
 * Intent Contract — العقد التنفيذي الصريح الذي يُشتَق منه أي عمل في CeliA.
 * (الميزة 13 «Intent Compiler» من الصف الثاني في تدقيق 2027 — طبقة خاملة صرفة.)
 *
 * المشكلة التي يسدّها: «طوّر تطبيقي» طلب محمَّل بنيّة ويحتاج إلى شروط قبول
 * قبل بدء التنفيذ. التنفيذ المباشر على طلب غامض يستهلك حصة ووقتًا ثم يُنتج
 * نتيجةً لا يعرف أحد هل تنجح. هذا الملف لا يفهم العربية ولا يستنتج المعنى —
 * تلك مهمة نموذج لغوي في مسار التنفيذ — بل يضع **العقد** الذي يجب أن ينتجه
 * أي مترجم نيات قبل أن تُكتب أول سطر، ويتحقق منه حتميًا وبشكل قابل للاختبار.
 *
 * ما يفعله:
 * 1. `IntentContract`: الطلب المُترجم — هدف + شروط قبول (statement + verify)
 *    + قيود + ممنوعات.
 * 2. `validateIntentContract`: يرفض (لا ينقّي): الهدف القصير، شروط القبول
 *    الفارغة أو بلا إشارة تحقق، معرفات مكررة، ممنوعات/قيود ليست نصوصًا.
 * 3. `summarizeIntentReadiness`: يمنح حكمًا «جاهز/يحتاج إيضاح» — يستخدمه
 *    المترجم لاحقًا قبل أي تنفيذ، لا بدلًا منه.
 *
 * الحدود: لا ينفّذ شيئًا، لا شبكة، لا نموذج، لا تخزين. الطبقة خاملة: لا يستدعيها
 * أي مسار HTTP ولا واجهة — تُستدعى من مترجم النيات المستقبلي خلف قرار مالك صريح.
 * الحدّ المكتوب: صحة العقد **تركيبي** — لا يُثبت أن النص العربي يعني ما يجب أن
 * يعنيه؛ فقد يمر عقد صحيح الشكل سليم المعنى الضمني خاطئًا — هذا يظل مسؤولية
 * البشر والمراجعة، ويُسجَّل في `requiresHumanGate` في زملاء هذه الطبقة.
 */

export const GOAL_MIN_CHARS = 8;
export const CRITERION_MIN_CHARS = 8;
export const VERIFY_MIN_CHARS = 4;
export const MAX_ITEMS = 50;

// نصوص التفكير الداخلي المطوّل — لا تُخزَّن كعقد، تمامًا كما في learningCore.
const CHAIN_MARKERS = [
  'chain of thought',
  'let me think step by step',
  'التفكير خطوة خطوة',
  'بادِر بالتفكير المطوّل',
];

export const SECRET_PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{20,}\b/,
  /\bsb_secret_[A-Za-z0-9_-]{10,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/, // JWT-ish
  /\b(password|passwd|secret|token)\s*[:=]\s*\S{6,}/i,
];

export interface AcceptanceCriterion {
  /** معرف قصير ثابت (criterion-1…). */
  id: string;
  /** ما يجب أن يكون صحيحًا عند انتهاء المهمة. */
  statement: string;
  /** كيف يُتحقق منه — أمر/اختبار/إشارة قياس. */
  verify: string;
}

export interface IntentContract {
  goal: string;
  acceptanceCriteria: AcceptanceCriterion[];
  constraints: string[];
  /** ممنوع صراحةً (مثال: «لا تحذف ملفات»). */
  forbidden: string[];
  /** من أنشأ العقد (مترجم نيات/مالك) — للتدقيق، لا للمصادقة. */
  createdBy: string;
}

export interface IntentValidation {
  ok: boolean;
  issues: string[];
  normalized?: IntentContract;
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function hasSecret(text: string): boolean {
  return SECRET_PATTERNS.some((re) => re.test(text));
}

function hasChainMarker(text: string): boolean {
  const lowered = text.toLowerCase();
  return CHAIN_MARKERS.some((marker) => lowered.includes(marker));
}

function cleanStringArray(value: unknown): string[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (const item of value) {
    const text = cleanText(item);
    if (!text) return null;
    out.push(text);
  }
  return out;
}

/** يرفض — لا ينقّي — أي عقد يحتوي أسرارًا أو مؤشرات تفكير مطوّل. */
function scanStrings(normalized: IntentContract): string[] {
  const issues: string[] = [];
  const scan = (text: string, where: string) => {
    if (hasSecret(text)) issues.push(`${where}-contains-secret`);
    if (hasChainMarker(text)) issues.push(`${where}-contains-chain-of-thought`);
  };
  scan(normalized.goal, 'goal');
  normalized.acceptanceCriteria.forEach((criterion, index) => {
    scan(criterion.statement, `criterion-${index + 1}-statement`);
    scan(criterion.verify, `criterion-${index + 1}-verify`);
  });
  normalized.constraints.forEach((item, index) => scan(item, `constraint-${index + 1}`));
  normalized.forbidden.forEach((item, index) => scan(item, `forbidden-${index + 1}`));
  return issues;
}

export function validateIntentContract(input: unknown): IntentValidation {
  const issues: string[] = [];
  if (typeof input !== 'object' || input === null) {
    return { ok: false, issues: ['intent-not-an-object'] };
  }
  const source = input as Partial<IntentContract>;

  const goal = cleanText(source.goal);
  if (goal.length < GOAL_MIN_CHARS) issues.push('goal-too-short');

  const rawCriteria = source.acceptanceCriteria;
  const acceptanceCriteria: AcceptanceCriterion[] = [];
  if (!Array.isArray(rawCriteria) || rawCriteria.length === 0) {
    issues.push('acceptance-criteria-required');
  } else if (rawCriteria.length > MAX_ITEMS) {
    issues.push('acceptance-criteria-too-many');
  } else {
    const seenIds = new Set<string>();
    rawCriteria.forEach((criterion, index) => {
      const id = cleanText((criterion as AcceptanceCriterion)?.id) || `criterion-${index + 1}`;
      const statement = cleanText((criterion as AcceptanceCriterion)?.statement);
      const verify = cleanText((criterion as AcceptanceCriterion)?.verify);
      if (seenIds.has(id)) issues.push(`criterion-${index + 1}-duplicate-id`);
      seenIds.add(id);
      if (statement.length < CRITERION_MIN_CHARS) issues.push(`criterion-${index + 1}-statement-too-short`);
      if (verify.length < VERIFY_MIN_CHARS) issues.push(`criterion-${index + 1}-verify-too-short`);
      acceptanceCriteria.push({ id, statement, verify });
    });
  }

  const constraints = cleanStringArray(source.constraints);
  if (constraints === null) issues.push('constraints-malformed');

  const forbidden = cleanStringArray(source.forbidden);
  if (forbidden === null) issues.push('forbidden-malformed');

  const createdBy = cleanText(source.createdBy) || 'intent-compiler';

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  const normalized: IntentContract = {
    goal,
    acceptanceCriteria,
    constraints: constraints ?? [],
    forbidden: forbidden ?? [],
    createdBy,
  };

  issues.push(...scanStrings(normalized));
  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, issues: [], normalized };
}

// ---------------------------------------------------------------------------
// جاهزية التنفيذ
// ---------------------------------------------------------------------------

export type IntentReadiness = 'ready' | 'needs-clarification';

export interface IntentReadinessReport {
  readiness: IntentReadiness;
  /** المسائل التي تمنع البدء — تُعاد كما هي لتُعرض على المالك/المترجم. */
  blocking: string[];
}

/**
 * حكم الجاهزية قبل أي تنفيذ: لا يبدأ «التنفيذ المنضبط» على طلب بلا شروط قبول.
 * لا يُجبر المالك على شيء — يقرر `needs-clarification` أن الطلب ناقص العقد،
 * والمسار الذي يستهلكه (لاحقًا) هو الذي يقرر هل يُرفض أم يُكمل مع تحذير.
 */
export function summarizeIntentReadiness(input: unknown): IntentReadinessReport {
  const validation = validateIntentContract(input);
  if (validation.ok) {
    return { readiness: 'ready', blocking: [] };
  }
  return { readiness: 'needs-clarification', blocking: validation.issues };
}
