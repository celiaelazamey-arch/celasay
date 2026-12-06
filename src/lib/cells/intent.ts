import { normalizeArabic } from "./arabicNormalizer";
import { DEFAULT_PACKS, type Intent, type IntentLexicon, type ScoredIntent } from "./lexicon";
export type { Intent };

// Priority order. Rules-first, deterministic, no LLM.
const ORDER: ScoredIntent[] = ["deploy", "fix", "review", "translate", "summarize", "explain", "build"];

const N = (s: string) => normalizeArabic(s).toLowerCase();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const rx = (k: string) => new RegExp(`(^|\\s)(و|ف)?(ال)?${esc(N(k))}(\\s|$)`);

export interface IntentResult { intent: Intent; matched: string | null; pack: string | null }

export function createIntentDetector(packs: readonly IntentLexicon[]) {
  const rules = ORDER.map((intent) => ({
    intent,
    items: packs.flatMap((p) => (p.intents[intent] ?? []).map((k) => ({ k, pack: p.id, re: rx(k) }))),
  }));
  const greet = packs.flatMap((p) => p.greeting.map((k) => ({ k, pack: p.id, re: rx(k) })));

  return (text: string): IntentResult => {
    const n = N(text);
    if (n.split(" ").filter(Boolean).length <= 4) {
      const g = greet.find(({ re }) => re.test(n));
      if (g) return { intent: "greeting", matched: g.k, pack: g.pack };
    }
    for (const { intent, items } of rules) {
      const hit = items.find(({ re }) => re.test(n));
      if (hit) return { intent, matched: hit.k, pack: hit.pack };
    }
    return { intent: "unknown", matched: null, pack: null };
  };
}

export const detectIntent = createIntentDetector(DEFAULT_PACKS);
