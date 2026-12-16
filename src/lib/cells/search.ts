import { searchKey } from './arabicNormalizer';
import { stem } from './stem';

export interface Hit { index: number; score: number }

function stemsFromNormalizedKey(key: string): string[] {
  return key.match(/[\p{L}\p{N}]+/gu)?.map(stem) ?? [];
}

const ARABIC_WORD = /[\u0600-\u06FF]+/gu;
const ARABIC_STEM = /^[\u0600-\u06FF]+$/;
const WORD_CHARACTER = /[\p{L}\p{N}]/u;

function containsToken(key: string, token: string): boolean {
  let index = key.indexOf(token);
  while (index >= 0) {
    const before = key[index - 1] ?? '';
    const after = key[index + token.length] ?? '';
    if ((!before || !WORD_CHARACTER.test(before)) && (!after || !WORD_CHARACTER.test(after))) {
      return true;
    }
    index = key.indexOf(token, index + 1);
  }
  return false;
}

/** Collect only stems that can answer this query set, not a full word index. */
function matchingStems(
  key: string,
  requestedArabic: Set<string>,
  requestedOther: string[],
  requestedCount: number
): Set<string> {
  const found = new Set<string>();
  for (const token of requestedOther) {
    if (containsToken(key, token)) found.add(token);
  }
  if (found.size === requestedCount) return found;

  ARABIC_WORD.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ARABIC_WORD.exec(key)) !== null) {
    const start = match.index ?? 0;
    const before = key[start - 1] ?? '';
    const after = key[start + match[0].length] ?? '';
    if ((before && WORD_CHARACTER.test(before)) || (after && WORD_CHARACTER.test(after))) continue;
    const tokenStem = stem(match[0]);
    if (requestedArabic.has(tokenStem)) found.add(tokenStem);
    if (found.size === requestedCount) break;
  }
  return found;
}

/**
 * Scores several query variants against one item set while normalizing and
 * stemming each item at most once. Used by local retrieval aliases; ranking
 * semantics for each individual query stay the same as `rank`.
 */
export function rankMultiple(items: string[], queries: string[], exactTermsAfterFirst = false): number[][] {
  const querySpecs = queries.map((query) => {
    const normalized = searchKey(query ?? '');
    return { normalized, stems: stemsFromNormalizedKey(normalized) };
  });
  if (querySpecs.length === 0) return [];

  const itemKeys = items.map(searchKey);
  const requestedStems = new Set(querySpecs.flatMap((query) => query.stems));
  const requestedArabic = new Set<string>();
  const requestedOther: string[] = [];
  for (const queryStem of requestedStems) {
    if (ARABIC_STEM.test(queryStem)) requestedArabic.add(queryStem);
    else requestedOther.push(queryStem);
  }
  const itemStemSets = requestedStems.size > 0
    ? itemKeys.map((key) => matchingStems(
        key,
        requestedArabic,
        requestedOther,
        requestedStems.size
      ))
    : itemKeys.map(() => new Set<string>());

  return querySpecs.map((query, queryIndex) => {
    const scores = new Array<number>(items.length).fill(0);
    if (!query.normalized) return scores;

    itemKeys.forEach((normalizedItem, index) => {
      const useSubstringMatch = !exactTermsAfterFirst || queryIndex === 0;
      if (useSubstringMatch && normalizedItem.includes(query.normalized)) {
        scores[index] = normalizedItem.startsWith(query.normalized) ? 3.5 : 3;
        return;
      }
      if (query.stems.length === 0) return;

      const itemStems = itemStemSets[index];
      let matches = 0;
      for (const queryStem of query.stems) {
        if (itemStems.has(queryStem)) matches += 1;
      }
      scores[index] = matches === query.stems.length ? 2 : matches / query.stems.length;
    });

    return scores;
  });
}

/** Dual-index ranking: raw-normalized substring (3+) > all stems (2) > partial stems (<1). */
export function rank(items: string[], query: string): Hit[] {
  const trimmed = (query ?? '').trim();
  if (searchKey(trimmed) === '') return items.map((_, index) => ({ index, score: 0 }));

  const scores = rankMultiple(items, [trimmed])[0] ?? [];
  return scores
    .map((score, index) => ({ index, score }))
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index);
}
