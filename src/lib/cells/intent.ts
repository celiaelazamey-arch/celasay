import { normalizeArabic } from "./arabicNormalizer";
import { DEFAULT_PACKS, type Intent, type IntentLexicon, type ScoredIntent } from "./lexicon";
export type { Intent };

/**
 * ترتيب الأولوية — قاعدتان مختلفتان، لا قائمة واحدة.
 *
 * 1) **أفعال الطلب الصريحة** (request verbs) تُفحص أولاً: `اشرح` · `لخص` ·
 *    `راجع` · `فهمني` · `وضح` · `اختصر` · `ترجم`. سبب وجودها في المقدمة أن
 *    الاسم قد يوجد داخل الطلب بلا أن يكون هو الطلب: «اشرح **المشكلة** دي» اسم
 *    فيه `مشكله` (كلمة fix) لكن الفعل `اشرح` هو الطلب. كان الترتيب القديم
 *    يقرأ الاسم أولاً فيرد `fix` بثقة — أخطر من `unknown`.
 *
 * 2) ثم الترتيب التاريخي لبقية النيات، كما هو دون تغيير.
 *
 * ما لا يدخل هذه القائمة عمداً: `كيف` و`ازاي` و`ليه` — أدوات استفهام لا أفعال
 * طلب. إدخالها كان سيحوّل «ازاي اعمل زرار» إلى explain على حساب الظن، بينما
 * «اعمل» فعل طلب صريح. الفرق بين «اشرح» و«كيف» هو الفرق بين طلب مسمّى
 * وأداة استفهام عامة.
 */
const VERB_FIRST: ScoredIntent[] = ["translate", "summarize", "review", "explain"];

/**
 * أفعال الطلب فقط، بلا أدوات الاستفهام.
 * `explain` في حزم المشروع تحتوي `كيف`/`ازاي`/`ليه`/`لماذا` — وهي أدوات لا
 * أفعال. هنا نستبعدها من مسار «الفعل أولاً» فقط، وتبقى عاملة في المسار
 * التاريخي كما كانت، فلا يتغيّر سلوكها في أي حالة أخرى.
 */
const REQUEST_VERBS: ReadonlySet<string> = new Set(
  [
    "اشرح", "شرح", "وضح", "فهمني", "فسر",
    "لخص", "تلخيص", "ملخص", "اختصر",
    "راجع", "مراجعه", "افحص", "فحص", "تحقق",
    "ترجم", "ترجمه",
    "explain", "summarize", "review", "translate",
  ].map((w) => normalizeArabic(w).toLowerCase())
);

/**
 * حارس النفي — يقيس **موضع النفي مقابل موضع الكلمة**، لا وجود النفي في النص.
 *
 * النفي في العربية المصرية يحيط بالفعل: «مش عايز اعمل»، «مش محتاج ابني»،
 * «متـنشرش». فإذا تقدّم النفي الكلمة المطابقة (بأقل من 4 كلمات) أو كان
 * النفي متّصلاً بها (`متنشرش`)، فالمطابقة ليست طلباً.
 *
 * أما «مش عارف ليه بيقفل» فالنفي يسبق `عارف` (وصف)، بينما الطلب في `ليه`
 * بعده — فلا يُوقف. وكذلك «مش فاهم الجزء ده»: المطلوب شرحه، لا إلغاء السؤال.
 */
const NEGATORS = ["مش", "ما", "لا", "مت", "غير", "بلا", "not", "dont", "don't", "never", "no"];

/**
 * إغلاق في الماضي: الكلمة مذكورة كخبر عن حدث انتهى، لا كطلب.
 * «الخطأ اتحل خلاص» — `خطا` موجودة لكنها ليست طلب إصلاح.
 */
const CLOSURE = ["اتحل", "انحل", "خلص", "تم", "اتعمل", "اتصلح", "بقى شغال", "شغال بعد"];

/** كلمات حشو لا تفصل النفي عن محموله: «الملف ده مش بيتحمل». */
const FILLERS = ["ده", "دي", "دا", "بس", "كمان", "كده", "اصلا", "خالص"];

const WINDOW = 3;

/**
 * نفي الرغبة/الحاجة: «مش عايز» · «مش محتاج» · «ما اقدرش».
 * هذه تُلغي الفعل الذي **يليها** لأنها تنفي الفعل نفسه («مش عايز اعمل»).
 * أما «مش عارف» و«مش فاهم» فلا تُلغي سؤالاً يليها — «مش عارف ليه بيقفل»
 * طلب شرح لا نفي طلب.
 */
const NEGATED_DESIRE = ["عايز", "عاوز", "محتاج", "محتاجه", "قادر", "طايق", "عندي وقت"];

const N = (s: string) => normalizeArabic(s).toLowerCase();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const rx = (k: string) => new RegExp(`(^|\\s)(و|ف)?(ال)?${esc(N(k))}(\\s|$)`);

const words = (n: string) => n.split(" ").filter(Boolean);

/**
 * موضع الكلمة داخل النص المطبَّع، مع احتساب البادئات التي تسمح بها `rx`
 * (`و`/`ف` ثم `ال`). البحث بـ`indexOf` وحده كان يفشل على «الخطأ» لأن الكلمة
 * نفسها بلا «ال» — وهي علّة أطفأت حارس الإغلاق بصمت.
 */
function positionOf(n: string, keyword: string): number {
  const k = N(keyword);
  return words(n).findIndex((w) => {
    let s = w;
    if (s.startsWith("و") || s.startsWith("ف")) s = s.slice(1);
    if (s.startsWith("ال")) s = s.slice(2);
    return s === k;
  });
}

/**
 * هل المطابقة عند `at` ملغاة؟ يُرجع السبب أو null.
 * المنطق موضعي بحت: لا يكفي وجود نفي في النص، بل موضعه من الكلمة.
 */
function voidedBy(n: string, keyword: string, at: number): "negation" | "closure" | null {
  const w = words(n);
  const k = N(keyword);

  // 1) نفي متّصل: «متنشرش» تحمل انشر بداخلها و`مت` في مقدمتها و`ش` في نهايتها.
  const wordAt = w[at] ?? "";
  if (/^مت/.test(wordAt) && /ش$/.test(wordAt)) return "negation";

  // 2) نفي ملاصق للكلمة: «مش ابني» / «ما انشر».
  const prev = at > 0 ? w[at - 1] : "";
  if (prev && NEGATORS.includes(prev)) return "negation";

  // 2ب) النفي يلتصق بأقرب محمول بعده، لا بأي كلمة في النافذة.
  //     «الملف ده مش بيتحمل» → بين `مش` و`بيتحمل` كلمة حشو واحدة ⇒ نفي.
  //     «مش عارف ليه بيقفل» → بين `مش` و`ليه` فعل `عارف` ⇒ النفي يخصّه،
  //     والطلب في `ليه` قائم. هذا بالضبط الأثر الجانبي المرفوض على صيغ «ازاي/ليه».
  for (let j = Math.max(0, at - WINDOW); j < at; j++) {
    if (!NEGATORS.includes(w[j])) continue;
    const between = w.slice(j + 1, at);
    if (between.every((word) => FILLERS.includes(word))) return "negation";
  }

  // 3) نفي الرغبة/الحاجة: «مش عايز اعمل». الشرط نفيٌ **يسبق** كلمة الرغبة
  // نفسها، لا مجرد وجودها في النافذة — وإلا صار «عايز ابني صفحة» نفياً،
  // وهو انحدار حقيقي كشفته الحالات الذهبية عند أول تطبيق.
  const window = w.slice(Math.max(0, at - WINDOW), at);
  for (let i = 0; i < window.length; i++) {
    if (NEGATED_DESIRE.includes(window[i]) && i > 0 && NEGATORS.includes(window[i - 1])) {
      return "negation";
    }
  }

  // 4) إغلاق في الماضي: «الخطأ اتحل خلاص» — خبر عن حدث انتهى لا طلب.
  const nearby = w.slice(Math.max(0, at - WINDOW), Math.min(w.length, at + WINDOW + 1)).join(" ");
  if (CLOSURE.some((c) => nearby.includes(N(c))) && !REQUEST_VERBS.has(k)) return "closure";

  return null;
}

export interface IntentResult {
  intent: Intent;
  matched: string | null;
  pack: string | null;
  /** كشف صريح: هل أُلغيت مطابقة كانت ستُنتج نية بسبب نفي/إغلاق؟ */
  voided?: "negation" | "closure" | null;
}

export function createIntentDetector(packs: readonly IntentLexicon[]) {
  const historical: ScoredIntent[] = ["deploy", "fix", "review", "translate", "summarize", "explain", "build"];

  const itemsFor = (intent: ScoredIntent, onlyVerbs: boolean) =>
    packs.flatMap((p) =>
      (p.intents[intent] ?? [])
        .map((k) => ({ k, pack: p.id, re: rx(k) }))
        .filter(({ k }) => (onlyVerbs ? REQUEST_VERBS.has(N(k)) : true))
    );

  // مساران لا مسار واحد: الأول أفعال الطلب وحدها، والثاني المعجم كاملاً
  // بالترتيب التاريخي. خلطهما في مسار واحد كان يُطفئ `ازاي`/`كيف` من المسار
  // الثاني أيضاً، فيتحول «ازاي اعمل زرار» إلى build — وهو الأثر الجانبي المرفوض.
  const verbPass = VERB_FIRST.map((intent) => ({ intent, items: itemsFor(intent, true) }));
  const fullPass = historical.map((intent) => ({ intent, items: itemsFor(intent, false) }));
  const greet = packs.flatMap((p) => p.greeting.map((k) => ({ k, pack: p.id, re: rx(k) })));

  const tryPass = (n: string, pass: { intent: ScoredIntent; items: { k: string; pack: string; re: RegExp }[] }[]) => {
    for (const { intent, items } of pass) {
      for (const hit of items) {
        if (!hit.re.test(n)) continue;
        const at = positionOf(n, hit.k);
        const voided = at >= 0 ? voidedBy(n, hit.k, at) : null;
        if (voided) return { intent: "unknown" as Intent, matched: null, pack: null, voided };
        return { intent, matched: hit.k, pack: hit.pack };
      }
    }
    return null;
  };

  return (text: string): IntentResult => {
    const n = N(text);
    if (words(n).length <= 4) {
      const g = greet.find(({ re }) => re.test(n));
      if (g) return { intent: "greeting", matched: g.k, pack: g.pack };
    }
    return tryPass(n, verbPass) ?? tryPass(n, fullPass) ?? { intent: "unknown", matched: null, pack: null };
  };
}

export const detectIntent = createIntentDetector(DEFAULT_PACKS);
