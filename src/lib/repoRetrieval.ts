import { rank } from './cells/search';

/**
 * استرجاع فوق ملفات مساحة العمل — بلا اعتماديات وبلا شبكة.
 *
 * المشكلة التي يحلّها: طلب الوكيل كان يرسل أول 12 ملفاً بترتيب القائمة حتى
 * يستهلك سقف الـ60k حرفاً. فإن كان الملف ذو الصلة في المرتبة 13 لم يره النموذج
 * إطلاقاً، بينما تُنفق ميزانية السياق على ملفات لا علاقة لها بالسؤال.
 *
 * الحل: ترتيب معجمي حتمي فوق (مسار الملف + مقتطف من محتواه) باستخدام خلايا
 * البحث العربية القائمة (`cells/search` → تطبيع + جذور)، مع ميزانية صريحة.
 * ما لا يطابق يبقى بترتيبه الأصلي، فالناتج عند سؤال بلا صلة = نفس سلوك السابق.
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

  const pathHits = new Map(rank(files.map((f) => f.path), trimmed).map((h) => [h.index, h.score]));
  const bodies = files.map((f) => f.content.slice(0, scanChars));
  const bodyHits = new Map(rank(bodies, trimmed).map((h) => [h.index, h.score]));

  files.forEach((_, index) => {
    const pathScore = pathHits.get(index) ?? 0;
    const bodyScore = bodyHits.get(index) ?? 0;
    scores[index] = pathScore * PATH_WEIGHT + bodyScore;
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
