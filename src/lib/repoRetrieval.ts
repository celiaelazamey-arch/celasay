import { rankMultiple } from './cells/search';
import { retrievalQueryVariants } from './retrievalAliases';

/**
 * استرجاع فوق ملفات مساحة العمل — بلا اعتماديات وبلا شبكة.
 *
 * يوسّع السؤال محلياً بقاموس aliases عربي/إنجليزي/رموز كود، ثم يرتّب
 * (المسار + نافذة المحتوى) حتمياً. لا يعدّل هذا التطبيع العربي أو النص الأصلي.
 * وللرموز فقط، يفهرس معرّفات الشيفرة بعد نافذة المسح الأولى كي لا تختفي
 * الثوابت المتأخرة في الملفات الطويلة.
 */

export interface RetrievableFile {
  path: string;
  content: string;
}

export interface RetrievalBudget {
  /** أقصى عدد ملفات تُرفق في رسالة السياق. */
  maxFiles: number;
  /** سقف مجموع الأحرف المرفقة. */
  maxChars: number;
  /** سقف أحرف الملف الواحد. */
  perFileChars: number;
  /** عدد الأحرف الممسوحة من بداية كل ملف عند التسجيل (سقف أداء صريح). */
  scanChars?: number;
}

export interface RetrievedFile<T> {
  item: T;
  path: string;
  content: string;
  truncated: boolean;
  score: number;
}

export interface RetrievalReport<T> {
  files: RetrievedFile<T>[];
  totalChars: number;
  /** عدد الملفات التي طابقت الاستعلام (لا التي أُرفقت). */
  matched: number;
  /** عدد الملفات التي أُسقطت كلياً بسبب الميزانية. */
  omitted: number;
}

const DEFAULT_SCAN_CHARS = 8_000;
/** وزن مطابقة المسار: اسم الملف إشارة أقوى من كلمة عابرة داخل محتواه. */
const PATH_WEIGHT = 2;
/** حد أدنى لطول الاستعلام كي نعتبر الترتيب ذا معنى. */
const MIN_QUERY_LENGTH = 2;
const IDENTIFIER_CHARACTER = /[A-Za-z0-9_$]/;

function isUppercaseAscii(character: string): boolean {
  return character >= 'A' && character <= 'Z';
}

function isLowercaseAscii(character: string): boolean {
  return character >= 'a' && character <= 'z';
}

function isDigit(character: string): boolean {
  return character >= '0' && character <= '9';
}

/** Recognize code-like names in linear time; avoid ambiguous nested regex repeats. */
function isCodeSymbol(value: string): boolean {
  if (!value) return false;
  const first = value[0];
  const startsLikeIdentifier =
    isUppercaseAscii(first) || isLowercaseAscii(first) || first === '_' || first === '$';
  if (!startsLikeIdentifier) return false;

  for (let index = 1; index < value.length; index += 1) {
    const character = value[index];
    if (
      !isUppercaseAscii(character) &&
      !isLowercaseAscii(character) &&
      !isDigit(character) &&
      character !== '_' &&
      character !== '$'
    ) {
      return false;
    }
  }

  if (isUppercaseAscii(first)) {
    let index = 1;
    while (index < value.length && (isLowercaseAscii(value[index]) || isDigit(value[index]))) {
      index += 1;
    }
    if (index === 1) {
      for (let cursor = 1; cursor < value.length; cursor += 1) {
        if (isLowercaseAscii(value[cursor])) return false;
      }
      return true;
    }
    return index < value.length && isUppercaseAscii(value[index]);
  }

  for (let index = 1; index < value.length; index += 1) {
    if (isUppercaseAscii(value[index])) return true;
  }

  let index = 1;
  while (index < value.length && (isLowercaseAscii(value[index]) || isDigit(value[index]))) {
    index += 1;
  }
  let segments = 0;
  while (index < value.length) {
    if (value[index] !== '_') return false;
    index += 1;
    const segmentStart = index;
    while (index < value.length && (isLowercaseAscii(value[index]) || isDigit(value[index]))) {
      index += 1;
    }
    if (index === segmentStart) return false;
    segments += 1;
  }
  return segments > 0;
}

function maximumScores(scoreRows: number[][], itemCount: number): number[] {
  const scores = new Array<number>(itemCount).fill(0);
  for (const row of scoreRows) {
    row.forEach((score, index) => {
      if (score > scores[index]) scores[index] = score;
    });
  }
  return scores;
}

/**
 * Exact code-symbol lookup beyond the prefix window. Search starts early enough
 * to include a symbol split at the boundary, then checks identifier edges.
 */
function hasTailSymbol(content: string, symbol: string, scanChars: number): boolean {
  if (content.length <= scanChars) return false;
  const boundary = Math.min(Math.max(0, scanChars), content.length);
  let index = content.indexOf(symbol, Math.max(0, boundary - symbol.length));
  while (index >= 0) {
    const end = index + symbol.length;
    const before = content[index - 1] ?? '';
    const after = content[end] ?? '';
    const isIdentifierEdge =
      (!before || !IDENTIFIER_CHARACTER.test(before)) &&
      (!after || !IDENTIFIER_CHARACTER.test(after));
    if (end > boundary && isIdentifierEdge) return true;
    index = content.indexOf(symbol, index + 1);
  }
  return false;
}

/**
 * ترتيب الملفات حسب الصلة. نقي وحتمي: نفس المدخلات ⇒ نفس الترتيب دائماً
 * (الفصل عند التعادل بالمسار أبجدياً، ثم بالفهرس الأصلي).
 */
export function rankFiles<T extends RetrievableFile>(
  files: T[],
  query: string,
  scanChars: number = DEFAULT_SCAN_CHARS
): { order: number[]; scores: number[] } {
  const scores = new Array<number>(files.length).fill(0);
  const trimmed = (query ?? '').trim();
  if (trimmed.length < MIN_QUERY_LENGTH || files.length === 0) {
    return { order: files.map((_, i) => i), scores };
  }

  const queryVariants = retrievalQueryVariants(trimmed);
  const pathScores = maximumScores(
    rankMultiple(files.map((f) => f.path), queryVariants, true),
    files.length
  );
  const bodies = files.map((f) => f.content.slice(0, scanChars));
  const bodyScores = maximumScores(rankMultiple(bodies, queryVariants, true), files.length);

  // Search beyond the fixed content prefix only for recognizable code symbols.
  // This keeps the bounded prose scan while covering late constants/identifiers.
  const symbolQueries = [...new Set(queryVariants.filter(isCodeSymbol))];
  for (const [index, file] of files.entries()) {
    if (bodyScores[index] >= 3) continue;
    if (symbolQueries.some((symbol) => hasTailSymbol(file.content, symbol, scanChars))) {
      bodyScores[index] = 3;
    }
  }

  files.forEach((_, index) => {
    scores[index] = pathScores[index] * PATH_WEIGHT + bodyScores[index];
  });

  const matched = files
    .map((_, index) => index)
    .filter((index) => scores[index] > 0)
    .sort((a, b) => scores[b] - scores[a] || files[a].path.localeCompare(files[b].path) || a - b);
  const unmatched = files.map((_, index) => index).filter((index) => scores[index] === 0);

  return { order: [...matched, ...unmatched], scores };
}

/**
 * يختار الملفات التي تدخل سياق هذه الجولة ضمن الميزانية، ويقصّ كل ملف
 * إلى `perFileChars` (أو ما تبقّى من الميزانية، أيهما أقل).
 */
export function selectRelevantFiles<T extends RetrievableFile>(
  files: T[],
  query: string,
  budget: RetrievalBudget
): RetrievalReport<T> {
  const scanChars = budget.scanChars ?? DEFAULT_SCAN_CHARS;
  const { order, scores } = rankFiles(files, query, scanChars);
  const matched = scores.filter((s) => s > 0).length;

  const out: RetrievedFile<T>[] = [];
  let totalChars = 0;

  for (const index of order) {
    if (out.length >= budget.maxFiles) break;
    if (totalChars >= budget.maxChars) break;
    const item = files[index];
    const remaining = budget.maxChars - totalChars;
    const limit = Math.min(budget.perFileChars, remaining);
    if (limit <= 0) break;
    const content = item.content.slice(0, limit);
    if (!content.length) continue;
    totalChars += content.length;
    out.push({
      item,
      path: item.path,
      content,
      truncated: content.length < item.content.length,
      score: scores[index],
    });
  }

  return { files: out, totalChars, matched, omitted: files.length - out.length };
}
