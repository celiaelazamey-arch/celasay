import { normalizeArabic } from "./arabicNormalizer";

const N = (s: string) => normalizeArabic(s).toLowerCase();
const mk = (o: Record<string, number>) => new Map(Object.entries(o).map(([k, v]) => [N(k), v]));

const VALUES = mk({
  صفر: 0, واحد: 1, واحدة: 1, اتنين: 2, اثنين: 2, اثنان: 2, ثنتين: 2,
  تلاتة: 3, ثلاثة: 3, تلات: 3, ثلاث: 3, اربعة: 4, أربعة: 4, اربع: 4, خمسة: 5, خمس: 5,
  ستة: 6, ست: 6, سبعة: 7, سبع: 7, تمانية: 8, ثمانية: 8, تمن: 8, ثمان: 8, تسعة: 9, تسع: 9,
  عشرة: 10, عشر: 10, احداشر: 11, احدعشر: 11, حداشر: 11, اتناشر: 12, اثناعشر: 12,
  تلتاشر: 13, تلاتاشر: 13, اربعتاشر: 14, خمستاشر: 15, ستاشر: 16, سبعتاشر: 17,
  تمنتاشر: 18, تسعتاشر: 19,
  عشرين: 20, ثلاثين: 30, تلاتين: 30, اربعين: 40, خمسين: 50, ستين: 60, سبعين: 70,
  ثمانين: 80, تمانين: 80, تسعين: 90,
  ميه: 100, مية: 100, مائة: 100, مايه: 100, ميت: 100, ميتين: 200, مئتين: 200, مائتين: 200,
  تلتمية: 300, تلاتمية: 300, ثلاثمائة: 300, ربعمية: 400, اربعمائة: 400,
  خمسمية: 500, خمسمائة: 500, ستمية: 600, ستمائة: 600, سبعمية: 700, سبعمائة: 700,
  تمنمية: 800, ثمانمية: 800, ثمانمائة: 800, تسعمية: 900, تسعمائة: 900,
});
const HALVES = mk({ نص: 0.5, نصف: 0.5, ربع: 0.25 });
const SCALES = new Map<string, readonly [number, number]>(Object.entries({
  الف: [1000, 0], الاف: [1000, 0], تلاف: [1000, 0], الفين: [1000, 2],
  مليون: [1e6, 0], ملايين: [1e6, 0], مليونين: [1e6, 2],
} as Record<string, readonly [number, number]>).map(([k, v]) => [N(k), v]));

const CURRENCY = new Set(["جنيه", "جنيها", "جنيهات", "جم", "ريال", "درهم", "دينار", "دولار", "يورو", "ليره"].map(N));

const isMain = (t: string) => VALUES.has(t) || SCALES.has(t);
const isNum = (t: string) => isMain(t) || HALVES.has(t);
const resolve = (t: string): string | null =>
  isNum(t) ? t : t.startsWith("و") && isNum(t.slice(1)) ? t.slice(1) : null;

function evalRun(words: string[]): number {
  let total = 0, cur = 0, unit = 1;
  for (const w of words) {
    const sc = SCALES.get(w);
    const half = HALVES.get(w);
    if (sc) { total += (sc[1] || cur || 1) * sc[0]; cur = 0; unit = sc[0]; }
    else if (half !== undefined) { if (unit > 1) total += half * unit; else cur += half; }
    else { cur += VALUES.get(w)!; unit = 1; }
  }
  return total + cur;
}

/** "ميتين وخمسين" → 250 · "الف ونص" → 1500. Null if any token isn't a number word. */
export function parseSpokenNumber(text: string): number | null {
  const toks = N(text).split(" ").filter((t) => t && t !== "و");
  const words: string[] = [];
  for (const t of toks) { const r = resolve(t); if (!r) return null; words.push(r); }
  return words.length ? evalRun(words) : null;
}

export interface AmountOptions { requireCurrency?: boolean }

/**
 * First amount in free text. Digits (+ الاف/مليون) win. Spoken numbers need a currency
 * word right after the run (default) — avoids "ست البيت" → 6 and "النص" → 0.5.
 */
export function extractAmount(text: string, { requireCurrency = true }: AmountOptions = {}): number | null {
  const n = N(text);
  const d = n.match(/(\d[\d,]*(?:\.\d+)?)(?:\s+(الف|الاف|مليون|ملايين))?/);
  if (d) return Number(d[1]!.replace(/,/g, "")) * (d[2] ? SCALES.get(d[2])![0] : 1);

  const toks = n.split(" ").filter(Boolean);
  let best: string[] = [], run: string[] = [], bestEnd = -1, runEnd = -1;
  const flush = () => { if (run.length > best.length) { best = run; bestEnd = runEnd; } run = []; };
  toks.forEach((t, i) => {
    const r = t === "و" ? "و" : resolve(t);
    if (r && r !== "و" && (run.length > 0 || isMain(r))) { run.push(r); runEnd = i; }
    else if (r === "و" && run.length) { /* connector */ }
    else flush();
  });
  flush();
  if (!best.length) return null;
  if (requireCurrency) {
    const next = toks.slice(bestEnd + 1, bestEnd + 3);
    if (!next.some((t) => CURRENCY.has(t))) return null;
  }
  return evalRun(best);
}
