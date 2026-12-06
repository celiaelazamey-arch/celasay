import { normalizeArabic } from "./arabicNormalizer";

// Light stemmer (rules-only). Noisy by design: use for RECALL, never for display.
const PREFIX_LONG = ["وبال", "وكال", "وفال", "ولل", "وال", "بال", "كال", "فال", "لل", "ال"];
const PREFIX_ONE = ["و", "ب", "ل", "ف", "ك"];
const SUFFIX = ["ات", "ان", "ون", "ين", "ها", "هم", "هن", "كم", "نا", "يه", "ه", "ي", "ك"];

export function tokenize(text: string): string[] {
  return normalizeArabic(text).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

export function stem(token: string): string {
  let w = token;
  if (!/^[\u0600-\u06FF]+$/.test(w)) return w; // leave Latin/digits untouched
  for (const p of PREFIX_LONG) {
    if (w.startsWith(p) && w.length - p.length >= 3) { w = w.slice(p.length); break; }
  }
  if (w === token) {
    for (const p of PREFIX_ONE) {
      if (w.startsWith(p) && w.length - p.length >= 4) { w = w.slice(p.length); break; }
    }
  }
  for (const s of SUFFIX) {
    if (w.endsWith(s) && w.length - s.length >= 3) { w = w.slice(0, -s.length); break; }
  }
  return w;
}

export const stems = (text: string): string[] => tokenize(text).map(stem);
