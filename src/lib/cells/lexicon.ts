// Lexicon-as-data: dialect packs are plain objects. Load yours from JSON/D1/KV and pass them in.
export type Intent =
  | "deploy" | "fix" | "review" | "translate" | "summarize"
  | "explain" | "build" | "greeting" | "unknown";
export type ScoredIntent = Exclude<Intent, "greeting" | "unknown">;

export interface IntentLexicon {
  id: string;
  greeting: readonly string[];
  intents: Partial<Record<ScoredIntent, readonly string[]>>;
}

export const msa: IntentLexicon = {
  id: "msa",
  greeting: ["مرحبا", "اهلا", "السلام عليكم", "صباح الخير", "مساء الخير", "هلا", "hello", "hi"],
  intents: {
    deploy: ["انشر", "نشر", "ارفع", "حط", "deploy", "publish"],
    fix: ["خطا", "خلل", "عطل", "معطل", "مشكله", "اصلح", "واقع", "error", "bug", "crash"],
    review: ["راجع", "مراجعه", "افحص", "فحص", "تحقق", "بص", "review"],
    translate: ["ترجم", "ترجمه", "translate"],
    summarize: ["لخص", "تلخيص", "ملخص", "اختصر", "summarize"],
    explain: ["اشرح", "شرح", "وضح", "لماذا", "كيف", "ما هو", "explain"],
    build: ["انشئ", "اصنع", "اكتب", "اريد", "محتاج", "ولد", "create", "build", "make", "write", "generate"],
  },
};

export const egyptian: IntentLexicon = {
  id: "egyptian",
  greeting: ["ازيك", "هاي"],
  intents: {
    deploy: ["ديبلوي", "اطلق"],
    fix: [
      "غلط", "ايرور", "باج", "بايظ", "مش شغال", "مش بيشتغل", "مش بتشتغل", "صلح", "كراش",
      // عبارات مركبة لا كلمات مفردة. الكلمة المفردة \`فاضية\` تُحوّل «الغرفة
      // فاضية» إلى خطأ، و\`بيتحمل\` تُحوّل «الملف بيتحمل» (يعمل) إلى خطأ —
      // كلتاهما رُفضت بالقياس. العبارة تحمل النية وحدها.
      "بتفتح فاضية", "مش بيتحمل",
    ],
    explain: ["فهمني", "يعني ايه", "ليه", "ازاي", "ايه هو"],
    build: ["ابني", "اعمل", "انشي", "عايز", "عاوز"],
  },
};

// Starter packs. NOT validated by native speakers yet — treat as drafts.
export const gulf: IntentLexicon = {
  id: "gulf",
  greeting: ["هلا والله", "شلونك"],
  intents: {
    fix: ["خربان", "ما يشتغل"],
    explain: ["شلون", "ليش", "وش يعني"],
    build: ["ابغى", "ابي", "سوي"],
  },
};

export const levantine: IntentLexicon = {
  id: "levantine",
  greeting: ["كيفك", "شو اخبارك"],
  intents: {
    fix: ["خربان", "مش زابط", "ما زبط"],
    explain: ["شو يعني", "ليش"],
    build: ["بدي", "اعملي"],
  },
};

export const DEFAULT_PACKS: readonly IntentLexicon[] = [msa, egyptian];
export const ALL_PACKS: readonly IntentLexicon[] = [msa, egyptian, gulf, levantine];
