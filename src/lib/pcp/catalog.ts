/**
 * كتالوج PCP — ما الذي يمكن لرابطٍ ما أن يفعله، بالاسم، قبل أي تنفيذ.
 *
 * PCP (Pirate Context Protocol 0.5 Rev4) يجعل «رابط HTTPS محجوب الصلاحية»
 * هو واجهة الوكيل: الصفحة الأولى تُعلن الوحدات المفعّلة فقط (`MODULES`)،
 * و`HELP` يعلن المسارات والعمليات وآثارها. هذا الكتالوج هو مصدر الحقيقة
 * لذلك الإعلان عندنا: لا عملية تُنفَّذ إلا إذا كانت **متاحة** هنا الآن،
 * ولا وحدة تُمنح إلا إذا كانت **قابلة للمنح** هنا الآن. كل ما عداهما
 * موثّق كمرحلة لاحقة أو كاستبعاد دستوري — لا يُعلن في `HELP` أبدًا.
 *
 * قاعدة صدق إضافية (نفس روح `docs/mcp-security-guidelines.md`): العمليات
 * المستقبلية مسجّلة بأسمائها ومرحلتها وسبب تأجيلها، حتى لا يُخترع اسم
 * الآن ويتغيّر لاحقًا. الاستبعادات الدائمة (`PCP_NEVER_OPERATIONS`) هي
 * أفعال المالك الحصري في المادة 7 من `AGENT_CONSTITUTION.md` — لن تُفتح
 * برابط PCP مهما تغيّرت المراحل.
 */

/** حدّ طول الرابط الكلي وفق مواصفة PCP (افتراضي 2000 بايت لعنوان URL). */
export const PCP_MAX_URL_BYTES = 2000;
/** سقف نصّ مدخل واحد عبر GET في المرحلة الأولى. */
export const PCP_MAX_TEXT_CHARS = 2000;
export const PCP_MAX_RANK_ITEMS = 50;

export type PcpModulePhase = 1 | 2 | 3 | 4;

export interface PcpModule {
  id: string;
  titleAr: string;
  kind: 'read' | 'write';
  /** true فقط عندما توجد عملية منفّذة ومختبَرة لهذه الوحدة في الشجرة الآن. */
  available: boolean;
  /** true عندما يجوز إدراجها في منحٍ جديد الآن (المرحلة 1: القراءة فقط). */
  grantable: boolean;
  phase: PcpModulePhase;
  noteAr: string;
  sourcePaths: readonly string[];
}

export interface PcpOperation {
  id: string;
  module: string;
  /** قالب مسار تحت قاعدة `{cap}` الخاصة بالمنح، مثل `arabic/{op}`. */
  pathTemplate: string;
  effect: 'read' | 'write';
  available: boolean;
  phase: PcpModulePhase;
  summaryAr: string;
}

const READ = 'read' as const;

export const PCP_MODULES: readonly PcpModule[] = [
  {
    id: 'core.read',
    titleAr: 'المدخل والمساعدة (يُمنح ضمنيًا دائمًا)',
    kind: 'read',
    available: true,
    grantable: true,
    phase: 1,
    noteAr: 'الصفحة الأولى (هوية النشر · الوحدات · الانتهاء) وHELP. تُضاف ضمنيًا لأي منح ولا تُحذف منه.',
    sourcePaths: ['src/lib/pcp/render.ts', 'src/lib/pcp/dispatch.ts'],
  },
  {
    id: 'core.next',
    titleAr: 'اكتشاف NEXT',
    kind: 'read',
    available: true,
    grantable: true,
    phase: 1,
    noteAr: 'قائمة الإجراءات التالية المسموحة لهذا المنح وحده، بروابط مطلقة. الاسم من مواصفة PCP 0.5 ‏§3 والتوافق 0.4.',
    sourcePaths: ['src/lib/pcp/render.ts'],
  },
  {
    id: 'health.read',
    titleAr: 'حالة النشر',
    kind: 'read',
    available: true,
    grantable: true,
    phase: 1,
    noteAr: 'قراءة مختصرة من عقد الصحة العام: الالتزام والفرع والوقت وحالة الوحدات. لا فحص عميق ولا أسرار.',
    sourcePaths: ['src/app/api/health/route.ts', 'src/lib/buildIdentity.ts'],
  },
  {
    id: 'nexus.read',
    titleAr: 'خريطة النظام (ملخص)',
    kind: 'read',
    available: true,
    grantable: true,
    phase: 1,
    noteAr: 'ملخص خريطة المعمارية والأعداد والهوية فقط — مسارات لا محتويات ملفات (نفس حدّ /api/nexus).',
    sourcePaths: ['src/app/api/nexus/route.ts', 'src/data/nexusMap.json'],
  },
  {
    id: 'learn.read',
    titleAr: 'فهرس مسارات التعلم',
    kind: 'read',
    available: true,
    grantable: true,
    phase: 1,
    noteAr: 'قائمة مسارات /learn الستة مع روابطها وملفات مصدرها؛ المحتوى نفسه يُقرأ من الموقع العام بعد تسجيل الدخول.',
    sourcePaths: ['src/app/learn/page.tsx', 'src/data/aiHistory.json'],
  },
  {
    id: 'arabic.cell',
    titleAr: 'الخلايا العربية الحتمية',
    kind: 'read',
    available: true,
    grantable: true,
    phase: 1,
    noteAr: 'normalize/intent/number/amount/rank من مجموعة الخلايا العربية الصفرية التكلفة — نفس أدوات MCP الشكلية القائمة.',
    sourcePaths: ['src/lib/cells/mcp.ts', 'src/lib/cells/cell.ts'],
  },
  {
    id: 'connectors.status',
    titleAr: 'حالة الموصلات (بلا رموز)',
    kind: 'read',
    available: true,
    grantable: true,
    phase: 1,
    noteAr: 'لكل مزوّد: موصول/غير موصول فقط. لا بريد حساب ولا نطاق ولا رموز — الحدّ الأدنى الذي يثبت الربط.',
    sourcePaths: ['src/lib/userConnectorsStore.ts', 'src/lib/connectorAuth.ts'],
  },
  // ── المرحلة 2: قراءات موصلات حقيقية + سؤال الوكيل (كتابة مقيّدة بالحصص) ──
  {
    id: 'agent.ask',
    titleAr: 'سؤال الوكيل عبر الرابط (بحصة المالك)',
    kind: 'write',
    available: true,
    grantable: true,
    phase: 2,
    noteAr: 'إكمال مباشر واحد بلا أدوات بحصة مالك المنح: الفرض مطفأ أو الحجز فاشل ⇒ رفض قبل أي نموذج؛ بلا أدواتٍ لا تنطبق Maker–Checker ولا بطاقة الخطة. أي نداء عبر رابطٍ قابل للمشاركة بلا حصة = مفتاح مفتوح، فلا مسار بديل.',
    sourcePaths: ['src/app/api/agent/route.ts', 'src/lib/agentQuota.ts', 'src/lib/makerChecker.ts'],
  },
  {
    id: 'drive.index.read',
    titleAr: 'بحث فهرس Drive الدلالي',
    kind: 'read',
    available: true,
    grantable: true,
    phase: 2,
    noteAr: 'بحث في فهرس الملفات المموّهة (مقتطفات PII-مموّهة أصلًا عند الفهرسة) مقيدًا بالمستخدم مالك المنح، بحدّ نتائج صريح وبلا معرّفات ملفات داخلية في المخرج.',
    sourcePaths: ['src/lib/driveIndex.ts', 'src/lib/piiGuard.ts'],
  },
  {
    id: 'github.repo.read',
    titleAr: 'قراءة مستودع GitHub',
    kind: 'read',
    available: true,
    grantable: true,
    phase: 2,
    noteAr: 'ملخص مستودع يقرؤه رمز GitHub المخزّن للمالك (بما فيه الخاص) + آخر 5 التزامات، بحقول منتقاة؛ لا كتابة ولا رموز عبر الرابط أبدًا.',
    sourcePaths: ['src/app/api/github/route.ts', 'src/lib/connectors/github.ts'],
  },
  {
    id: 'linear.issues.read',
    titleAr: 'قضايا Linear',
    kind: 'read',
    available: true,
    grantable: true,
    phase: 2,
    noteAr: 'قضايا Linear المسندة للمستخدم عبر محلّل الرموز المجدِّد القائم (معرف/عنوان/حالة/رابط فقط)، بحدّ نتائج صريح.',
    sourcePaths: ['src/app/api/connectors/linear/issues/route.ts', 'src/lib/connectors/linear.ts'],
  },
  {
    id: 'notion.read',
    titleAr: 'بحث Notion',
    kind: 'read',
    available: true,
    grantable: true,
    phase: 2,
    noteAr: 'بحث في صفحات/قواعد بيانات Notion المشتركة بموافقة OAuth القائمة — عناوين ومواعيد تعديل فقط، بلا معرّفات صفحات وبلا محتوى في هذه المرحلة.',
    sourcePaths: ['src/lib/notionConnector.ts'],
  },
  {
    id: 'dropbox.files.read',
    titleAr: 'قائمة ملفات Dropbox',
    kind: 'read',
    available: true,
    grantable: true,
    phase: 2,
    noteAr: 'قائمة مجلد واحد بلا تكرار (اسم/مسار/نوع/حجم/تعديل) داخل حساب المالك المصرح؛ لا تنزيل محتوى عبر الرابط إطلاقًا.',
    sourcePaths: ['src/lib/connectors/dropbox.ts'],
  },
  {
    id: 'workspace.sessions.read',
    titleAr: 'جلسات مساحة العمل',
    kind: 'read',
    available: true,
    grantable: true,
    phase: 2,
    noteAr: 'ملخصات جلسات المالك من `agent_sessions` (عنوان مقصوص/وضع/نموذج/تواريخ) عبر REST بمفتاح الخدمة؛ بلا أي نص رسالة وبلا رموز مالك.',
    sourcePaths: ['src/app/api/supabase/route.ts', 'supabase/migrations/20261207000000_claim_idempotency.sql'],
  },
  // ── المرحلة 3: كتابات محكومة (دفعة ذرّية + تأكيد بخطوتين + إيصال) ──
  {
    id: 'core.write',
    titleAr: 'كتابات PCP المحكومة (مرحلة 3)',
    kind: 'write',
    available: false,
    grantable: false,
    phase: 3,
    noteAr: 'دفعات NBL ذرّية بحارس نسخة وإيصال قابل للاسترداد بعد ضياع الرد؛ لا تُفتح قبل جدول المنح/الإيصالات الدائم بقرار مالك.',
    sourcePaths: ['src/lib/pcp/grants.ts', 'docs/PCP-INTEGRATION-PLAN-AR.md'],
  },
  {
    id: 'queue.enqueue',
    titleAr: 'إدراج مهمة مؤجلة (مرحلة 3)',
    kind: 'write',
    available: false,
    grantable: false,
    phase: 3,
    noteAr: 'إعادة استخدام طابور الوكيل المؤجل القائم بدل كتابة مباشرة؛ بمفتاح تكرار وبحدّ محاولات كما هو اليوم.',
    sourcePaths: ['src/lib/offlineQueue.ts', 'src/app/api/agent/queue/drain/route.ts'],
  },
  {
    id: 'mcp.snapshot',
    titleAr: 'لقطة نتيجة MCP (مرحلة 3)',
    kind: 'read',
    available: false,
    grantable: false,
    phase: 3,
    noteAr: 'نفس نمط «Connect an MCP server» في PCP المرجعي: قراءة موثوقة مرة واحدة تُخزَّن كلقطة مقيّدة الحقول خلف الرابط. الجسر الحي (نداءات حية) مرحلة لاحقة منفصلة.',
    sourcePaths: ['src/lib/cells/mcp.ts', 'docs/mcp-security-guidelines.md'],
  },
  // ── المرحلة 4: اكتشاف واتحاد بين العقد (LP) ──
  {
    id: 'lp.discovery',
    titleAr: 'اكتشاف عقد PCP صديقة (مرحلة 4)',
    kind: 'read',
    available: false,
    grantable: false,
    phase: 4,
    noteAr: 'LP-01/LP-02 في الخادم المرجعي: إعلان عقد مهيأة للقراءة فقط بين عقد يملكها المالك نفسه. لا اتحاد مفتوح.',
    sourcePaths: ['docs/PCP-INTEGRATION-PLAN-AR.md'],
  },
];

const moduleById = new Map(PCP_MODULES.map((m) => [m.id, m]));

export function getPcpModule(id: string): PcpModule | null {
  return moduleById.get(id) ?? null;
}

/** الوحدات القابلة للمنح الآن، مرتبة كما في الكتالوج. */
export function grantableModuleIds(): string[] {
  return PCP_MODULES.filter((m) => m.grantable && m.available).map((m) => m.id);
}

/** الوحدات المعلنة فعليًا في الصفحة الأولى لِمنحٍ ما: المتاحة والممنوحة معًا فقط. */
export function advertisedModuleIds(granted: readonly string[]): string[] {
  const grantedSet = new Set(granted);
  return PCP_MODULES.filter((m) => m.available && grantedSet.has(m.id)).map((m) => m.id);
}

export const PCP_OPERATIONS: readonly PcpOperation[] = [
  { id: 'entry', module: 'core.read', pathTemplate: '', effect: READ, available: true, phase: 1, summaryAr: 'الصفحة الأولى: الهوية والوحدات والانتهاء والإجراءات التالية' },
  { id: 'help', module: 'core.read', pathTemplate: 'help', effect: READ, available: true, phase: 1, summaryAr: 'دليل المسارات والعمليات وآثارها لهذا المنح' },
  { id: 'next', module: 'core.next', pathTemplate: 'next', effect: READ, available: true, phase: 1, summaryAr: 'الإجراءات التالية المسموحة (توافق PCP 0.4 ‏NEXT)' },
  { id: 'health', module: 'health.read', pathTemplate: 'health', effect: READ, available: true, phase: 1, summaryAr: 'حالة النشر المختصرة (التزام · فرع · وقت UTC)' },
  { id: 'nexus', module: 'nexus.read', pathTemplate: 'nexus', effect: READ, available: true, phase: 1, summaryAr: 'ملخص خريطة النظام والأعداد والهوية' },
  { id: 'learn', module: 'learn.read', pathTemplate: 'learn', effect: READ, available: true, phase: 1, summaryAr: 'فهرس مسارات التعلم وروابطها' },
  { id: 'arabic', module: 'arabic.cell', pathTemplate: 'arabic/{op}', effect: READ, available: true, phase: 1, summaryAr: 'تشغيل خلية عربية حتمية: normalize|intent|number|amount|rank' },
  { id: 'connectors-status', module: 'connectors.status', pathTemplate: 'connectors/status', effect: READ, available: true, phase: 1, summaryAr: 'حالة ربط المزوّدين (موصول/غير موصول فقط)' },
  { id: 'agent-ask', module: 'agent.ask', pathTemplate: 'agent/ask', effect: 'write', available: true, phase: 2, summaryAr: 'طرح سؤال على وكيل Celasay بحصة المالك (?q= إلزامي وبحدّ 1000 حرف؛ بلا حصةٍ مُفرَضة = رفض)' },
  { id: 'drive-search', module: 'drive.index.read', pathTemplate: 'drive/search', effect: READ, available: true, phase: 2, summaryAr: 'بحث دلالي في فهرس Drive المموّه (?q= إلزامي)' },
  { id: 'github-repo', module: 'github.repo.read', pathTemplate: 'github/repo', effect: READ, available: true, phase: 2, summaryAr: 'ملخص مستودع GitHub برمز المالك + آخر التزاماته (?repo=owner/name)' },
  { id: 'linear-issues', module: 'linear.issues.read', pathTemplate: 'linear/issues', effect: READ, available: true, phase: 2, summaryAr: 'قضايا Linear المسندة للمالك (حدّ افتراضي 15، أقصى 25)' },
  { id: 'notion-search', module: 'notion.read', pathTemplate: 'notion/search', effect: READ, available: true, phase: 2, summaryAr: 'بحث صفحات/قواعد Notion المشتركة (?q= اختياري، عناوين فقط)' },
  { id: 'dropbox-list', module: 'dropbox.files.read', pathTemplate: 'dropbox/list', effect: READ, available: true, phase: 2, summaryAr: 'قائمة مجلد Dropbox واحد بلا تكرار (?path= اختياري)' },
  { id: 'sessions-list', module: 'workspace.sessions.read', pathTemplate: 'sessions', effect: READ, available: true, phase: 2, summaryAr: 'ملخصات جلسات المالك (?limit= افتراضي 20، أقصى 50) بلا نصوص رسائل' },
  { id: 'pcp-batch', module: 'core.write', pathTemplate: 'n/{nonce}/batch/{program}', effect: 'write', available: false, phase: 3, summaryAr: 'دفعة كتابة ذرّية بإيصال (مرحلة 3)' },
  { id: 'queue-enqueue', module: 'queue.enqueue', pathTemplate: 'queue/enqueue', effect: 'write', available: false, phase: 3, summaryAr: 'إدراج مهمة وكيل مؤجلة بمفتاح تكرار (مرحلة 3)' },
  { id: 'mcp-snapshot-read', module: 'mcp.snapshot', pathTemplate: 'mcp/snapshot/{id}', effect: READ, available: false, phase: 3, summaryAr: 'قراءة لقطة نتيجة MCP محفوظة (مرحلة 3)' },
  { id: 'lp-nodes', module: 'lp.discovery', pathTemplate: 'lp/nodes', effect: READ, available: false, phase: 4, summaryAr: 'اكتشاف عقد صديقة مملوكة للمالك (مرحلة 4)' },
];

/**
 * أفعال **لن** تُفتح برابط PCP أبدًا — المادة 7 (أفعال حصرية بالمالك) في
 * الدستور. وجودها هنا كقائمة مغلقة يجعل أي محاولة منحٍ لها فشلًا صريحًا
 * في الاختبارات، لا غيابًا صامتًا.
 */
export const PCP_NEVER_OPERATIONS: readonly { id: string; reasonAr: string }[] = [
  { id: 'data-purge', reasonAr: 'حذف بيانات المستخدم: قرار مالك وحيد عبر مسار purge المحكوم المعلن أصلًا.' },
  { id: 'account-entitlements', reasonAr: 'إدارة استحقاقات الحسابات: مسار إداري مقصور على المدراء بجلسة موثقة.' },
  { id: 'vercel-deploy', reasonAr: 'نشر الإنتاج: مسار main المحمي وحده، وموافقة النشر عقدها قائم لا يُستبدل برابط.' },
  { id: 'oauth-grant', reasonAr: 'منح أو توسيع نطاقات OAuth: موافقة مزوّد مباشرة لا تُفوَّض لرابط.' },
  { id: 'secret-rotation', reasonAr: 'قراءة أو تدوير أي سرّ: لا يخرج من بيئة الخادم أبدًا.' },
  { id: 'connector-token-read', reasonAr: 'قراءة رموز الموصلات: مشفرة أصلًا ولا تُفكّ إلا عند النداء الأصلي بمقياس محدود.' },
];

/** مسارات التعلم المعلنة في عملية `learn` — مرآة لعناوين `src/app/learn/*`. */
export const PCP_LEARN_PATHS: readonly { id: string; path: string; sourcePath: string }[] = [
  { id: 'ai-history', path: '/learn/ai-history', sourcePath: 'src/app/learn/ai-history/page.tsx' },
  { id: 'neural-network', path: '/learn/neural-network', sourcePath: 'src/app/learn/neural-network/page.tsx' },
  { id: 'legend-laws', path: '/learn/legend-laws', sourcePath: 'src/app/learn/legend-laws/page.tsx' },
  { id: 'ai-roadmap', path: '/learn/ai-roadmap', sourcePath: 'src/app/learn/ai-roadmap/page.tsx' },
  { id: 'right-tool', path: '/learn/right-tool', sourcePath: 'src/app/learn/right-tool/page.tsx' },
  { id: 'elzero-journey', path: '/learn/elzero-journey', sourcePath: 'src/app/learn/elzero-journey/page.tsx' },
];

/** مزوّدو الموصلات المعلنون في عملية `connectors/status` — بلا أي معرف حساب. */
export const PCP_CONNECTOR_PROVIDERS: readonly string[] = [
  'github',
  'google_drive',
  'notion',
  'linear',
  'dropbox',
];
