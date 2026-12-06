import type { Cell } from "./contract";
import { normalizeArabic, searchKey } from "./arabicNormalizer";
import { detectIntent, type IntentResult } from "./intent";
import { extractAmount, parseSpokenNumber } from "./numbers";
import { rank, type Hit } from "./search";

export const VERSION = "0.2.0";

export type Req =
  | { op: "normalize"; text: string }
  | { op: "searchKey"; text: string }
  | { op: "intent"; text: string }
  | { op: "number"; text: string }
  | { op: "amount"; text: string }
  | { op: "rank"; items: string[]; query: string };

export type Res =
  | { op: "normalize" | "searchKey"; value: string }
  | { op: "intent"; value: IntentResult }
  | { op: "number" | "amount"; value: number | null }
  | { op: "rank"; value: Hit[] };

/** Atomic cell: pure, stateless, zero cost, no network. */
export const arabicCell: Cell<Req, Res> = {
  id: "arabic-normalizer",
  version: VERSION,
  costCap: 0,
  timeoutMs: 50,
  async run(input) {
    switch (input.op) {
      case "normalize": return { op: input.op, value: normalizeArabic(input.text) };
      case "searchKey": return { op: input.op, value: searchKey(input.text) };
      case "intent": return { op: input.op, value: detectIntent(input.text) };
      case "number": return { op: input.op, value: parseSpokenNumber(input.text) };
      case "amount": return { op: input.op, value: extractAmount(input.text) };
      case "rank": return { op: input.op, value: rank(input.items, input.query) };
    }
  },
  async health() {
    const ok = normalizeArabic("أحمد") === "احمد" && detectIntent("اهلا").intent === "greeting";
    return ok ? { ok } : { ok, detail: "self-check failed" };
  },
};
