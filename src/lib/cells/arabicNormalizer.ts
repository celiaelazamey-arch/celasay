// Arabic-Normalizer + Number-Reader. Pure, deterministic, zero deps, idempotent.

const TASHKEEL = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const TATWEEL = /\u0640/g;
const MAP: Record<string, string> = {
  "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا",
  "ى": "ي", "ی": "ي", "ې": "ي",
  "ة": "ه",
  "ک": "ك",
  "،": ",", "؛": ";", "؟": "?", "٫": ".", "٬": ",",
};
const MAP_RE = new RegExp(`[${Object.keys(MAP).join("")}]`, "g");

export function toWesternDigits(s: string): string {
  return s.replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
          .replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06F0));
}

/** Text normalization for search/matching. Keep the original for display. */
export function normalizeArabic(input: string): string {
  return toWesternDigits(
    input.normalize("NFKC").replace(TASHKEEL, "").replace(TATWEEL, "")
         .replace(MAP_RE, (c) => MAP[c]!)
  ).replace(/\s+/g, " ").trim();
}

/** Dual-index key: normalized + case-folded. */
export function searchKey(input: string): string {
  return normalizeArabic(input).toLowerCase();
}

export function matches(original: string, query: string): boolean {
  const q = searchKey(query);
  return q === "" || searchKey(original).includes(q);
}

/** Parses "١٢٬٣٤٥٫٥٠" / "12,345.50" / "٣٫٥" → number. Returns null if invalid. */
export function parseArabicNumber(input: string): number | null {
  const s = toWesternDigits(input.normalize("NFKC"))
    .replace(/[\u066C\s,]/g, "")   // thousands separators
    .replace(/\u066B/g, ".");      // Arabic decimal separator
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}
