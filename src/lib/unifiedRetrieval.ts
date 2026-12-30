import { chunkText } from '@/lib/chunking';
import type { DriveIndexMatch } from '@/lib/driveIndex';
import { rankFiles } from '@/lib/repoRetrieval';
import { computeLocalEmbedding, cosineSimilarity } from '@/lib/semanticMemory';
import {
  classifyClaim,
  mayAssertAsFact,
  worstOf,
  type UncertaintyTag,
} from '@/lib/uncertainty';

/**
 * استرجاع معرفي موحّد (الموجة 2 — طبقة RAG): واجهة واحدة فوق المسارين
 * القائمين (معجمي بالجذع فوق ملفات مساحة العمل + دلالي Drive بـpgvector)،
 * مع التقطيع والاستناد الإلزامي ووسم غياب الدليل الصريح.
 *
 * - **الدمج المعلن:** درجة = `w·lexical + (1-w)·semantic` حيث lexical
 *   درجة `rankFiles` القائمة مُطبَّعة بأقصى درجة في النتائج، وsemantic
 *   تشابه جيب التمام بين تضمينَي الاستعلام والمقطع (نفس التضمين الحتمي
 *   128 بُعدًا — صفر اعتماديات جديدة). الوزن الافتراضي `0.5` معلن كثابت،
 *   وكسر التعادل حتمي: الدرجة ثم `sourceId` ثم رقم المقطع.
 * - **الاستناد بنيوي لا نص حر:** كل نتيجة تحمل مرجعًا قابلًا للفحص
 *   (المصدر/المقطع/الرابط/الدرجتان). بلا نتيجة فوق عتبة الدليل:
 *   `insufficient-evidence` صراحةً — المقابل الهندسي لعبارة الصورة
 *   «مش مضمونة 100%».
 * - **عدم اليقين مفعَّل استشاريًا:** مقاطع مسترجعة بأداة = دليل
 *   `tool-observation` أي `inferred` حتمًا؛ `mayAssertAsFact` يبقى `false`
 *   دائمًا لهذه الطبقة. الوسم يُعلَن ولا يحجب (القرار للطبقات فوقه).
 * - **أولوية Drive الدلالية محفوظة:** تشابه المطابقة القادم من الفهرس
 *   (`semanticPrior`) يُؤخذ كحدٍّ أدنى لدرجة المقطع الدلالية — إعادة
 *   التقييم على المقتطف وحده كانت ستدفن مطابقات قوية الاسم ضعيفة المقتطف.
 *
 * العلم `FF_UNIFIED_RETRIEVAL=on` يفعّل المسار الموحّد في أداة بحث الحلقة؛
 * غيابه = المساران الحاليان حرفيًا. الوحدة بلا شبكة وبلا قاعدة بيانات:
 * قدرة Drive تُحقن من الخادم كما هي اليوم.
 */

export const UNIFIED_RETRIEVAL_FLAG_ENV = 'FF_UNIFIED_RETRIEVAL';
/** مفعّل فقط بالقيمة الحرفية `on` — مطفأ افتراضيًا (نفس نمط أعلام FF_). */
export function isUnifiedRetrievalEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return (env.FF_UNIFIED_RETRIEVAL || '').trim().toLowerCase() === 'on';
}

/** عتبة الدليل: لا استناد فوقها = `insufficient-evidence`. */
export const UNIFIED_EVIDENCE_MIN_SCORE = 0.35;
export const UNIFIED_DEFAULT_K = 5;
/** وزن الدرجة المعجمية في الدمج (الدلالية = الباقي) — معلن لا ضمني. */
export const UNIFIED_LEXICAL_WEIGHT = 0.5;

export interface KnowledgeSource {
  sourceId: string;
  title: string;
  kind: 'workspace' | 'drive';
  /** المحتوى الخام كما وصلنا؛ التقطيع والتمويه يحدثان داخل هذه الوحدة. */
  text: string;
  link?: string | null;
  /** تشابه دلالي سابق من الفهرس (Drive) — حدٌّ أدنى لدرجة المقطع الدلالية. */
  semanticPrior?: number;
}

export interface UnifiedCitation {
  sourceId: string;
  title: string;
  kind: 'workspace' | 'drive';
  chunkIndex: number;
  link: string | null;
  /** الدرجة المدمجة المعلنة. */
  score: number;
  /** الدرجة المعجمية المطبّعة (0..1). */
  lexicalScore: number;
  /** الدرجة الدلالية (0..1) بعد تطبيق الأولوية السابقة إن وُجدت. */
  semanticScore: number;
  /** مقتطف المقطع المموّه نفسه — الدليل الذي بُني عليه الاستناد. */
  excerpt: string;
}

export type UnifiedEvidenceVerdict = 'grounded' | 'insufficient-evidence';

export interface UnifiedRetrievalReport {
  /** `false` صراحةً حين لا مصدرَ أصلًا searchable — لا نتائج صامتة. */
  available: boolean;
  verdict: UnifiedEvidenceVerdict;
  uncertaintyTag: UncertaintyTag;
  /** تبقى `false` لهذه الطبقة دائمًا: دليل أداة لا يُثبت حقيقة. */
  mayAssertAsFact: boolean;
  citations: UnifiedCitation[];
  searchedSources: number;
  searchedChunks: number;
}

export interface UnifiedRetrievalOptions {
  k?: number;
  lexicalWeight?: number;
  minEvidenceScore?: number;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function resolveWeight(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return UNIFIED_LEXICAL_WEIGHT;
  return Math.min(1, Math.max(0, value));
}

interface ScoredChunk {
  source: KnowledgeSource;
  chunkIndex: number;
  text: string;
  lexical: number;
  semantic: number;
  combined: number;
}

/**
 * استرجاع هجين فوق مصادر معطاة: تقطيع + ترتيب معجمي قائم + تشابه دلالي
 * محلي + دمج معلن + استناد + وسم دليل. نقي وحتمي (نفس المدخلات = نفس
 * التقرير) — بلا شبكة وبلا تخزين.
 */
export function retrieveUnified(
  query: string,
  sources: readonly KnowledgeSource[],
  options: UnifiedRetrievalOptions = {}
): UnifiedRetrievalReport {
  const k = Math.max(1, Math.floor(options.k ?? UNIFIED_DEFAULT_K));
  const weight = resolveWeight(options.lexicalWeight);
  const minScore = options.minEvidenceScore ?? UNIFIED_EVIDENCE_MIN_SCORE;

  const chunks: { source: KnowledgeSource; chunkIndex: number; text: string }[] = [];
  for (const source of sources) {
    for (const chunk of chunkText(source.text)) {
      chunks.push({ source, chunkIndex: chunk.index, text: chunk.text });
    }
  }

  const empty: UnifiedRetrievalReport = {
    available: chunks.length > 0,
    verdict: 'insufficient-evidence',
    uncertaintyTag: 'unavailable',
    mayAssertAsFact: false,
    citations: [],
    searchedSources: sources.length,
    searchedChunks: chunks.length,
  };
  const trimmed = (query ?? '').trim();
  if (!trimmed || chunks.length === 0) return empty;

  const { scores: lexicalRaw } = rankFiles(
    chunks.map((c) => ({ path: `${c.source.sourceId}#${c.chunkIndex}`, content: c.text })),
    trimmed
  );
  const lexicalMax = Math.max(0, ...lexicalRaw);
  const queryEmbedding = computeLocalEmbedding(trimmed);

  const scored: ScoredChunk[] = chunks.map((chunk, i) => {
    const lexical = lexicalMax > 0 ? lexicalRaw[i] / lexicalMax : 0;
    const localSemantic = cosineSimilarity(
      queryEmbedding,
      computeLocalEmbedding(chunk.text)
    );
    const prior = chunk.source.semanticPrior;
    const semantic = clamp01(
      typeof prior === 'number' && Number.isFinite(prior)
        ? Math.max(localSemantic, prior)
        : localSemantic
    );
    return {
      source: chunk.source,
      chunkIndex: chunk.chunkIndex,
      text: chunk.text,
      lexical,
      semantic,
      combined: weight * lexical + (1 - weight) * semantic,
    };
  });

  scored.sort(
    (a, b) =>
      b.combined - a.combined ||
      a.source.sourceId.localeCompare(b.source.sourceId) ||
      a.chunkIndex - b.chunkIndex
  );

  const positive = scored.filter((s) => s.combined > 0);
  // الاستناد يعني: دليل فوق عتبة الإثبات. ما دونها ليس دليلًا فلا يُستشهد به
  // أبدًا — يُحسب في `searchedChunks` ويُعلَن بالوسم، ولا يظهر مرجعًا.
  const grounded = positive.length > 0 && positive[0].combined >= minScore;
  const top = grounded ? positive.slice(0, k) : [];
  const citations: UnifiedCitation[] = top.map((s) => ({
    sourceId: s.source.sourceId,
    title: s.source.title,
    kind: s.source.kind,
    chunkIndex: s.chunkIndex,
    link: s.source.link ?? null,
    score: s.combined,
    lexicalScore: s.lexical,
    semanticScore: s.semantic,
    excerpt: s.text,
  }));

  const tags: UncertaintyTag[] = citations.map(() =>
    classifyClaim({ sourceType: 'tool-observation' })
  );
  const uncertaintyTag = grounded ? worstOf(tags) : 'unavailable';

  return {
    available: true,
    verdict: grounded ? 'grounded' : 'insufficient-evidence',
    uncertaintyTag,
    mayAssertAsFact: grounded ? mayAssertAsFact(tags) : false,
    citations,
    searchedSources: sources.length,
    searchedChunks: chunks.length,
  };
}

/** يحوّل مطابقات فهرس Drive القائمة إلى مصادر موحّدة بلا تغيير دلالتها. */
export function driveMatchesToSources(matches: readonly DriveIndexMatch[]): KnowledgeSource[] {
  return matches.map((m) => ({
    sourceId: m.driveFileId,
    title: m.name,
    kind: 'drive' as const,
    text: m.excerpt,
    link: m.webViewLink,
    semanticPrior: m.similarity,
  }));
}

export interface UnifiedCapabilityInput {
  workspaceFiles?: readonly { path: string; content: string }[];
  driveSearch?: {
    search: (query: string) => Promise<{ available: boolean; matches: DriveIndexMatch[] }>;
  };
}

/**
 * يجمع المصادر من القدرات المحقونة (مساحة عمل + Drive عند توفره) ثم يسترجع.
 * غياب قدرة Drive لا يُخفي: `driveAvailable: false` صراحةً في التقرير،
 * واسترجاع مساحة العمل يعمل وحده (هذا هو جوهر «التوحيد»).
 */
export async function retrieveUnifiedFromCapabilities(
  query: string,
  input: UnifiedCapabilityInput,
  options: UnifiedRetrievalOptions = {}
): Promise<UnifiedRetrievalReport & { driveAvailable: boolean }> {
  const sources: KnowledgeSource[] = (input.workspaceFiles ?? []).map((f) => ({
    sourceId: f.path,
    title: f.path,
    kind: 'workspace' as const,
    text: f.content,
  }));

  let driveAvailable = false;
  if (input.driveSearch) {
    try {
      const res = await input.driveSearch.search(query);
      if (res.available) {
        driveAvailable = true;
        sources.push(...driveMatchesToSources(res.matches));
      }
    } catch {
      driveAvailable = false;
    }
  }

  return { ...retrieveUnified(query, sources, options), driveAvailable };
}
