import { searchKey } from "./arabicNormalizer";
import { stems } from "./stem";

export interface Hit { index: number; score: number }

/** Dual-index ranking: raw-normalized substring (3+) > all stems (2) > partial stems (<1). */
export function rank(items: string[], query: string): Hit[] {
  const q = searchKey(query);
  if (!q) return items.map((_, index) => ({ index, score: 0 }));
  const qStems = stems(query);
  const hits: Hit[] = [];
  items.forEach((item, index) => {
    const n = searchKey(item);
    let score = 0;
    if (n.includes(q)) score = n.startsWith(q) ? 3.5 : 3;
    else if (qStems.length) {
      const set = new Set(stems(item));
      const m = qStems.filter((s) => set.has(s)).length;
      score = m === qStems.length ? 2 : m / qStems.length;
    }
    if (score > 0) hits.push({ index, score });
  });
  return hits.sort((a, b) => b.score - a.score || a.index - b.index);
}
