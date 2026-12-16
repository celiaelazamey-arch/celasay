interface AliasGroup {
  phrases: string[];
  terms: string[];
}

/**
 * Search-only bilingual bridges from natural-language concepts to vocabulary
 * already used by Celasay's code. This deliberately does not rewrite stored
 * text or change the Unicode normalizer.
 */
const ALIAS_GROUPS: AliasGroup[] = [
  {
    phrases: [
      'الهمزة', 'الهمزات', 'الألف المقصورة', 'الف المقصورة', 'التشكيل', 'الحركات',
      'الأرقام العربية', 'الأرقام العربي', 'أرقام عربية', 'diacritics', 'arabic indic digits',
      'arabic letters', 'arabic digits', 'remove diacritics', 'normalize arabic letters',
    ],
    terms: ['arabicNormalizer', 'normalizeArabic', 'TASHKEEL', 'toWesternDigits', 'MAP'],
  },
  {
    phrases: [
      'المحلل الصرفي', 'السوابق', 'سوابق', 'اللواحق', 'لواحق', 'جذور الكلمات',
      'تجذير', 'stemming', 'word stemming', 'prefixes and suffixes',
    ],
    terms: ['stem', 'stems', 'PREFIX_LONG', 'PREFIX_ONE', 'SUFFIX'],
  },
  {
    phrases: [
      'المطابقة الدقيقة', 'المطابقة النصية', 'المطابقة الجزئية', 'درجة المطابقة',
      'مطابقة الجذور', 'جذور جزئية', 'ترتيب الملفات', 'ranking score', 'exact match',
      'exact substring', 'partial match', 'partial stem match',
    ],
    terms: ['rankMultiple', 'rankFiles', 'rank', 'score', 'substring', 'stems'],
  },
  {
    phrases: [
      'غير المسجل', 'غير مسجل', 'غير مسجل الدخول', 'مش عامل تسجيل دخول',
      'تسجيل الدخول', 'تسجيل دخول', 'التحقق من المستخدم', 'user authentication',
      'not logged in', 'user is not signed in', 'unauthenticated user',
    ],
    terms: ['requireUser', 'auth', 'unauthorized', 'agent'],
  },
  {
    phrases: [
      'جلسة supabase', 'جلسة الخادم', 'ملفات الارتباط', 'الكوكي', 'cookies', 'server session',
      'supabase server session', 'server-side supabase session', 'cookie session',
    ],
    terms: ['supabaseServerAuth', 'session', 'cookie'],
  },
  {
    phrases: [
      'مسار مساحة العمل', 'تنقية المسار', 'تطهير المسار', 'المجلد الأب', 'اجتياز المسار',
      'تجاوز المسار', 'dot dot traversal', 'path sanitization', 'path traversal',
      'parent directory traversal',
    ],
    terms: ['sanitizeWorkspacePath', 'workspace', 'traversal'],
  },
  {
    phrases: [
      'اقتراح الرقعة', 'الرقعة المقترحة', 'موافقة المستخدم', 'الموافقة الصريحة',
      'قبل تطبيق التغيير', 'patch approval', 'explicit user approval',
      'workspace patch approval', 'apply a patch', 'المستخدم يوافق',
    ],
    terms: ['patchProposal', 'PendingWorkspacePatch', 'approval', 'applyPatch'],
  },
  {
    phrases: [
      'وضع الظل', 'الوضع الاستشاري', 'خطة الأدوات', 'منع التنفيذ', 'من دون حظر',
      'plan shadow', 'shadow mode', 'advisory mode', 'tool plan verification',
    ],
    terms: ['planVerifier', 'verifyPlan', 'shadow', 'enforce'],
  },
  {
    phrases: [
      'المعاينة', 'إطار آمن', 'الإطار الآمن', 'الملفات المحلية', 'الأصول الخارجية',
      'external assets', 'preview bundle', 'secure iframe', 'external scripts',
    ],
    terms: ['previewBundle', 'iframe', 'sandbox', 'external'],
  },
  {
    phrases: [
      'قرار الدليل', 'بصمة المصدر', 'شروط القبول', 'منشأ الدليل', 'evidence provenance',
      'evidence decision', 'source fingerprint', 'evidence fingerprint',
    ],
    terms: ['evidenceDecision', 'provenance', 'fingerprint', 'PROVEN'],
  },
  {
    phrases: [
      'تجديد الرمز', 'تجديد رمز الوصول', 'رمز الوصول', 'رمز oauth', 'تدوير الرمز',
      'access token refresh', 'dropbox connector', 'refresh access token',
      'rotate access token', 'oauth token refresh', 'access token',
    ],
    terms: ['dropbox', 'refreshDropboxAccessToken', 'refreshToken', 'accessToken'],
  },
  {
    phrases: [
      'محدد الطلبات', 'محدد المعدل', 'تحديد المعدل', 'الرجوع للذاكرة',
      'redis وقع', 'process memory fallback', 'rate limiter', 'rate limit',
      'redis fallback', 'process memory', 'memory fallback',
    ],
    terms: ['rateLimit', 'memory-fallback', 'redis', 'limiter'],
  },
  {
    phrases: [
      'سقف الملفات', 'حد الملفات', 'حد الأحرف', 'ستين ألف', 'سياق مساحة العمل',
      'workspace context cap',
    ],
    terms: ['MAX_CONTEXT_FILES', 'MAX_TOTAL_FILE_CONTEXT_CHARS', 'MAX_FILE_CONTEXT_CHARS', 'buildWorkspaceContext'],
  },
  {
    phrases: [
      'ترتيب المسار على المحتوى', 'ملفات للسياق', 'اختيار الملفات ذات الصلة',
      'ترتيب ملفات المشروع', 'path weight',
    ],
    terms: ['repoRetrieval', 'selectRelevantFiles', 'PATH_WEIGHT', 'rankFiles'],
  },
];

const CODE_IDENTIFIER = /\b(?:[A-Z][A-Z0-9_]+|[a-z][A-Za-z0-9]*[A-Z][A-Za-z0-9]*|[A-Z][a-z]+[A-Z][A-Za-z0-9]*|[a-z][a-z0-9]*(?:_[a-z][a-z0-9]*)+)\b/g;
const MAX_QUERY_VARIANTS = 18;

/** Minimal alias matching only; the search normalizer remains unchanged. */
function aliasKey(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/gu, '')
    .replace(/\u0640/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function containsPhrase(normalizedQuery: string, phrase: string): boolean {
  const queryKey = ` ${aliasKey(normalizedQuery)} `;
  const phraseKey = aliasKey(phrase);
  return phraseKey.length > 0 && queryKey.includes(` ${phraseKey} `);
}

/** Returns the original prompt plus bounded, deterministic lexical variants. */
export function retrievalQueryVariants(query: string): string[] {
  const normalizedQuery = aliasKey(query ?? '');
  if (!normalizedQuery) return [];

  const variants: string[] = [];
  const seen = new Set<string>();
  const add = (term: string): void => {
    const normalized = aliasKey(term);
    if (!normalized || seen.has(normalized) || variants.length >= MAX_QUERY_VARIANTS) return;
    seen.add(normalized);
    variants.push(term);
  };

  add(query.trim());
  for (const match of query.matchAll(CODE_IDENTIFIER)) add(match[0]);
  for (const group of ALIAS_GROUPS) {
    if (group.phrases.some((phrase) => containsPhrase(normalizedQuery, phrase))) {
      for (const term of group.terms) add(term);
    }
  }
  return variants;
}
