// Cell runtime barrel (the suite's mod.ts role): the contract, the Arabic
// suite v0.2.0 (normalizer, light stemmer, dual-index search, lexicon-driven
// intent, spoken numbers), the suite wrapped as runnable cells, and the
// MCP-shaped tool surface. Golden eval data lives in evals/ and is imported
// by path from tests, not re-exported here. The D1 event-log schema that
// pairs with the contract lives alongside in events.sql.
export type { Health, Cell } from "./contract";
export { runCell } from "./contract";
export { toWesternDigits, normalizeArabic, searchKey, matches, parseArabicNumber } from "./arabicNormalizer";
export { tokenize, stem, stems } from "./stem";
export type { Hit } from "./search";
export { rank } from "./search";
export type { Intent, IntentLexicon, ScoredIntent } from "./lexicon";
export { msa, egyptian, gulf, levantine, DEFAULT_PACKS, ALL_PACKS } from "./lexicon";
export type { IntentResult } from "./intent";
export { createIntentDetector, detectIntent } from "./intent";
export type { AmountOptions } from "./numbers";
export { parseSpokenNumber, extractAmount } from "./numbers";
export { arabicNormalizerCell, arabicIntentCell } from "./arabicCell";
export type { Req, Res } from "./cell";
export { VERSION, arabicCell } from "./cell";
export type { McpTool, McpResult } from "./mcp";
export { serverInfo, tools, callTool } from "./mcp";
