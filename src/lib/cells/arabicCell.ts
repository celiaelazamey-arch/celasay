// The Arabic suite exposed as Cells (see contract.ts): pure, deterministic
// and rules-only, so health is a self-check on golden cases.
import type { Cell, Health } from "./contract";
import { normalizeArabic } from "./arabicNormalizer";
import { detectIntent } from "./intent";
import type { IntentResult } from "./intent";

export const arabicNormalizerCell: Cell<string, string> = {
  id: "arabic-normalizer",
  version: "0.2.0",
  costCap: 1, // local pure function: a single cost unit per call
  timeoutMs: 1000,
  async run(input: string): Promise<string> {
    return normalizeArabic(input);
  },
  async health(): Promise<Health> {
    return { ok: normalizeArabic("أحمد") === "احمد", detail: "golden-case self-check" };
  },
};

export const arabicIntentCell: Cell<string, IntentResult> = {
  id: "arabic-intent",
  version: "0.2.0",
  costCap: 1, // rules-only local matching: a single cost unit per call
  timeoutMs: 1000,
  async run(input: string): Promise<IntentResult> {
    return detectIntent(input);
  },
  async health(): Promise<Health> {
    return { ok: detectIntent("انشر التعديلات").intent === "deploy", detail: "golden-case self-check" };
  },
};
