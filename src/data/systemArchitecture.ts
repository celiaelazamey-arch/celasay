export type SystemHttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

export type SystemApiAccess =
  | 'public-auth-flow'
  | 'public-status'
  | 'public-health-admin-deep'
  | 'signed-in'
  | 'signed-in-admin-sensitive'
  | 'cron-or-signed-in'
  | 'cron-or-admin'
  | 'capability-link';

export interface SystemApiRoute {
  path: string;
  methods: readonly SystemHttpMethod[];
  access: SystemApiAccess;
  purposeAr: string;
  sourcePath: string;
  accessByMethod?: Partial<Record<SystemHttpMethod, SystemApiAccess>>;
}

export type ArchitectureEvidenceState = 'Verified' | 'Stale' | 'Unknown' | 'Mismatch';
export type ArchitectureEvidenceClass = 'source' | 'live' | 'unverified';
export type ArchitectureEvidenceConfidence = 'high' | 'medium' | 'low' | 'none';

/** A traceable claim; a source anchor is not a live or production observation. */
export interface ArchitectureEvidenceRecord {
  id: string;
  titleAr: string;
  categoryAr: string;
  kind: 'element' | 'gate';
  status: ArchitectureEvidenceState;
  classification: ArchitectureEvidenceClass;
  sourcePaths: readonly string[];
  implementationPaths: readonly string[];
  verifiedAt: string | null;
  testPaths: readonly string[];
  confidence: ArchitectureEvidenceConfidence;
  knownGaps: readonly string[];
}

function apiRoute(
  path: string,
  methods: readonly SystemHttpMethod[],
  access: SystemApiAccess,
  purposeAr: string,
  accessByMethod?: Partial<Record<SystemHttpMethod, SystemApiAccess>>
): SystemApiRoute {
  return {
    path,
    methods,
    access,
    purposeAr,
    sourcePath: `src/app${path}/route.ts`,
    ...(accessByMethod ? { accessByMethod } : {}),
  };
}

/**
 * كتالوج معماري مقروء من واجهة الخريطة وREST API.
 *
 * هذا وصف لعقود الشجرة، لا ادعاء بأن كل متغير بيئة أو خدمة خارجية مهيأة حيًا.
 * تُثبت الاختبارات مطابقة المسارات والطرق ومراجع الملفات للملفات الفعلية.
 */
export const SYSTEM_ARCHITECTURE = {
  schemaVersion: 1,
  scopeAr:
    'خريطة مصدرية للشيفرة والواجهات والبيانات والتكاملات المعلنة. لا تفحص حسابات الإنتاج أو أسراره ولا تثبت أن خدمة خارجية مهيأة الآن.',
  layers: [
    {
      id: 'interface',
      titleAr: 'واجهة المستخدم',
      technology: 'Next.js App Router · React 19 · Tailwind CSS',
      summaryAr:
        'تطبيق مساحة عمل RTL للمحادثة والملفات والمعاينة، مع صفحات مرجعية وتعليمية مستقلة.',
      sourcePaths: ['src/app/page.tsx', 'src/components/Sidebar.tsx', 'src/components/WorkspaceStudio.tsx'],
    },
    {
      id: 'gateway',
      titleAr: 'بوابة REST والمصادقة',
      technology: 'Next.js Route Handlers · Supabase Auth',
      summaryAr:
        'مسارات REST موثقة في الكتالوج؛ كل مسار يعلن طرق HTTP ونطاق الوصول وملف التنفيذ.',
      sourcePaths: ['src/app/api/agent/route.ts', 'src/app/api/nexus/route.ts', 'src/lib/requireAuth.ts', 'src/lib/rateLimit.ts'],
    },
    {
      id: 'agent',
      titleAr: 'منطق الوكيل',
      technology: 'Agent Engine · Adaptive Router · Tool Contracts',
      summaryAr:
        'توجيه وتنفيذ bounded للوكيل، المقارنة، المجلس، الأدوات، والتحقق من المخرجات قبل إعادتها.',
      sourcePaths: ['src/lib/agentEngine.ts', 'src/lib/adaptiveRouter.ts', 'src/lib/toolGuard.ts', 'src/lib/contextBuilder.ts'],
    },
    {
      id: 'state',
      titleAr: 'الحالة والبيانات',
      technology: 'Browser localStorage · Supabase Postgres · Upstash Redis',
      summaryAr:
        'الحالة المحلية في المتصفح؛ المزامنة السحابية تمر عبر بوابة الخادم؛ Redis للحصص والحالة قصيرة العمر.',
      sourcePaths: ['src/lib/storage.ts', 'src/lib/cloudSync.ts', 'src/lib/redis.ts'],
    },
    {
      id: 'integrations',
      titleAr: 'النماذج والتكاملات',
      technology: 'Provider APIs · OAuth · Vercel / GitHub',
      summaryAr:
        'موصلات اختيارية بموافقة المستخدم وصلاحيات محدودة؛ التهيئة الحية تُقرأ من نقاط الصحة لا من هذا الوصف.',
      sourcePaths: ['src/lib/llmTransport.ts', 'src/lib/connectorAuth.ts', 'src/lib/googleWorkspaceConnector.ts'],
    },
  ],
  flows: [
    {
      id: 'agent-turn',
      titleAr: 'طلب الوكيل',
      steps: [
        'المتصفح: محادثة وسياق مساحة العمل',
        'POST /api/agent: تحقق المستخدم والحصة وحجم الطلب',
        'حواجز PII والمسارات ومعاملات الأدوات',
        'الموجّه والمحرك: مدمج أو مزوّد مهيأ أو مجلس',
        'تحقق النتيجة ثم بث SSE / JSON إلى الواجهة',
      ],
      sourcePaths: [
        'src/app/api/agent/route.ts',
        'src/lib/agentEngine.ts',
        'src/lib/piiGuard.ts',
        'src/components/AgentChatPanel.tsx',
      ],
    },
    {
      id: 'cloud-sync',
      titleAr: 'المزامنة السحابية',
      steps: [
        'localStorage يحفظ حالة هذا المتصفح',
        'POST /api/supabase يمرر الجلسة والملفات والرسائل',
        'sync_owned_session يتحقق من الملكية ويكتب ذريًا',
        'GET /api/supabase يعيد بيانات الحساب الموثق',
      ],
      sourcePaths: [
        'src/lib/storage.ts',
        'src/lib/cloudSync.ts',
        'src/app/api/supabase/route.ts',
        'supabase/migrations/20261207000000_claim_idempotency.sql',
      ],
    },
    {
      id: 'connector',
      titleAr: 'ربط خدمة خارجية',
      steps: [
        'المستخدم يبدأ OAuth ويوافق على النطاقات المطلوبة',
        'callback يتحقق من state وPKCE',
        'رموز الموصل تُشفّر قبل تخزينها لكل مستخدم',
        'Route Handler وسيط يستدعي API ثابت الأصل وبصلاحية محدودة',
      ],
      sourcePaths: [
        'src/lib/connectorAuth.ts',
        'src/lib/tokenEncryption.ts',
        'src/lib/userConnectorsStore.ts',
        'supabase/migrations/20261206000000_user_connectors.sql',
      ],
    },
    {
      id: 'pcp-link',
      titleAr: 'رابط وكيل PCP',
      steps: [
        'المالك يصدر منحًا مقيّد الوحدات (POST /api/pcp/grants) — الرابط الخام مرة واحدة',
        'عميل الويب يفتح GET /api/pcp/0.5/{cap} فيقرأ الصفحة الأولى وNEXT وHELP',
        'كل نداء يتحقق من بصمة المنح وانتهائه ووحدات العملية قبل أي تنفيذ',
        'الإلغاء أو الانتهاء يغلق الرابط فورًا؛ قراءات فقط في كل المراحل حتى الآن',
        'المرحلة 2: قراءات موصلات + جلسات بحقول منتقاة مقصوصة عبر موصلات المستودع القائمة (بلا رموز ولا معرّفات حسابات في المخرج)',
      ],
      sourcePaths: [
        'src/app/api/pcp/grants/route.ts',
        'src/app/api/pcp/0.5/[cap]/[...path]/route.ts',
        'src/lib/pcp/dispatch.ts',
        'src/lib/pcp/connectorReads.ts',
        'docs/PCP-INTEGRATION-PLAN-AR.md',
      ],
    },
    {
      id: 'deferred-work',
      titleAr: 'العمل المؤجل',
      steps: [
        'فشل مزوّد قابل للتأجيل مع استيفاء شروط الأهلية',
        'تخزين مهمة محدودة بلا مفتاح API أو بيانات PII',
        'تصريف ذري عبر POST /api/agent/queue/drain',
        'تكرار محدود وحالات معلنة: queued / processing / completed / failed',
      ],
      sourcePaths: [
        'src/lib/offlineQueue.ts',
        'src/app/api/agent/queue/drain/route.ts',
        'supabase/migrations/20261211000000_offline_queue.sql',
      ],
    },
    {
      id: 'operations',
      titleAr: 'النشر والمراقبة',
      steps: [
        'GitHub Actions: اختبارات وفحوص أمنية وبناء',
        'ملفات المستودع تعلن النشر على main؛ إعداد المشروع الحي وحماية بيئة Production خارج هذا الجرد',
        'Post-deploy verification يقيس هوية البناء وعقود الصحة',
        'GET /api/health حالة عامة؛ الفحوص العميقة محمية',
      ],
      sourcePaths: [
        '.github/workflows/ci.yml',
        '.github/workflows/deploy-production.yml',
        '.github/workflows/post-deploy-verify.yml',
        'vercel.json',
        'src/app/api/health/route.ts',
      ],
    },
  ],
  screens: [
    { path: '/', titleAr: 'مساحة العمل', summaryAr: 'المحادثة، الجلسات، الوكيل، مساحة الكود والمعاينة.', sourcePath: 'src/app/page.tsx' },
    { path: '/preview-tab', titleAr: 'المعاينة المعزولة', summaryAr: 'نقطة مضيفة لتسليم المعاينة ضمن سياق معزول.', sourcePath: 'src/app/preview-tab/page.tsx' },
    { path: '/system', titleAr: 'حالة الحراس', summaryAr: 'أدلة القياس والتقارير والمواد المرجعية.', sourcePath: 'src/app/system/page.tsx' },
    { path: '/system/map', titleAr: 'خريطة النظام', summaryAr: 'هذه الواجهة؛ تقرأ جرد النظام من GET /api/nexus.', sourcePath: 'src/app/system/map/page.tsx' },
    { path: '/learn', titleAr: 'فهرس التعلم', summaryAr: 'مدخل لمسارات التعلم الهندسية.', sourcePath: 'src/app/learn/page.tsx' },
    { path: '/learn/ai-history', titleAr: 'تاريخ الذكاء الاصطناعي', summaryAr: 'خط زمني تعليمي ومختبرات Python.', sourcePath: 'src/app/learn/ai-history/page.tsx' },
    { path: '/learn/ai-roadmap', titleAr: 'خارطة مهندس الذكاء الاصطناعي', summaryAr: 'من الرياضيات والبيانات إلى بناء ملف الأعمال.', sourcePath: 'src/app/learn/ai-roadmap/page.tsx' },
    { path: '/learn/elzero-journey', titleAr: 'رحلة الزيرو', summaryAr: 'مسار تعلم ودروس مرتبطة بمختبرات.', sourcePath: 'src/app/learn/elzero-journey/page.tsx' },
    { path: '/learn/legend-laws', titleAr: 'قوانين أساطير البرمجة', summaryAr: 'فصول تعليمية وبوابات تحقق.', sourcePath: 'src/app/learn/legend-laws/page.tsx' },
    { path: '/learn/neural-network', titleAr: 'داخل الشبكة العصبية', summaryAr: 'فصول تعليمية ومختبرات Python.', sourcePath: 'src/app/learn/neural-network/page.tsx' },
    { path: '/learn/right-tool', titleAr: 'الأداة المناسبة', summaryAr: 'اختيار الأدوات وحدودها وتكلفتها.', sourcePath: 'src/app/learn/right-tool/page.tsx' },
    { path: '/legends', titleAr: 'مرآة العظماء', summaryAr: 'ادعاءات المصدر ودروس هندسية بمرساة ملف.', sourcePath: 'src/app/legends/page.tsx' },
    { path: '/manus-tour', titleAr: 'جولة Manus', summaryAr: 'عرض واجهة مرجعي وملف PDF.', sourcePath: 'src/app/manus-tour/page.tsx' },
    { path: '/quran', titleAr: 'فهرس القرآن', summaryAr: 'فهرسة وروابط مرجعية، لا نصوص آيات أو تفسير.', sourcePath: 'src/app/quran/page.tsx' },
    { path: '/tools/diff', titleAr: 'مقارنة النصوص', summaryAr: 'أداة فرق محلية.', sourcePath: 'src/app/tools/diff/page.tsx' },
  ],
  featureGroups: [
    {
      id: 'assistant',
      titleAr: 'الوكيل والمجلس',
      summaryAr: 'محادثة وطرق تنفيذ متعددة، توجيه نماذج، أدوات محدودة، وبوابة تحقق قبل اعتماد الملفات.',
      sourcePaths: [
        'src/app/api/agent/route.ts',
        'src/lib/agentEngine.ts',
        'src/lib/adaptiveRouter.ts',
        'src/lib/models.ts',
        'src/lib/council.ts',
        'src/lib/toolGuard.ts',
        'src/components/AgentChatPanel.tsx',
        'src/components/CouncilPanel.tsx',
      ],
    },
    {
      id: 'workspace',
      titleAr: 'مساحة العمل والمعاينة',
      summaryAr: 'ملفات الجلسة، المعاينة، الفروقات، اقتراحات التعديل، الحزم والتنزيل.',
      sourcePaths: [
        'src/app/page.tsx',
        'src/components/WorkspaceStudio.tsx',
        'src/components/SandboxesView.tsx',
        'src/lib/workspace.ts',
        'src/lib/previewBundle.ts',
        'src/lib/patchProposal.ts',
        'src/lib/diffEngine.ts',
        'src/lib/zipExport.ts',
      ],
    },
    {
      id: 'auth-security',
      titleAr: 'الهوية والأمان',
      summaryAr: 'مصادقة Supabase، MFA، CSRF، حدود المعدل، تنقية PII، وحماية المعاينة والطلبات الخارجية.',
      sourcePaths: [
        'src/proxy.ts',
        'src/lib/requireAuth.ts',
        'src/lib/supabaseAuth.ts',
        'src/lib/mfaPolicy.ts',
        'src/lib/csrfGuard.ts',
        'src/lib/rateLimit.ts',
        'src/lib/piiGuard.ts',
        'src/lib/ssrfGuard.ts',
        'src/lib/bodyGuard.ts',
      ],
    },
    {
      id: 'persistence',
      titleAr: 'التخزين والذاكرة والطابور',
      summaryAr: 'حفظ محلي، مزامنة جلسات، ذاكرة دلالية لكل مستخدم، أعمال مؤجلة، وحذف مضبوط.',
      sourcePaths: [
        'src/lib/storage.ts',
        'src/lib/cloudSync.ts',
        'src/lib/offlineQueue.ts',
        'src/lib/responseCache.ts',
        'src/lib/semanticMemory.ts',
        'src/lib/purgeControl.ts',
        'src/app/api/supabase/route.ts',
      ],
    },
    {
      id: 'connectors',
      titleAr: 'الموصلات',
      summaryAr: 'OAuth وتخزين مشفر، مع موصلات GitHub وGoogle Drive وWorkspace وLinear وNotion وDropbox.',
      sourcePaths: [
        'src/components/ConnectorsModal.tsx',
        'src/lib/connectorAuth.ts',
        'src/lib/tokenEncryption.ts',
        'src/lib/userConnectorsStore.ts',
        'src/lib/googleDriveConnector.ts',
        'src/lib/googleWorkspaceConnector.ts',
        'src/lib/notionConnector.ts',
        'src/lib/connectors/github.ts',
        'src/lib/connectors/linear.ts',
        'src/lib/connectors/dropbox.ts',
      ],
    },
    {
      id: 'arabic-learning',
      titleAr: 'المعالجة العربية والتعلم',
      summaryAr: 'خلايا عربية حتمية مستقلة، ومسارات محتوى موثّقة مرتبطة بمختبرات تعليمية.',
      sourcePaths: [
        'src/lib/cells/README.md',
        'src/lib/cells/arabicNormalizer.ts',
        'src/lib/cells/intent.ts',
        'src/lib/cells/numbers.ts',
        'src/lib/learningCore.ts',
        'src/data/aiHistory.json',
        'src/data/aiRoadmap.json',
        'src/data/neuralNetwork.json',
      ],
    },
    {
      id: 'governance',
      titleAr: 'الأدلة والحوكمة والتشغيل',
      summaryAr: 'CI وCodeQL والتحقق بعد النشر ومراجعات الأدلة والبوابات القابلة لإعادة التشغيل.',
      sourcePaths: [
        '.github/workflows/ci.yml',
        '.github/workflows/codeql.yml',
        '.github/workflows/post-deploy-verify.yml',
        'tools/precommit.mjs',
        'tools/nexus_map.py',
        'tools/nexus_check.py',
        'docs/compliance/README.md',
        'docs/evidence/hikmah.json',
      ],
    },
  ],
  apiGroups: [
    {
      id: 'identity',
      titleAr: 'الهوية والجلسات',
      summaryAr: 'بدء الجلسة والتحقق منها وإنهاؤها وإكمال OAuth وعمليات MFA.',
      routes: [
        apiRoute('/api/auth/callback', ['GET'], 'public-auth-flow', 'إكمال callback والتحقق من حالة OAuth.'),
        apiRoute('/api/auth/mfa', ['GET', 'POST'], 'signed-in', 'حالة MFA وعمليات العامل الثاني للمستخدم الموثق.'),
        apiRoute('/api/auth/oauth', ['GET'], 'public-auth-flow', 'بدء تدفق OAuth مع قيود الحالة.'),
        apiRoute('/api/auth/session', ['GET'], 'public-auth-flow', 'قراءة حالة جلسة المتصفح دون إرجاع أسرار المصادقة.'),
        apiRoute('/api/auth/signin', ['POST'], 'public-auth-flow', 'تسجيل دخول مضبوط بحدود الطلب.'),
        apiRoute('/api/auth/signout', ['POST'], 'public-auth-flow', 'إنهاء الجلسة ومسح كوكيز المصادقة.'),
        apiRoute('/api/auth/signup', ['POST'], 'public-auth-flow', 'إنشاء حساب وفق إعدادات Supabase Auth.'),
      ],
    },
    {
      id: 'agent',
      titleAr: 'الوكيل والمهام',
      summaryAr: 'تنفيذ تفاعل الوكيل وتصريف المهام المؤجلة.',
      routes: [
        apiRoute('/api/agent', ['POST'], 'signed-in', 'تنفيذ طلب وكيل bounded وإرجاع بث أو نتيجة JSON.'),
        apiRoute('/api/agent/queue/drain', ['POST'], 'cron-or-signed-in', 'تصريف مهام مؤجلة؛ السر المجدول أو مستخدم موثق بنطاق مهامه.'),
      ],
    },
    {
      id: 'connectors',
      titleAr: 'الموصلات وOAuth',
      summaryAr: 'كل عمليات المستخدم على الموصلات تتطلب هوية موثقة؛ النطاقات الفعلية تتبع موافقة المزود.',
      routes: [
        apiRoute('/api/connectors/dropbox/account', ['GET'], 'signed-in', 'قراءة هوية حساب Dropbox المربوط.'),
        apiRoute('/api/connectors/dropbox/callback', ['GET'], 'signed-in', 'إكمال OAuth لـDropbox بعد التحقق من state.'),
        apiRoute('/api/connectors/dropbox/connect', ['GET'], 'signed-in', 'بدء OAuth لـDropbox.'),
        apiRoute('/api/connectors/dropbox/disconnect', ['POST'], 'signed-in', 'فصل Dropbox وإزالة الاعتماد المخزن.'),
        apiRoute('/api/connectors/dropbox/status', ['GET'], 'signed-in', 'حالة ربط Dropbox للمستخدم الحالي.'),
        apiRoute('/api/connectors/github/callback', ['GET'], 'signed-in', 'إكمال OAuth لـGitHub بعد التحقق من state.'),
        apiRoute('/api/connectors/github/connect', ['GET'], 'signed-in', 'بدء OAuth لـGitHub.'),
        apiRoute('/api/connectors/github/disconnect', ['POST'], 'signed-in', 'فصل GitHub وإزالة الاعتماد المخزن.'),
        apiRoute('/api/connectors/github/status', ['GET'], 'signed-in', 'حالة ربط GitHub للمستخدم الحالي.'),
        apiRoute('/api/connectors/google-drive/callback', ['GET'], 'signed-in', 'إكمال OAuth لـGoogle Drive.'),
        apiRoute('/api/connectors/google-drive/connect', ['GET'], 'signed-in', 'بدء OAuth لـGoogle Drive.'),
        apiRoute('/api/connectors/google-drive', ['GET', 'POST'], 'signed-in', 'حالة Drive ومزامنة ملف المشروع بطلب مستخدم.'),
        apiRoute('/api/connectors/google-drive/status', ['GET'], 'signed-in', 'حالة ربط Google Drive للمستخدم الحالي.'),
        apiRoute('/api/connectors/google-workspace', ['GET', 'POST'], 'signed-in', 'قراءة خدمات Google Workspace وإنشاء مسودة Gmail فقط.'),
        apiRoute('/api/connectors/linear/callback', ['GET'], 'signed-in', 'إكمال OAuth لـLinear.'),
        apiRoute('/api/connectors/linear/connect', ['GET'], 'signed-in', 'بدء OAuth لـLinear.'),
        apiRoute('/api/connectors/linear/disconnect', ['POST'], 'signed-in', 'فصل Linear وإزالة الاعتماد المخزن.'),
        apiRoute('/api/connectors/linear/issues', ['GET'], 'signed-in', 'قراءة قضايا Linear المصرح بها للمستخدم.'),
        apiRoute('/api/connectors/linear/status', ['GET'], 'signed-in', 'حالة ربط Linear للمستخدم الحالي.'),
        apiRoute('/api/connectors/notion/callback', ['GET'], 'signed-in', 'إكمال OAuth لـNotion.'),
        apiRoute('/api/connectors/notion/connect', ['GET'], 'signed-in', 'بدء OAuth لـNotion.'),
        apiRoute('/api/connectors/notion/disconnect', ['POST'], 'signed-in', 'فصل Notion وإزالة الاعتماد المخزن.'),
        apiRoute('/api/connectors/notion/status', ['GET'], 'signed-in', 'حالة ربط Notion للمستخدم الحالي.'),
      ],
    },
    {
      id: 'workspace-data',
      titleAr: 'الجلسات والبيانات',
      summaryAr: 'قراءة/مزامنة الجلسات السحابية، والاستعراض ثم تأكيد الحذف.',
      routes: [
        apiRoute('/api/supabase', ['GET', 'POST'], 'signed-in', 'قراءة أو مزامنة جلسات المستخدم عبر بوابة الخادم.'),
        apiRoute('/api/supabase/purge', ['GET', 'POST'], 'signed-in', 'GET يعرض حالة تفعيل واجهة الحذف فقط؛ POST يعاين ثم ينفذ حذفًا مضبوطًا بخطوتين ورمز تأكيد.', { GET: 'public-status', POST: 'signed-in' }),
      ],
    },
    {
      id: 'workspace-activity',
      titleAr: 'المستودع والتصنيف',
      summaryAr: 'قراءة بيانات GitHub وعرض ترتيب أصوات Battle الموقعة.',
      routes: [
        apiRoute('/api/github', ['GET'], 'signed-in', 'قراءة معلومات مستودع GitHub ضمن حدود الطلب.'),
        apiRoute('/api/leaderboard', ['GET'], 'signed-in', 'قراءة ترتيب التصويتات التي تحمل إيصال Battle صالحًا.'),
      ],
    },
    {
      id: 'admin',
      titleAr: 'الإدارة واستحقاقات الحسابات',
      summaryAr: 'مسارات إدارية تتطلب مصادقة هوية وقائمة المدراء وتُربط بعقود الاستحقاقات المحلية.',
      routes: [
        apiRoute('/api/admin/entitlements', ['GET', 'POST'], 'signed-in-admin-sensitive', 'قراءة استحقاق حساب أو تحديثه ذرّيًا بقفل معاملاتي وفحص نسخة للمدير المصرّح.'),
      ],
    },
    {
      id: 'pcp',
      titleAr: 'روابط وكيل PCP',
      summaryAr: 'إدارة المنح بجلسة المالك، ومدخل الوكيل بفحص بصمة الرابط وحده؛ نوع وصول جديد معلن بالاسم في مصفوفة الوصول لا بصمت.',
      routes: [
        apiRoute('/api/pcp/grants', ['GET', 'POST'], 'signed-in', 'إصدار وقراءة قائمة وإلغاء منح PCP للمالك الموثق؛ الرابط الخام مرة واحدة عند الإصدار.'),
        apiRoute('/api/pcp/0.5/[cap]/[...path]', ['GET'], 'capability-link', 'مدخل وكيل PCP: الصفحة الأولى وHELP/NEXT وعمليات قراءة مقيّدة بوحدات المنح؛ بلا جلسة وبفحص بصمةٍ صريح.'),
      ],
    },
    {
      id: 'operations',
      titleAr: 'الصحة والخريطة والنشر',
      summaryAr: 'نقاط صحة وتشخيص وإجابة هوية النظام وعقود الإدارة والنشر.',
      routes: [
        apiRoute('/api/diagnostics', ['GET'], 'signed-in', 'قراءة تشخيصات تشغيلية محدودة للمستخدم.'),
        apiRoute('/api/health', ['GET'], 'public-health-admin-deep', 'فحص عام مختصر؛ ?deep=true يتطلب مستخدمًا مسؤولًا.'),
        apiRoute('/api/health/subsystems', ['GET'], 'cron-or-admin', 'تقرير الأنظمة الفرعية للسر المجدول أو المسؤول.'),
        apiRoute('/api/nexus', ['GET'], 'signed-in', 'خريطة النظام وملفات المستودع؛ حد 60 طلبًا/دقيقة وno-store.'),
        apiRoute('/api/vercel', ['POST'], 'signed-in-admin-sensitive', 'حالة/إجراءات Vercel؛ النشر الإنتاجي يتطلب صلاحية وموافقة.'),
      ],
    },
  ],
  database: {
    sourceAr:
      'هذا جرد لما تعرّفه سلسلة الترحيلات المحلية، بما فيه الجداول/العروض/الدوال المشروطة بامتداد. لا يثبت أن الترحيلات طُبّقت أو أن الصلاحيات الفعلية في مشروع إنتاج تطابقها.',
    tables: [
      { name: 'agent_sessions', purposeAr: 'بيانات الجلسة ونموذجها ومالكها؛ user_id للمستخدم الموثق أو owner_token للتوافق القديم.', sourcePath: 'supabase/migrations/20261203000000_init_schema.sql' },
      { name: 'agent_messages', purposeAr: 'رسائل الجلسة، وبيانات التفكير/الأدوات ونتائج Battle.', sourcePath: 'supabase/migrations/20261203000000_init_schema.sql' },
      { name: 'workspace_files', purposeAr: 'ملفات مساحة العمل المرتبطة بالجلسة، فريدة حسب المسار داخلها.', sourcePath: 'supabase/migrations/20261203000000_init_schema.sql' },
      { name: 'user_connectors', purposeAr: 'اعتمادات OAuth مشفرة ومحددة بمستخدم ومزود.', sourcePath: 'supabase/migrations/20261206000000_user_connectors.sql' },
      { name: 'session_op_idempotency', purposeAr: 'نتيجة عملية claim بمفتاح تكرار معزول لكل مستخدم.', sourcePath: 'supabase/migrations/20261207000000_claim_idempotency.sql' },
      { name: 'response_cache', purposeAr: 'ذاكرة استجابة دلالية لكل مستخدم؛ لا تُنشأ إلا عند توفر pgvector.', sourcePath: 'supabase/migrations/20261210000000_response_cache.sql', requiresExtension: 'vector' },
      { name: 'offline_agent_queue', purposeAr: 'مهام وكيل مؤجلة، بمالك ومفتاح تكرار وحد محاولات.', sourcePath: 'supabase/migrations/20261211000000_offline_queue.sql' },
      { name: 'semantic_probe_samples', purposeAr: 'قياسات رقمية وبصمات فقط؛ لا نصوص طلب ولا user_id.', sourcePath: 'supabase/migrations/20261212000000_semantic_probe_samples.sql' },
      { name: 'drive_file_index', purposeAr: 'فهرس دلالي لملفات مجلد عمل Drive لكل مستخدم (اسم ومقتطف مموّه وتضمين)؛ لا تُنشأ إلا عند توفر pgvector، والترحيل لم يُطبَّق حيًا بعد.', sourcePath: 'supabase/migrations/20261217000000_drive_file_index.sql', requiresExtension: 'vector' },
      { name: 'purge_tombstones', purposeAr: 'تذكرة دائمة لكل (user_id, session_id) بعد حذف المحتوى؛ تُستعمل مع قفل advisory مشترك لرفض إعادة إنشاء الجلسة/البيانات عبر sync_owned_session. لا تحتوي نص المحتوى، ويُحفظ صف واحد لكل مستخدم/جلسة حتى بعد حذف بيانات المحتوى.', sourcePath: 'supabase/migrations/20261229000000_purge_retention_tombstone.sql' },
      { name: 'account_entitlements', purposeAr: 'استحقاق خطة وحالة كل حساب بإصدار تصاعدي؛ RLS بلا سياسات وصول صفوف مباشر وكتابة عبر دالة مدير خدمية فقط؛ قِيس وجودها وتطبيقها على الإنتاج `fjvwinhmqrgpegcpkwwb` بقياس المالك من SQL Editor يوم 2026-12-26: الترحيلات الثلاثة مسجّلة (`migrations_registered=3`) والكائنات الأربعة ظاهرة و`policies=0` و`anon_can_exec=false` و`auth_can_read=false`؛ و`quota_policy` بلا صفّ ⇒ البذر خامل والفشل المغلق P0011 قائم.', sourcePath: 'supabase/migrations/20261221000000_account_entitlements.sql' },
      { name: 'workspace_quotas', purposeAr: 'سقف تراكمي غير دوري لكل حساب بعدّاد consumed_units وبحد quota_limit مع FK مباشر إلى auth.users مستقل عن account_entitlements؛ RLS بلا سياسات ومنح service_role فقط بلا DELETE؛ الترحيل 22 طُبّق على الإنتاج fjvwinhmqrgpegcpkwwb بحسب قياس المالك في SQL Editor يوم 2026-12-22 ولم يُطبَّق على اللقطة yqzh.', sourcePath: 'supabase/migrations/20261222000000_workspace_quotas.sql' },
      { name: 'workspace_quota_reservations', purposeAr: 'دفتر حجوزات الحصص بمفتاح تكرار request_id وحالة أحادية الاتجاه consumed←released مع released_at متسق إلزامًا؛ RLS بلا سياسات ومنح service_role فقط بلا DELETE؛ الترحيل محلي لم يُطبَّق حيًا بعد.', sourcePath: 'supabase/migrations/20261224000000_workspace_quota_reservations.sql' },
      { name: 'quota_policy', purposeAr: 'سياسة سقف واحدة للمالك: صفّ واحد بـid منطقي مثبَّت على true وdefault_limit الذي يُبذر به كل حساب جديد عند أول استخدام؛ لا سقف مضمَّن في الكود ولا في الترحيل، فالإشعال بدون صفّ سياسة يبقي الفشل المغلق P0011 كما هو؛ RLS بلا سياسات ومنح service_role قراءةً وإدراجًا وتحديثًا بلا DELETE؛ قِيس وجودها وتطبيقها على الإنتاج `fjvwinhmqrgpegcpkwwb` بقياس المالك من SQL Editor يوم 2026-12-26: الترحيلات الثلاثة مسجّلة (`migrations_registered=3`) والكائنات الأربعة ظاهرة و`policies=0` و`anon_can_exec=false` و`auth_can_read=false`؛ و`quota_policy` بلا صفّ ⇒ البذر خامل والفشل المغلق P0011 قائم.', sourcePath: 'supabase/migrations/20261226000000_workspace_quota_provisioning.sql' },
    ],
    views: [
      {
        name: 'semantic_probe_daily',
        purposeAr: 'مؤشرات مجمعة لآخر 24 ساعة وقرار الإنذار الثلاثي؛ صلاحيات القراءة تُضبط صراحةً في ترحيل لاحق.',
        sourcePath: 'supabase/migrations/20261212000000_semantic_probe_samples.sql',
        permissionsSourcePath: 'supabase/migrations/20261216000000_semantic_probe_daily_permissions.sql',
        accessAr: 'SELECT لـservice_role فقط؛ سُحبت صلاحيات PUBLIC وanon وauthenticated. هذا دليل محلي من كتالوج الاختبار، لا إثبات لصلاحيات إنتاج.',
      },
    ],
    relationships: [
      { from: 'auth.users.id', to: 'agent_sessions.user_id', onDelete: 'CASCADE', relationType: 'foreign-key', sourcePath: 'supabase/migrations/20261203145012_harden_rls_and_owner_token.sql' },
      { from: 'auth.users.id', to: 'user_connectors.user_id', onDelete: 'CASCADE', relationType: 'foreign-key', sourcePath: 'supabase/migrations/20261206000000_user_connectors.sql' },
      { from: 'auth.users.id', to: 'session_op_idempotency.user_id', onDelete: 'CASCADE', relationType: 'foreign-key', sourcePath: 'supabase/migrations/20261207000000_claim_idempotency.sql' },
      { from: 'auth.users.id', to: 'response_cache.user_id', onDelete: 'purge_user_data', relationType: 'application-scope', sourcePath: 'supabase/migrations/20261210000000_response_cache.sql' },
      { from: 'auth.users.id', to: 'drive_file_index.user_id', onDelete: 'purge_user_data', relationType: 'application-scope', sourcePath: 'supabase/migrations/20261217000000_drive_file_index.sql' },
      { from: 'auth.users.id', to: 'offline_agent_queue.user_id', onDelete: 'CASCADE / purge RPC', relationType: 'foreign-key', sourcePath: 'supabase/migrations/20261211000000_offline_queue.sql' },
      { from: 'auth.users.id', to: 'purge_tombstones.user_id', onDelete: 'CASCADE (full-account deletion only)', relationType: 'foreign-key', sourcePath: 'supabase/migrations/20261229000000_purge_retention_tombstone.sql' },
      { from: 'auth.users.id', to: 'account_entitlements.user_id', onDelete: 'CASCADE', relationType: 'foreign-key', sourcePath: 'supabase/migrations/20261221000000_account_entitlements.sql' },
      { from: 'auth.users.id', to: 'workspace_quotas.user_id', onDelete: 'CASCADE', relationType: 'foreign-key', sourcePath: 'supabase/migrations/20261222000000_workspace_quotas.sql' },
      { from: 'auth.users.id', to: 'workspace_quota_reservations.user_id', onDelete: 'CASCADE', relationType: 'foreign-key', sourcePath: 'supabase/migrations/20261224000000_workspace_quota_reservations.sql' },
      { from: 'agent_sessions.id', to: 'agent_messages.session_id', onDelete: 'CASCADE', relationType: 'foreign-key', sourcePath: 'supabase/migrations/20261203000000_init_schema.sql' },
      { from: 'agent_sessions.id', to: 'workspace_files.session_id', onDelete: 'CASCADE', relationType: 'foreign-key', sourcePath: 'supabase/migrations/20261203000000_init_schema.sql' },
    ],
    functions: [
      { name: 'sync_owned_session', purposeAr: 'مزامنة/استحواذ ذري للجلسة والتحقق من الملكية؛ يتخذ قفل advisory لكل مستخدم/جلسة ويرفض الصفوف المقيدة بتذكرة حذف عبر sync-owned-session purged.', sourcePath: 'supabase/migrations/20261229000000_purge_retention_tombstone.sql' },
      { name: 'purge_expired_data', purposeAr: 'حذف دوري وفق سياسة الاحتفاظ لكل جداول المحتوى المعلنة، مع إنشاء تذكرات الجلسات المحذوفة.', sourcePath: 'supabase/migrations/20261229000000_purge_retention_tombstone.sql' },
      { name: 'purge_owner_data', purposeAr: 'حذف بيانات مساحة المالك.', sourcePath: 'supabase/migrations/20261208000000_retention.sql' },
      { name: 'purge_user_data', purposeAr: 'حذف بيانات المستخدم والصفوف المرتبطة حسب دوال الترحيل، مع جرد coverage شامل في المعاينة والتنفيذ والدورية.', sourcePath: 'supabase/migrations/20261229000000_purge_retention_tombstone.sql' },
      { name: 'match_response_cache', purposeAr: 'بحث دلالي مقيّد بمستخدم وعتبة تشابه؛ لا تُنشأ إلا عند توفر pgvector.', sourcePath: 'supabase/migrations/20261210000000_response_cache.sql', requiresExtension: 'vector' },
      { name: 'match_drive_files', purposeAr: 'بحث دلالي في فهرس ملفات Drive مقيّد بمستخدم وعتبة تشابه؛ لا تُنشأ إلا عند توفر pgvector.', sourcePath: 'supabase/migrations/20261217000000_drive_file_index.sql', requiresExtension: 'vector' },
      { name: 'claim_offline_jobs', purposeAr: 'سحب ذري لمهام مؤهلة من الطابور.', sourcePath: 'supabase/migrations/20261211000000_offline_queue.sql' },
      { name: 'requeue_stale_offline_jobs', purposeAr: 'إعادة معالجة المهام التي علق تنفيذها.', sourcePath: 'supabase/migrations/20261211000000_offline_queue.sql' },
      { name: 'semantic_probe_rows_today', purposeAr: 'عدد يومي مجمّع لعينات القياس.', sourcePath: 'supabase/migrations/20261212000000_semantic_probe_samples.sql' },
      { name: 'purge_semantic_probe_samples', purposeAr: 'حذف عينات القياس بعد مدة الاحتفاظ.', sourcePath: 'supabase/migrations/20261212000000_semantic_probe_samples.sql' },
      { name: 'preview_user_data', purposeAr: 'معاينة عدد/نطاق بيانات قبل الحذف مع coverage شامل وجداول الحساب المحفوظة.', sourcePath: 'supabase/migrations/20261229000000_purge_retention_tombstone.sql' },
      { name: 'execute_previewed_purge', purposeAr: 'تنفيذ حذف مرتبط بمعاينة ورمز تأكيد تحت الأقفال والفحص الدلالي.', sourcePath: 'supabase/migrations/20261229000000_purge_retention_tombstone.sql' },
      { name: 'ensure_personal_workspace', purposeAr: 'تجهيز مساحة شخصية للمستخدم وفق عقد التفعيل.', sourcePath: 'supabase/migrations/20261215000000_personal_workspace.sql' },
      { name: 'admin_set_account_entitlement', purposeAr: 'تحديث استحقاق الحساب ذرّيًا تحت قفل pg_advisory_xact_lock مع فحص النسخة المتوقعة ومنح لـservice_role وحده؛ الترحيل محلي لم يُطبَّق حيًا بعد.', sourcePath: 'supabase/migrations/20261221000000_account_entitlements.sql' },
      { name: 'consume_workspace_quota', purposeAr: 'خصم تراكمي ذرّي من سقف الحصة تحت قفل pg_advisory_xact_lock بفشل P0010 عند تجاوز الحصة وP0011 عند غياب صف الحصة و22023 للمدخل الفاسد؛ بلا دورات إعادة ضبط في شريحة 2A — عقد الاسترداد أُضيف لاحقًا في ترحيلة G4 عبر reserve/release — وEXECUTE لـservice_role وحده.', sourcePath: 'supabase/migrations/20261222000000_workspace_quotas.sql' },
      { name: 'reserve_workspace_quota', purposeAr: 'حجز وحدات حصة بمفتاح request_id تحت قفل advisory الحساب نفسه في consume؛ إعادة المفتاح بالمعاملات نفسها لا تخصم ثانية (reservation_replayed=true) وبمعاملات مختلفة P0013 وبمفتاح محرر P0014 وبما فوق السقف P0010؛ EXECUTE لـservice_role وحده؛ الترحيل محلي لم يُطبَّق حيًا بعد.', sourcePath: 'supabase/migrations/20261224000000_workspace_quota_reservations.sql' },
      { name: 'release_workspace_quota', purposeAr: 'استرداد حجز واحد بدقة مرة واحدة تحت القفل نفسه؛ التحرير الثاني no-op آمن (quota_released=false) والمفتاح المجهول P0012 لا يمنح رصيدًا أبدًا ولا يُنشئ ائتمانًا؛ EXECUTE لـservice_role وحده؛ الترحيل محلي لم يُطبَّق حيًا بعد.', sourcePath: 'supabase/migrations/20261224000000_workspace_quota_reservations.sql' },
      { name: 'ensure_workspace_quota', purposeAr: 'بذر صفّ حصة عند أول استخدام بسقف quota_policy: insert .. on conflict do nothing فلا يُمَسّ صفّ قائم ولا يُصفَّر consumed_units، ويُعيد السقف المخزَّن فعلًا؛ بلا صفّ سياسة P0011، وبمعرّف فارغ 22023، وبمعرّف ليس مستخدمًا 23503؛ security invoker بـsearch_path مثبَّت وEXECUTE لـservice_role وحده فلا يمنح مستخدمٌ نفسَه حصة؛ قِيس وجودها وتطبيقها على الإنتاج `fjvwinhmqrgpegcpkwwb` بقياس المالك من SQL Editor يوم 2026-12-26: الترحيلات الثلاثة مسجّلة (`migrations_registered=3`) والكائنات الأربعة ظاهرة و`policies=0` و`anon_can_exec=false` و`auth_can_read=false`؛ و`quota_policy` بلا صفّ ⇒ البذر خامل والفشل المغلق P0011 قائم.', sourcePath: 'supabase/migrations/20261226000000_workspace_quota_provisioning.sql' },
    ],
    guardAr:
      'RLS ومنح الجداول/الدوال تُفحص في قاعدة اختبار محلية بتطبيق الترحيلات. حالة PostgreSQL الحية للإنتاج تبقى Unknown إلى أن يُرفق ناتج استعلام catalog مؤرخ من المشروع الصحيح.',
  },
  integrations: [
    {
      id: 'supabase',
      titleAr: 'Supabase',
      category: 'هوية وبيانات',
      roleAr: 'Auth للتحقق من المستخدم، وPostgres/PostgREST وRPC للمزامنة والبيانات.',
      limitAr: 'بوابة الخادم هي مسار الكتابة؛ RLS وقيود الملكية تمنع وصول العميل المباشر.',
      sourcePaths: ['src/lib/requireAuth.ts', 'src/lib/supabaseServiceEnv.ts', 'src/app/api/supabase/route.ts'],
    },
    {
      id: 'upstash',
      titleAr: 'Upstash Redis',
      category: 'بنية تشغيلية',
      roleAr: 'حدود معدل موزعة ومفاتيح TTL لبعض مسارات التحكم.',
      limitAr: 'إذا لم يتوفر Redis يُعلن النظام backend بديلًا داخل الذاكرة؛ لا يُدّعى أنه موزع.',
      sourcePaths: ['src/lib/redis.ts', 'src/lib/rateLimit.ts', 'src/lib/deployConsent.ts'],
    },
    {
      id: 'llm',
      titleAr: 'مزودو النماذج',
      category: 'ذكاء اصطناعي',
      roleAr: 'OpenAI وGoogle Gemini وOpenRouter (ومن خلاله Anthropic) مع توجيه ونقل SSE.',
      limitAr: 'المفاتيح اختيارية وسرية على الخادم؛ المحرك المدمج fallback معلن وليس استدعاء نموذج حي.',
      sourcePaths: ['src/lib/models.ts', 'src/lib/llmTransport.ts', 'src/lib/agentEngine.ts'],
    },
    {
      id: 'google-workspace',
      titleAr: 'Google Drive وWorkspace',
      category: 'موصلات المستخدم',
      roleAr: 'Drive لملفات التطبيق/النسخ المعلنة؛ Gmail وCalendar وDocs وSheets وSlides بحسب النطاق الموافق عليه.',
      limitAr: 'Gmail يقرأ وينشئ مسودات بلا إرسال داخل التطبيق؛ Calendar/Docs/Sheets/Slides للقراءة فقط.',
      sourcePaths: ['src/lib/googleDriveConnector.ts', 'src/lib/googleWorkspaceConnector.ts', 'src/app/api/connectors/google-workspace/route.ts'],
    },
    {
      id: 'github',
      titleAr: 'GitHub',
      category: 'موصلات وتشغيل',
      roleAr: 'ربط OAuth للمستخدم، وقراءات المستودع/التشخيص، ومصدر GitHub Actions.',
      limitAr: 'العمليات المعروضة في جرد الموصل لا تعني صلاحية كتابة عامة على المستودع.',
      sourcePaths: ['src/lib/connectors/github.ts', 'src/app/api/github/route.ts', '.github/workflows/ci.yml'],
    },
    {
      id: 'notion',
      titleAr: 'Notion',
      category: 'موصلات المستخدم',
      roleAr: 'OAuth وحالة الاتصال واستدعاءات Notion من جهة الخادم.',
      limitAr: 'تعتمد الإتاحة على ضبط OAuth وموافقة الحساب؛ لا يُستنتج الاتصال من وجود الكود.',
      sourcePaths: ['src/lib/notionConnector.ts', 'src/app/api/connectors/notion/connect/route.ts', 'src/app/api/connectors/notion/callback/route.ts'],
    },
    {
      id: 'linear',
      titleAr: 'Linear',
      category: 'موصلات المستخدم',
      roleAr: 'OAuth وقراءة القضايا المصرح بها للمستخدم.',
      limitAr: 'النتائج محمية بهوية المستخدم وتكوين الموصل.',
      sourcePaths: ['src/lib/connectors/linear.ts', 'src/app/api/connectors/linear/issues/route.ts', 'src/app/api/connectors/linear/connect/route.ts'],
    },
    {
      id: 'dropbox',
      titleAr: 'Dropbox',
      category: 'موصلات المستخدم',
      roleAr: 'OAuth وقراءة هوية الحساب وفق النطاق المعلن.',
      limitAr: 'وجود Connector لا يعني صلاحيات ملفات؛ النطاق الحالي محدود بهوية الحساب.',
      sourcePaths: ['src/lib/connectors/dropbox.ts', 'src/app/api/connectors/dropbox/account/route.ts', 'src/app/api/connectors/dropbox/connect/route.ts'],
    },
    {
      id: 'vercel',
      titleAr: 'Vercel',
      category: 'استضافة ونشر',
      roleAr: 'استضافة Next.js، صحة البناء، وعمليات API إدارية ذات موافقة.',
      limitAr: 'النشر الإنتاجي مقيد بالتفويض والموافقة؛ إعداد الفرع المعلن يركز على main.',
      sourcePaths: ['src/lib/vercelStatus.ts', 'src/app/api/vercel/route.ts', 'vercel.json'],
    },
    {
      id: 'github-actions',
      titleAr: 'GitHub Actions',
      category: 'CI وعمليات',
      roleAr: 'اختبارات وفحوص أمنية ونشر متحقق ومراقبة/تصريف مجدول.',
      limitAr: 'حالة workflow في المستودع تصف العقد؛ لا تثبت آخر تشغيل حي.',
      sourcePaths: ['.github/workflows/ci.yml', '.github/workflows/codeql.yml', '.github/workflows/sentinel.yml'],
    },
  ],
  securityControls: [
    { id: 'auth', titleAr: 'التحقق من الهوية', summaryAr: 'المسارات الخاصة تتحقق من Supabase Auth؛ المصادقة تفشل مغلقًا عند غياب الإعداد.', sourcePaths: ['src/lib/requireAuth.ts', 'src/lib/supabaseAuth.ts'] },
    { id: 'mfa', titleAr: 'MFA', summaryAr: 'سياسة AAL2 وخيارات عامل ثانٍ في مسارات محمية بحسب الإعداد.', sourcePaths: ['src/lib/mfaPolicy.ts', 'src/app/api/auth/mfa/route.ts'] },
    { id: 'limits', titleAr: 'الحدود والحجم', summaryAr: 'حدود معدل للمستخدم، حدود جسم الطلب، وسقوف للملفات والسياق.', sourcePaths: ['src/lib/rateLimit.ts', 'src/lib/bodyGuard.ts', 'src/app/api/agent/route.ts'] },
    { id: 'csrf', titleAr: 'CSRF وملكية المصدر', summaryAr: 'فحوص أصل/كوكي قبل عمليات الكتابة الحساسة.', sourcePaths: ['src/lib/csrfGuard.ts', 'src/app/api/vercel/route.ts'] },
    { id: 'pii', titleAr: 'حماية البيانات الشخصية', summaryAr: 'إخفاء PII محليًا قبل استدعاء نموذج خارجي وإعادة بنائها في الرد عند الحاجة.', sourcePaths: ['src/lib/piiGuard.ts', 'src/app/api/agent/route.ts'] },
    { id: 'ssrf', titleAr: 'حماية الاتصالات الخارجية', summaryAr: 'فحص عناوين DNS وعناوين الشبكات الخاصة ورفض إعادة التوجيه في مسارات الاتصال.', sourcePaths: ['src/lib/ssrfGuard.ts', 'src/lib/llmTransport.ts'] },
    { id: 'preview', titleAr: 'عزل المعاينة', summaryAr: 'غلاف معاينة بسياسة CSP واتصال محدود؛ لا تتحول المعاينة إلى صلاحية للشبكة الداخلية.', sourcePaths: ['src/lib/previewBundle.ts', 'src/app/preview-tab/page.tsx', 'src/proxy.ts'] },
    { id: 'oauth-vault', titleAr: 'خزنة OAuth', summaryAr: 'PKCE وتشفير رموز المستخدم قبل التخزين وفصل الاعتماد عند الفصل.', sourcePaths: ['src/lib/connectorAuth.ts', 'src/lib/tokenEncryption.ts', 'src/lib/userConnectorsStore.ts'] },
  ],
  operations: [
    { id: 'ci', titleAr: 'التحقق قبل الدمج', summaryAr: 'Lint وTypeScript والاختبارات وبوابات Python/الامتثال والبناء.', sourcePaths: ['.github/workflows/ci.yml', 'tools/gate.mjs', 'tools/precommit.mjs'] },
    { id: 'deploy', titleAr: 'النشر الإنتاجي', summaryAr: 'GitHub Actions وVercel، مع تحقق بعد النشر وهوية مبنية من مصدر واحد.', sourcePaths: ['.github/workflows/deploy-production.yml', '.github/workflows/post-deploy-verify.yml', 'src/lib/buildIdentity.ts', 'vercel.json'] },
    { id: 'monitoring', titleAr: 'المراقبة', summaryAr: 'صحة عامة، فحوص عميقة للمسؤول، وتقرير أنظمة فرعية للـSentinel أو المسؤول.', sourcePaths: ['src/app/api/health/route.ts', 'src/app/api/health/subsystems/route.ts', 'src/app/api/diagnostics/route.ts', '.github/workflows/sentinel.yml'] },
    { id: 'maintenance', titleAr: 'الصيانة الدورية', summaryAr: 'احتفاظ، تصريف طابور، بوابات خريطة، وتدوير اعتمادات حسب المهام المعلنة.', sourcePaths: ['.github/workflows/queue-drain.yml', 'tools/nexus_map.py', 'tools/nexus_check.py', 'tools/rotateConnectorKeys.mjs'] },
  ],
  liveStatus: {
    healthPath: '/api/health',
    deepHealthPath: '/api/health?deep=true',
    subsystemPath: '/api/health/subsystems',
    noteAr:
      'هذه الروابط تقرأ الحالة الحية كلٌّ بصلاحياته؛ خريطة المعمارية نفسها لا تخمّن الإعداد أو الاتصال.',
  },
  boundaries: [
    'قائمة الملفات آتية من nexusMap.json، وتُبنى من الشجرة؛ لا يُرسل محتوى الملفات إلى واجهة الخريطة.',
    'كتالوج REST يطابق ملفات route.ts وطرقها باختبار؛ لا يحوّل وجود endpoint إلى API عام أو SLA.',
    'قائمة الجداول والدوال مستخرجة من الترحيلات المحلية؛ لا تثبت تطبيقها على قاعدة إنتاج محددة.',
    'حالة التكاملات الحية تحتاج نقطة صحة أو موافقة المستخدم؛ وجود التكامل في الخريطة لا يعني أنه موصول الآن.',
    'لا تُعرض مفاتيح أو رموز وصول أو محتويات جلسات أو ملفات المستخدم في هذا الجرد.',
  ],
} as const;

export type SystemArchitecture = typeof SYSTEM_ARCHITECTURE;

export const SYSTEM_API_ROUTES = SYSTEM_ARCHITECTURE.apiGroups.flatMap((group) =>
  group.routes.map((route) => ({
    ...route,
    groupId: group.id,
    groupTitleAr: group.titleAr,
  }))
);
