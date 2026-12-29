import {
  SYSTEM_ARCHITECTURE,
  type ArchitectureEvidenceClass,
  type ArchitectureEvidenceRecord,
} from '@/data/systemArchitecture';

type EvidenceSeed = {
  id: string;
  titleAr: string;
  categoryAr: string;
  sourcePaths: readonly string[];
  testPaths?: readonly string[];
  classification?: ArchitectureEvidenceClass;
  gapAr?: string;
};

type AnchoredItem = {
  id?: string;
  titleAr?: string;
  path?: string;
  name?: string;
  sourcePath?: string;
  permissionsSourcePath?: string;
  sourcePaths?: readonly string[];
  requiresExtension?: string;
};

const TESTS = {
  catalog: ['tests/systemArchitecture.test.ts'],
  pages: ['tests/systemArchitecture.test.ts', 'tests/systemMapPage.test.tsx'],
  api: ['tests/systemArchitecture.test.ts', 'tests/apiAccessMatrix.test.ts'],
  database: ['tests/systemArchitecture.test.ts', 'tests/semanticProbeSql.test.ts', 'tests/purgeRetentionTombstone.test.ts'],
} as const;

function pathsOf(item: AnchoredItem): string[] {
  return [
    ...(item.sourcePaths ?? []),
    ...(item.sourcePath ? [item.sourcePath] : []),
    ...(item.permissionsSourcePath ? [item.permissionsSourcePath] : []),
  ];
}

function extensionGap(item: AnchoredItem): Pick<EvidenceSeed, 'gapAr'> {
  if (!item.requiresExtension) return {};
  return {
    gapAr: `الكائن مشروط بامتداد PostgreSQL \`${item.requiresExtension}\`؛ يقارن جرد PGlite الامتداد في pg_extension بوجود الكائن الفعلي في كتالوج PostgreSQL.`,
  };
}

function element(seed: EvidenceSeed): ArchitectureEvidenceRecord {
  const uniquePaths = [...new Set(seed.sourcePaths)];
  return {
    id: seed.id,
    titleAr: seed.titleAr,
    categoryAr: seed.categoryAr,
    kind: 'element',
    status: 'Unknown',
    classification: seed.classification ?? 'source',
    sourcePaths: uniquePaths,
    implementationPaths: uniquePaths,
    verifiedAt: null,
    testPaths: seed.testPaths ?? [],
    confidence: 'none',
    knownGaps: [
      seed.gapAr ?? (seed.testPaths?.length
        ? 'الاختبارات المرتبطة معرّفة، لكن لا توجد نتيجة CI موثقة ومربوطة بالالتزام الحالي في هذه اللقطة.'
        : 'لا توجد اختبارات مباشرة مرتبطة بهذا الوصف بعد.'),
    ],
  };
}

const architectureItems: EvidenceSeed[] = [
  ...SYSTEM_ARCHITECTURE.layers.map((item) => ({
    id: `layer:${item.id}`, titleAr: item.titleAr, categoryAr: 'طبقة', sourcePaths: pathsOf(item), testPaths: TESTS.catalog,
  })),
  ...SYSTEM_ARCHITECTURE.flows.map((item) => ({
    id: `flow:${item.id}`, titleAr: item.titleAr, categoryAr: 'مسار عمل', sourcePaths: pathsOf(item), testPaths: TESTS.catalog,
  })),
  ...SYSTEM_ARCHITECTURE.screens.map((item) => ({
    id: `screen:${item.path}`, titleAr: item.titleAr, categoryAr: 'صفحة', sourcePaths: pathsOf(item), testPaths: TESTS.pages,
  })),
  ...SYSTEM_ARCHITECTURE.featureGroups.map((item) => ({
    id: `feature:${item.id}`, titleAr: item.titleAr, categoryAr: 'مجموعة ميزة', sourcePaths: pathsOf(item), testPaths: TESTS.catalog,
  })),
  ...SYSTEM_ARCHITECTURE.apiGroups.flatMap((group) => group.routes.map((route) => ({
    id: `api:${route.path}`, titleAr: route.path, categoryAr: `REST · ${group.titleAr}`,
    sourcePaths: pathsOf(route), testPaths: TESTS.api,
  }))),
  ...SYSTEM_ARCHITECTURE.database.tables.map((item) => ({
    id: `database:table:${item.name}`, titleAr: `public.${item.name}`, categoryAr: 'جدول PostgreSQL',
    sourcePaths: pathsOf(item), testPaths: TESTS.database,
    ...extensionGap(item),
  })),
  ...SYSTEM_ARCHITECTURE.database.views.map((item) => ({
    id: `database:view:${item.name}`, titleAr: `public.${item.name}`, categoryAr: 'عرض PostgreSQL',
    sourcePaths: pathsOf(item), testPaths: TESTS.database,
    ...extensionGap(item),
  })),
  ...SYSTEM_ARCHITECTURE.database.relationships.map((item) => ({
    id: `database:relation:${item.from}->${item.to}`, titleAr: `${item.from} → ${item.to}`,
    categoryAr: 'علاقة بيانات', sourcePaths: pathsOf(item), testPaths: TESTS.database,
  })),
  ...SYSTEM_ARCHITECTURE.database.functions.map((item) => ({
    id: `database:function:${item.name}`, titleAr: `public.${item.name}()`, categoryAr: 'دالة PostgreSQL',
    sourcePaths: pathsOf(item), testPaths: TESTS.database,
    ...extensionGap(item),
  })),
  ...SYSTEM_ARCHITECTURE.integrations.map((item) => ({
    id: `integration:${item.id}`, titleAr: item.titleAr, categoryAr: 'تكامل معلن',
    sourcePaths: pathsOf(item), testPaths: TESTS.catalog,
    gapAr: 'وجود الشيفرة يثبت مسار التكامل فقط؛ الاتصال والموافقة الحيّان غير مقاسين هنا.',
  })),
  ...SYSTEM_ARCHITECTURE.securityControls.map((item) => ({
    id: `security:${item.id}`, titleAr: item.titleAr, categoryAr: 'ضابط أمني', sourcePaths: pathsOf(item),
    testPaths: TESTS.catalog,
  })),
  ...SYSTEM_ARCHITECTURE.operations.map((item) => ({
    id: `operation:${item.id}`, titleAr: item.titleAr, categoryAr: 'تشغيل', sourcePaths: pathsOf(item),
    testPaths: TESTS.catalog,
  })),
];

function gate(seed: EvidenceSeed): ArchitectureEvidenceRecord {
  return {
    ...element(seed),
    kind: 'gate',
  };
}

const migrationSources = [
  ...SYSTEM_ARCHITECTURE.database.tables.map((item) => item.sourcePath),
  ...SYSTEM_ARCHITECTURE.database.views.flatMap((item) => [item.sourcePath, item.permissionsSourcePath]),
  ...SYSTEM_ARCHITECTURE.database.functions.map((item) => item.sourcePath),
];

const gates: ArchitectureEvidenceRecord[] = [
  gate({
    id: 'gate:database-inventory',
    titleAr: 'جرد الجداول والعروض والدوال يطابق سلسلة الترحيلات',
    categoryAr: 'P0 · قاعدة البيانات',
    sourcePaths: [...new Set(migrationSources)],
    testPaths: TESTS.database,
  }),
  gate({
    id: 'gate:semantic-probe-view-acl',
    titleAr: 'صلاحيات semantic_probe_daily من كتالوج PostgreSQL',
    categoryAr: 'P0 · صلاحيات قاعدة البيانات',
    sourcePaths: [
      'supabase/migrations/20261216000000_semantic_probe_daily_permissions.sql',
      'supabase/checks/PROD-READONLY-AUDIT.sql',
    ],
    testPaths: ['tests/semanticProbeSql.test.ts'],
    gapAr: 'تم فحص كتالوج قاعدة اختبار محلية؛ لم يُنفذ استعلام القراءة فقط على مشروع الإنتاج، لذا حالته الحية Unknown.',
  }),
  gate({
    id: 'gate:rest-method-access',
    titleAr: 'كل طريقة REST مصنفة ومقارنة بحارسها الفعلي',
    categoryAr: 'P0 · صلاحيات REST',
    sourcePaths: [
      'src/data/systemArchitecture.ts',
      ...SYSTEM_ARCHITECTURE.apiGroups.flatMap((group) => group.routes.map((route) => route.sourcePath)),
    ],
    testPaths: TESTS.api,
  }),
  gate({
    id: 'gate:nexus-rate-61',
    titleAr: 'رفض طلب /api/nexus رقم 61 ضمن الدقيقة',
    categoryAr: 'P1 · حدود المعدل',
    sourcePaths: ['src/app/api/nexus/route.ts', 'src/lib/rateLimit.ts'],
    testPaths: ['tests/nexusMap.test.ts'],
  }),
  gate({
    id: 'gate:app-router-pages',
    titleAr: 'تطابق screens[].path مع App Router بلا استثناءات',
    categoryAr: 'P1 · الصفحات',
    sourcePaths: ['src/data/systemArchitecture.ts', ...SYSTEM_ARCHITECTURE.screens.map((screen) => screen.sourcePath)],
    testPaths: ['tests/systemArchitecture.test.ts'],
  }),
  gate({
    id: 'gate:ci-same-commit-node-matrix',
    titleAr: 'نتيجة CI للالتزام نفسه على Node 24 و26',
    categoryAr: 'P1 · CI',
    sourcePaths: ['.github/workflows/ci.yml', 'tools/architectureEvidence.mjs'],
    testPaths: ['tests/architectureEvidence.test.ts'],
    classification: 'unverified',
    gapAr: 'سير العمل يطلب Node 24 و26؛ لا يوجد في هذه اللقطة تقرير ناجح من الفرعين مربوط بالالتزام الحالي.',
  }),
  gate({
    id: 'snapshot:drive-2026-12-12',
    titleAr: 'Google Drive · لقطة مؤرخة في 12 ديسمبر 2026',
    categoryAr: 'مصدر مؤرخ · غير حي',
    sourcePaths: ['src/data/driveManifest.json', 'src/data/nexusMap.json'],
    testPaths: ['tests/nexusMap.test.ts'],
    gapAr: 'تصف اللقطة ما سُجل في 2026-12-12 فقط؛ لا تعرض حالة Drive الحالية.',
  }),
  gate({
    id: 'reference:vercel-readme-home',
    titleAr: 'عدد Vercel = إحالة README إلى /، لا جرد نشر',
    categoryAr: 'مرجع مصدري · غير حي',
    sourcePaths: ['README.md', 'tools/nexus_map.py', 'src/data/nexusMap.json'],
    testPaths: ['tests/nexusMap.test.ts'],
    gapAr: 'العدد لا يثبت مشروع Vercel أو حالة نشر أو مسارات منشورة.',
  }),
];

export const SYSTEM_ARCHITECTURE_EVIDENCE: readonly ArchitectureEvidenceRecord[] = [
  ...architectureItems.map(element),
  ...gates,
];
