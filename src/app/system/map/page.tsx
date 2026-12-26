'use client';

import Link from 'next/link';
import SecondaryPageShell from '@/components/SecondaryPageShell';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Boxes,
  Database,
  ExternalLink,
  FileCode2,
  GitBranch,
  Globe2,
  Layers3,
  Loader2,
  LockKeyhole,
  Network,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Workflow,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import type {
  ArchitectureEvidenceRecord,
  ArchitectureEvidenceState,
  SystemApiAccess,
  SystemArchitecture,
} from '@/data/systemArchitecture';

type NexusEntry = {
  path: string;
  surfaces: string[];
  driveName?: string;
  driveState?: 'present' | 'pending';
  vercelPath?: string;
};

type NexusPayload = {
  ok: true;
  identity: {
    repo: string | null;
    repoFiles: number;
    driveManifestAt: string | null;
    branch: string | null;
    commit: string | null;
    commitSource: string;
    productionUrl: string;
    healthPath: string;
  };
  counts: { github: number; drive: number; vercel: number };
  rule: { driveNumbering: string; driveScope: string; vercelScope: string };
  architecture: SystemArchitecture;
  evidence: ArchitectureEvidenceRecord[];
  entries: NexusEntry[];
};

type NexusRequestResult =
  | { ok: true; data: NexusPayload }
  | { ok: false; error: LoadError };

type ViewId = 'overview' | 'api' | 'data' | 'files' | 'evidence';
type LoadError = 'unauthorized' | 'rate-limited' | 'unavailable';

async function requestNexusMap(): Promise<NexusRequestResult> {
  try {
    const response = await fetch('/api/nexus', {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      return {
        ok: false,
        error: response.status === 401 ? 'unauthorized' : response.status === 429 ? 'rate-limited' : 'unavailable',
      };
    }
    const payload = (await response.json()) as Partial<NexusPayload>;
    if (
      payload.ok !== true ||
      !payload.architecture ||
      !Array.isArray(payload.entries) ||
      !payload.identity ||
      !payload.counts ||
      !payload.rule ||
      !Array.isArray(payload.evidence)
    ) {
      return { ok: false, error: 'unavailable' };
    }
    return { ok: true, data: payload as NexusPayload };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}

const CARD =
  'rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-arena-border dark:bg-arena-surface';
const MUTED = 'text-xs leading-6 text-zinc-500 dark:text-zinc-400';
const CODE = 'break-all rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] dark:bg-black/30';
const FILE_PAGE_SIZE = 60;

const VIEWS: { id: ViewId; title: string; icon: typeof Layers3 }[] = [
  { id: 'overview', title: 'المشهد العام', icon: Layers3 },
  { id: 'api', title: 'REST API', icon: Network },
  { id: 'data', title: 'البيانات والتكاملات', icon: Database },
  { id: 'files', title: 'ملفات المشروع', icon: FileCode2 },
  { id: 'evidence', title: 'الأدلة والتحقق', icon: ShieldCheck },
];

const ACCESS_LABELS: Record<SystemApiAccess, string> = {
  'public-auth-flow': 'عام / تدفق مصادقة',
  'public-status': 'عام · حالة إعداد محدودة',
  'public-health-admin-deep': 'صحة عامة · الفحص العميق للمسؤول',
  'signed-in': 'مستخدم موثّق',
  'signed-in-admin-sensitive': 'موثّق · إجراءات إدارية محكومة',
  'cron-or-signed-in': 'سر مجدول أو مستخدم موثّق',
  'cron-or-admin': 'سر مجدول أو مسؤول',
  'capability-link': 'رابط قدرة PCP · سرّي قابل للإلغاء',
};

function prettyNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}

function formatArabicSnapshotDate(value: string | null): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return value ?? 'غير مؤرخ';
  const [year, month, day] = value.split('-').map(Number);
  const months = [
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
  ];
  const monthName = months[month - 1];
  return monthName ? `${day} ${monthName} ${year}` : value;
}

function accessLabel(access: SystemApiAccess): string {
  return ACCESS_LABELS[access];
}

function MethodBadge({ method }: { method: string }) {
  const color =
    method === 'GET'
      ? 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300'
      : method === 'POST'
        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
        : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300';
  return (
    <span className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold ${color}`}>
      {method}
    </span>
  );
}

function LoadingView() {
  return (
    <div role="status" aria-live="polite" className={`${CARD} flex min-h-48 items-center justify-center gap-3`}>
      <Loader2 className="h-5 w-5 animate-spin text-emerald-500" aria-hidden="true" />
      <span className="text-sm">نقرأ خريطة النظام من REST API…</span>
    </div>
  );
}

function ErrorView({ error, retry }: { error: LoadError; retry: () => void }) {
  const unauthorized = error === 'unauthorized';
  const title = unauthorized
    ? 'تسجيل الدخول مطلوب'
    : error === 'rate-limited'
      ? 'تم تجاوز حد الطلبات مؤقتًا'
      : 'تعذّر تحميل خريطة النظام';
  const detail = unauthorized
    ? 'الجرد الكامل للشجرة محمي. سجّل الدخول إلى مساحة العمل ثم أعد فتح هذه الصفحة.'
    : error === 'rate-limited'
      ? 'انتظر قليلًا ثم أعد المحاولة. نقطة الخريطة تحدّ القراءة لكل مستخدم.'
      : 'تعذّر الوصول إلى /api/nexus أو أن الاستجابة لم تطابق العقد المتوقع.';

  return (
    <section role="alert" className={`${CARD} space-y-3 border-amber-500/30`}>
      <div className="flex items-center gap-2 font-bold">
        <ShieldCheck className="h-4 w-4 text-amber-500" aria-hidden="true" />
        {title}
      </div>
      <p className={MUTED}>{detail}</p>
      <div className="flex flex-wrap gap-2">
        {unauthorized ? (
          <Link href="/" className="rounded-lg bg-zinc-900 px-4 py-2 text-sm text-white hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200">
            الذهاب لتسجيل الدخول
          </Link>
        ) : (
          <button type="button" onClick={retry} className="rounded-lg border border-zinc-300 px-4 py-2 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
            أعد المحاولة
          </button>
        )}
        <a href="/api/health" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-4 py-2 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
          فحص الصحة العام <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}

function SourcePills({ paths, limit = 3 }: { paths: readonly string[]; limit?: number }) {
  return (
    <div className="flex flex-wrap gap-1.5" dir="ltr">
      {paths.slice(0, limit).map((path) => (
        <code key={path} className={CODE}>{path}</code>
      ))}
      {paths.length > limit && (
        <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-500 dark:bg-black/30">
          +{paths.length - limit} ملفات
        </span>
      )}
    </div>
  );
}

function Metric({ label, value, icon: Icon }: { label: string; value: string | number; icon: typeof Layers3 }) {
  return (
    <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="flex items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
        <span>{label}</span>
        <Icon className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
      </div>
      <bdi className="mt-2 block text-2xl font-black tabular-nums">{value}</bdi>
    </div>
  );
}

function OverviewView({ data }: { data: NexusPayload }) {
  const { architecture, entries, identity } = data;
  const apiRoutes = architecture.apiGroups.flatMap((group) => group.routes);
  const apiMethods = apiRoutes.reduce((sum, route) => sum + route.methods.length, 0);
  const pageFiles = entries.filter((entry) => entry.path.startsWith('src/app/') && entry.path.endsWith('/page.tsx')).length;
  const libFiles = entries.filter((entry) => entry.path.startsWith('src/lib/') && entry.path.endsWith('.ts')).length;
  const componentFiles = entries.filter((entry) => entry.path.startsWith('src/components/') && entry.path.endsWith('.tsx')).length;

  return (
    <div className="space-y-6">
      <section className={`${CARD} space-y-4`} aria-labelledby="summary-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="summary-title" className="text-lg font-bold">من الواجهة إلى الخدمات والبيانات</h2>
            <p className={`${MUTED} mt-1`}>تسلسل الطبقات موصوف من ملفات المشروع، لا من قياس حي للموارد السحابية.</p>
          </div>
          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            خريطة مصدرية · v{architecture.schemaVersion}
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {architecture.layers.map((layer, index) => (
            <article key={layer.id} className="relative rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-black/15">
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-emerald-600/10 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                  {String(index + 1).padStart(2, '0')}
                </span>
                {index < architecture.layers.length - 1 && (
                  <ArrowLeft className="hidden h-4 w-4 text-zinc-400 xl:block" aria-hidden="true" />
                )}
              </div>
              <h3 className="font-bold">{layer.titleAr}</h3>
              <p className="mt-2 text-[11px] leading-5 text-zinc-600 dark:text-zinc-400">{layer.summaryAr}</p>
              <p className="mt-3 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">{layer.technology}</p>
              <div className="mt-3"><SourcePills paths={layer.sourcePaths} limit={2} /></div>
            </article>
          ))}
        </div>
      </section>

      <section className={`${CARD} space-y-4`} aria-label="مؤشرات حجم الخريطة">
        <h2 className="text-sm font-bold">نطاق ما جرى جرده</h2>
        <div className="grid gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-7">
          <Metric label="ملفات/مسارات المستودع" value={prettyNumber(identity.repoFiles)} icon={FileCode2} />
          <Metric label="مسارات REST" value={prettyNumber(apiRoutes.length)} icon={Network} />
          <Metric label="طرق HTTP" value={prettyNumber(apiMethods)} icon={Workflow} />
          <Metric label="صفحات الواجهة" value={prettyNumber(pageFiles)} icon={Globe2} />
          <Metric label="وحدات lib" value={prettyNumber(libFiles)} icon={Boxes} />
          <Metric label="جداول التطبيق" value={prettyNumber(architecture.database.tables.length)} icon={Database} />
          <Metric label="عروض قاعدة البيانات" value={prettyNumber(architecture.database.views.length)} icon={Database} />
        </div>
        <p className={MUTED}>{prettyNumber(componentFiles)} مكوّن واجهة · {architecture.integrations.length} تكاملات موصوفة · {architecture.featureGroups.length} مجالات فرعية.</p>
      </section>

      <section className={`${CARD} space-y-4`} aria-labelledby="flows-title">
        <div className="flex items-center gap-2">
          <Workflow className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <h2 id="flows-title" className="text-lg font-bold">مسارات العمل الرئيسية</h2>
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          {architecture.flows.map((flow) => (
            <article key={flow.id} className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
              <h3 className="font-bold">{flow.titleAr}</h3>
              <ol className="mt-3 space-y-2">
                {flow.steps.map((step, index) => (
                  <li key={step} className="flex items-start gap-2 text-xs leading-6">
                    <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-zinc-100 font-mono text-[10px] dark:bg-zinc-800">{index + 1}</span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
              <div className="mt-3 border-t border-zinc-100 pt-3 dark:border-zinc-800">
                <SourcePills paths={flow.sourcePaths} limit={3} />
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className={`${CARD} space-y-4`} aria-labelledby="screens-title">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 id="screens-title" className="text-lg font-bold">واجهات التطبيق</h2>
            <p className={MUTED}>المسار المقروء يقابله ملف الصفحة الفعلي.</p>
          </div>
          <span className="text-xs text-zinc-500">{architecture.screens.length} شاشة</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {architecture.screens.map((screen) => (
            <article key={screen.path} className="rounded-lg bg-zinc-50 p-3 dark:bg-black/15">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <code dir="ltr" className={CODE}>{screen.path}</code>
                <span className="text-xs font-bold">{screen.titleAr}</span>
              </div>
              <p className="mt-2 text-[11px] leading-5 text-zinc-500 dark:text-zinc-400">{screen.summaryAr}</p>
              <code dir="ltr" className="mt-2 block break-all text-[10px] text-zinc-400">{screen.sourcePath}</code>
            </article>
          ))}
        </div>
      </section>

      <section className={`${CARD} space-y-4`} aria-labelledby="domains-title">
        <div className="flex items-center gap-2">
          <Boxes className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <h2 id="domains-title" className="text-lg font-bold">مجالات الشيفرة</h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {architecture.featureGroups.map((group) => (
            <article key={group.id} className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
              <h3 className="font-bold">{group.titleAr}</h3>
              <p className="mt-2 text-xs leading-6 text-zinc-600 dark:text-zinc-400">{group.summaryAr}</p>
              <div className="mt-3"><SourcePills paths={group.sourcePaths} limit={3} /></div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

function ApiView({ architecture }: { architecture: SystemArchitecture }) {
  const [query, setQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState('all');
  const routes = useMemo(
    () => architecture.apiGroups.flatMap((group) => group.routes.map((route) => ({ ...route, groupId: group.id, groupTitleAr: group.titleAr }))),
    [architecture]
  );
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filteredRoutes = routes.filter((route) => {
    if (groupFilter !== 'all' && route.groupId !== groupFilter) return false;
    if (!normalizedQuery) return true;
    return [route.path, route.purposeAr, route.sourcePath, route.groupTitleAr, ...route.methods]
      .some((value) => value.toLocaleLowerCase().includes(normalizedQuery));
  });
  const handlerCount = routes.reduce((sum, route) => sum + route.methods.length, 0);

  return (
    <div className="space-y-5">
      <section className={`${CARD} space-y-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">كتالوج REST API</h2>
            <p className={MUTED}>وصف المسار والطرق والحماية ومصدر التنفيذ؛ لا يعني ذلك أن المسارات كلها عامة.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href="/api/nexus" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-3 py-2 text-xs font-semibold text-white hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200">
              JSON الخريطة <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
            <a href="/api/health" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-3 py-2 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
              صحة حية <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_16rem]">
          <label className="flex items-center gap-2 rounded-xl border border-zinc-300 px-3 dark:border-zinc-700">
            <Search className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ابحث بالمسار أو الغرض أو الطريقة…" aria-label="ابحث في REST API" className="min-w-0 flex-1 bg-transparent py-3 text-sm outline-none placeholder:text-zinc-400" />
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-zinc-300 px-3 dark:border-zinc-700">
            <span className="shrink-0 text-xs text-zinc-500">المجموعة</span>
            <select value={groupFilter} onChange={(event) => setGroupFilter(event.target.value)} aria-label="فلتر مجموعات API" className="min-w-0 flex-1 bg-transparent py-3 text-sm outline-none">
              <option value="all">كل المجموعات</option>
              {architecture.apiGroups.map((group) => <option key={group.id} value={group.id}>{group.titleAr}</option>)}
            </select>
          </label>
        </div>
        <p className="text-xs text-zinc-500" aria-live="polite">{prettyNumber(filteredRoutes.length)} من {prettyNumber(routes.length)} مسار · {prettyNumber(handlerCount)} طريقة HTTP في الكتالوج</p>
      </section>

      <div className="space-y-3">
        {filteredRoutes.map((route) => (
          <article key={route.path} className={`${CARD} space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2" dir="ltr">
                <code className="font-mono text-sm font-bold">{route.path}</code>
                {route.methods.map((method) => <MethodBadge key={method} method={method} />)}
              </div>
              <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-[10px] font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">{route.groupTitleAr}</span>
            </div>
            <p className="text-sm leading-6">{route.purposeAr}</p>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">
              <span className="inline-flex flex-wrap items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-300"><LockKeyhole className="h-3.5 w-3.5" aria-hidden="true" />{route.methods.map((method) => `${route.methods.length > 1 ? `${method}: ` : ''}${accessLabel(route.accessByMethod?.[method] ?? route.access)}`).join(' · ')}</span>
              <code dir="ltr" className="break-all text-[10px] text-zinc-500">{route.sourcePath}</code>
            </div>
          </article>
        ))}
        {filteredRoutes.length === 0 && <p className={`${CARD} text-center text-sm text-zinc-500`}>لا توجد مسارات تطابق البحث.</p>}
      </div>
      <section className={`${CARD} space-y-2`}>
        <h3 className="font-bold">حدود الوصول</h3>
        <p className={MUTED}>الاستثناءات العامة محددة: تدفقات المصادقة، وGET /api/supabase/purge لحالة التفعيل فقط، وGET /api/health دون ?deep=true. بقية الصلاحيات تُفحص لكل طريقة. ترويسة no-store موجودة على استجابات مختارة، وليست ضمانًا عامًا لكل REST endpoint؛ راجع دليل الطريقة واختبارها.</p>
      </section>
    </div>
  );
}

function DataView({ architecture }: { architecture: SystemArchitecture }) {
  return (
    <div className="space-y-6">
      <section className={`${CARD} space-y-4`}>
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <h2 className="text-lg font-bold">مخطط البيانات</h2>
        </div>
        <p className={MUTED}>{architecture.database.sourceAr}</p>
        <p className="rounded-lg bg-emerald-500/10 p-3 text-xs leading-6 text-emerald-800 dark:text-emerald-200">{architecture.database.guardAr}</p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {architecture.database.tables.map((table) => (
            <article key={table.name} className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
              <code dir="ltr" className="font-mono text-xs font-bold">public.{table.name}</code>
              <p className="mt-2 text-xs leading-6 text-zinc-600 dark:text-zinc-400">{table.purposeAr}</p>
              <code dir="ltr" className="mt-3 block break-all text-[10px] text-zinc-400">{table.sourcePath}</code>
            </article>
          ))}
        </div>
      </section>

      <section className={`${CARD} space-y-4`} aria-labelledby="database-views-title">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <h2 id="database-views-title" className="text-lg font-bold">عروض قاعدة البيانات</h2>
        </div>
        <p className={MUTED}>العروض عناصر مستقلة عن الجداول؛ صلاحياتها تُراجع من ACL في كتالوج PostgreSQL، لا من تعريف SQL وحده.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {architecture.database.views.map((view) => (
            <article key={view.name} className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
              <code dir="ltr" className="font-mono text-xs font-bold">public.{view.name}</code>
              <p className="mt-2 text-xs leading-6 text-zinc-600 dark:text-zinc-400">{view.purposeAr}</p>
              <p className="mt-2 text-xs leading-6 text-amber-700 dark:text-amber-300">{view.accessAr}</p>
              <code dir="ltr" className="mt-3 block break-all text-[10px] text-zinc-400">{view.sourcePath}</code>
              <code dir="ltr" className="mt-1 block break-all text-[10px] text-zinc-400">{view.permissionsSourcePath}</code>
            </article>
          ))}
        </div>
      </section>

      <section className={`${CARD} space-y-4`}>
        <h2 className="text-lg font-bold">علاقات الجداول</h2>
        <div className="grid gap-2 md:grid-cols-2">
          {architecture.database.relationships.map((relation) => (
            <div key={`${relation.from}-${relation.to}`} className="flex flex-wrap items-center gap-2 rounded-lg bg-zinc-50 p-3 dark:bg-black/15">
              <code dir="ltr" className="text-[11px]">{relation.from}</code>
              <ArrowRight className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              <code dir="ltr" className="text-[11px]">{relation.to}</code>
              <span className="ms-auto text-[10px] text-zinc-500">{relation.relationType === 'foreign-key' ? 'FK' : 'نطاق تطبيقي'} · {relation.onDelete}</span>
            </div>
          ))}
        </div>
      </section>

      <section className={`${CARD} space-y-4`}>
        <h2 className="text-lg font-bold">وظائف قاعدة البيانات</h2>
        <div className="grid gap-2 md:grid-cols-2">
          {architecture.database.functions.map((routine) => (
            <article key={routine.name} className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
              <code dir="ltr" className="font-mono text-xs font-bold">public.{routine.name}()</code>
              <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">{routine.purposeAr}</p>
              <code dir="ltr" className="mt-2 block break-all text-[10px] text-zinc-400">{routine.sourcePath}</code>
            </article>
          ))}
        </div>
      </section>

      <section className={`${CARD} space-y-4`}>
        <div className="flex items-center gap-2">
          <Globe2 className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <h2 className="text-lg font-bold">الخدمات والتكاملات</h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {architecture.integrations.map((integration) => (
            <article key={integration.id} className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="font-bold">{integration.titleAr}</h3>
                <span className="rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] text-sky-700 dark:text-sky-300">{integration.category}</span>
              </div>
              <p className="mt-3 text-xs leading-6">{integration.roleAr}</p>
              <p className="mt-2 text-[11px] leading-5 text-zinc-500 dark:text-zinc-400">{integration.limitAr}</p>
              <div className="mt-3"><SourcePills paths={integration.sourcePaths} limit={2} /></div>
            </article>
          ))}
        </div>
      </section>

      <section className={`${CARD} space-y-4`}>
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <h2 className="text-lg font-bold">ضوابط الأمان</h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {architecture.securityControls.map((control) => (
            <article key={control.id} className="rounded-xl bg-zinc-50 p-4 dark:bg-black/15">
              <h3 className="font-bold">{control.titleAr}</h3>
              <p className="mt-2 text-xs leading-6 text-zinc-600 dark:text-zinc-400">{control.summaryAr}</p>
              <div className="mt-3"><SourcePills paths={control.sourcePaths} limit={3} /></div>
            </article>
          ))}
        </div>
      </section>

      <section className={`${CARD} space-y-4`}>
        <div className="flex items-center gap-2">
          <Server className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <h2 className="text-lg font-bold">التشغيل والتحقق</h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {architecture.operations.map((operation) => (
            <article key={operation.id} className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
              <h3 className="font-bold">{operation.titleAr}</h3>
              <p className="mt-2 text-xs leading-6 text-zinc-600 dark:text-zinc-400">{operation.summaryAr}</p>
              <div className="mt-3"><SourcePills paths={operation.sourcePaths} limit={3} /></div>
            </article>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 border-t border-zinc-100 pt-4 dark:border-zinc-800">
          <a href={architecture.liveStatus.healthPath} target="_blank" rel="noreferrer" className="rounded-lg border border-zinc-300 px-3 py-2 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">GET /api/health</a>
          <a href={architecture.liveStatus.deepHealthPath} target="_blank" rel="noreferrer" className="rounded-lg border border-zinc-300 px-3 py-2 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">فحص عميق · مسؤول فقط</a>
          <a href={architecture.liveStatus.subsystemPath} target="_blank" rel="noreferrer" className="rounded-lg border border-zinc-300 px-3 py-2 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">تقرير الأنظمة · سر/مسؤول</a>
        </div>
        <p className={MUTED}>{architecture.liveStatus.noteAr}</p>
      </section>
    </div>
  );
}

const EVIDENCE_STATUS_LABELS: Record<ArchitectureEvidenceState, string> = {
  Verified: 'متحقق',
  Stale: 'قديم',
  Unknown: 'غير معلوم',
  Mismatch: 'عدم تطابق',
};

const EVIDENCE_CLASS_LABELS: Record<ArchitectureEvidenceRecord['classification'], string> = {
  source: 'مصدرية',
  live: 'تحتاج رصدًا حيًا',
  unverified: 'غير متحقق',
};

const EVIDENCE_CONFIDENCE_LABELS: Record<ArchitectureEvidenceRecord['confidence'], string> = {
  high: 'عالٍ',
  medium: 'متوسط',
  low: 'منخفض',
  none: 'لم يُقَس',
};

function EvidenceStatusBadge({ status }: { status: ArchitectureEvidenceState }) {
  const tone = status === 'Verified'
    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
    : status === 'Mismatch'
      ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
      : status === 'Stale'
        ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
        : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300';
  return <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${tone}`}>{EVIDENCE_STATUS_LABELS[status]}</span>;
}

function EvidenceRecordCard({ record }: { record: ArchitectureEvidenceRecord }) {
  return (
    <article className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] text-zinc-500">{record.categoryAr} · {EVIDENCE_CLASS_LABELS[record.classification]}</p>
          <h3 className="mt-1 font-bold">{record.titleAr}</h3>
        </div>
        <EvidenceStatusBadge status={record.status} />
      </div>
      <dl className="mt-3 grid gap-2 text-[11px] sm:grid-cols-2">
        <div><dt className="text-zinc-500">آخر تحقق</dt><dd>{record.verifiedAt ?? 'لا يوجد تاريخ تحقق مسجل'}</dd></div>
        <div><dt className="text-zinc-500">الثقة</dt><dd>{EVIDENCE_CONFIDENCE_LABELS[record.confidence]}</dd></div>
      </dl>
      <div className="mt-3 space-y-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">
        <div>
          <p className="mb-1 text-[10px] text-zinc-500">مصادر الحقيقة</p>
          <SourcePills paths={record.sourcePaths} limit={4} />
        </div>
        <div>
          <p className="mb-1 text-[10px] text-zinc-500">ملفات التنفيذ</p>
          <SourcePills paths={record.implementationPaths} limit={4} />
        </div>
        <div>
          <p className="mb-1 text-[10px] text-zinc-500">اختبارات مرتبطة</p>
          {record.testPaths.length ? <SourcePills paths={record.testPaths} limit={4} /> : <span className="text-[10px] text-zinc-500">لا توجد اختبارات مرتبطة</span>}
        </div>
      </div>
      {record.knownGaps.length > 0 && (
        <ul className="mt-3 list-inside list-disc space-y-1 text-[11px] leading-5 text-amber-700 dark:text-amber-300">
          {record.knownGaps.map((gap) => <li key={gap}>{gap}</li>)}
        </ul>
      )}
    </article>
  );
}

function EvidenceView({ records }: { records: ArchitectureEvidenceRecord[] }) {
  const gates = records.filter((record) => record.kind === 'gate');
  const elements = records.filter((record) => record.kind === 'element');
  const statuses: ArchitectureEvidenceState[] = ['Verified', 'Stale', 'Unknown', 'Mismatch'];

  return (
    <div className="space-y-6">
      <section className={`${CARD} space-y-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">سجل أدلة المعمارية</h2>
            <p className={MUTED}>كل وصف مرتبط بمصدر وتنفيذ واختبارات وفجوات. حالة الإنتاج أو CI لا تُرفع إلى Verified من وجود الشيفرة وحده.</p>
          </div>
          <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-[10px] font-bold text-amber-800 dark:text-amber-200">الخريطة غير معتمدة بعد</span>
        </div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {statuses.map((status) => (
            <div key={status} className="flex items-center justify-between rounded-lg bg-zinc-50 p-3 text-xs dark:bg-black/15">
              <span>{EVIDENCE_STATUS_LABELS[status]}</span>
              <bdi className="font-mono font-bold">{records.filter((record) => record.status === status).length}</bdi>
            </div>
          ))}
        </div>
        <p className={MUTED}>Verified يتطلب نتيجة ناجحة حديثة مرتبطة ببصمة المصدر والالتزام نفسيهما؛ الدليل الحي يحتاج قراءة فعلية من النظام الهدف. Unknown ليس نجاحًا ولا فشلًا.</p>
      </section>

      <section className="space-y-3" aria-labelledby="evidence-gates-title">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <h2 id="evidence-gates-title" className="text-lg font-bold">بوابات القبول</h2>
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          {gates.map((record) => <EvidenceRecordCard key={record.id} record={record} />)}
        </div>
      </section>

      <details className={`${CARD} space-y-3`}>
        <summary className="cursor-pointer font-bold">فهرس أدلة كل عنصر ({prettyNumber(elements.length)})</summary>
        <div className="grid gap-3 pt-3 lg:grid-cols-2">
          {elements.map((record) => <EvidenceRecordCard key={record.id} record={record} />)}
        </div>
      </details>
    </div>
  );
}

function FilesView({ data }: { data: NexusPayload }) {
  const [query, setQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(FILE_PAGE_SIZE);
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filteredEntries = useMemo(() => {
    if (!normalizedQuery) return data.entries;
    return data.entries.filter((entry) =>
      [entry.path, entry.driveName ?? '', ...entry.surfaces]
        .some((value) => value.toLocaleLowerCase().includes(normalizedQuery))
    );
  }, [data.entries, normalizedQuery]);
  const visibleEntries = filteredEntries.slice(0, visibleCount);
  const driveEntries = data.entries.filter((entry) => entry.surfaces.includes('drive'));
  const presentDriveEntries = driveEntries.filter((entry) => entry.driveState === 'present').length;
  const pendingDriveEntries = driveEntries.filter((entry) => entry.driveState === 'pending').length;

  return (
    <div className="space-y-5">
      <section className={`${CARD} space-y-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">فهرس كامل لمسارات الشجرة</h2>
            <p className={MUTED}>المخزون يحتوي مسارات وأسطح ظهور فقط؛ لا يعيد محتوى الملفات أو أسرارها.</p>
          </div>
          <span className="rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">{prettyNumber(data.entries.length)} مسار</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg bg-zinc-50 p-3 text-xs dark:bg-black/15">GitHub · {prettyNumber(data.counts.github)} ملف في لقطة الشجرة</div>
          <div className="rounded-lg bg-zinc-50 p-3 text-xs dark:bg-black/15">Drive · {prettyNumber(presentDriveEntries)} حاضر · {prettyNumber(pendingDriveEntries)} معلّق</div>
          <div className="rounded-lg bg-zinc-50 p-3 text-xs dark:bg-black/15">Vercel · {prettyNumber(data.counts.vercel)} إحالة README إلى /</div>
        </div>
        <p className={MUTED}>لقطة Drive مؤرخة في {formatArabicSnapshotDate(data.identity.driveManifestAt)} ({data.identity.driveManifestAt ?? 'تاريخ غير متاح'})؛ هذه ليست حالة حية. وعدد Vercel مرجع README.md فقط، لا جرد نشر أو مسارات منشورة. {data.rule.vercelScope}</p>
        <label className="flex items-center gap-2 rounded-xl border border-zinc-300 px-3 dark:border-zinc-700">
          <Search className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
          <input value={query} onChange={(event) => { setQuery(event.target.value); setVisibleCount(FILE_PAGE_SIZE); }} placeholder="ابحث عن ملف أو سطح مثل drive…" aria-label="ابحث في ملفات النظام" className="min-w-0 flex-1 bg-transparent py-3 text-sm outline-none placeholder:text-zinc-400" />
        </label>
        <p className="text-xs text-zinc-500" aria-live="polite">يعرض {prettyNumber(visibleEntries.length)} من {prettyNumber(filteredEntries.length)} نتيجة مطابقة.</p>
      </section>

      <div className="divide-y divide-zinc-100 overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-arena-border dark:bg-arena-surface">
        {visibleEntries.map((entry) => (
          <article key={entry.path} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <code dir="ltr" className="min-w-0 flex-1 break-all text-[11px]">{entry.path}</code>
            <div className="flex flex-wrap items-center gap-1.5">
              {entry.surfaces.map((surface) => (
                <span key={surface} className="rounded-full bg-zinc-100 px-2 py-0.5 text-[9px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">{surface}</span>
              ))}
              {entry.driveState && <span className={`rounded-full px-2 py-0.5 text-[9px] ${entry.driveState === 'present' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'}`}>Drive {entry.driveState === 'present' ? 'حاضر' : 'معلّق'}</span>}
            </div>
          </article>
        ))}
        {visibleEntries.length === 0 && <p className="p-6 text-center text-sm text-zinc-500">لا توجد ملفات تطابق البحث.</p>}
      </div>
      {visibleEntries.length < filteredEntries.length && (
        <div className="text-center">
          <button type="button" onClick={() => setVisibleCount((count) => count + FILE_PAGE_SIZE)} className="rounded-lg border border-zinc-300 px-4 py-2 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
            اعرض المزيد ({prettyNumber(filteredEntries.length - visibleEntries.length)} متبقٍ)
          </button>
        </div>
      )}
    </div>
  );
}

export default function SystemMapPage() {
  const [data, setData] = useState<NexusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<LoadError | null>(null);
  const [activeView, setActiveView] = useState<ViewId>('overview');
  const tabRefs = useRef<Partial<Record<ViewId, HTMLButtonElement | null>>>({});

  const selectTab = (id: ViewId, moveFocus = false) => {
    setActiveView(id);
    if (moveFocus) tabRefs.current[id]?.focus();
  };

  const onTabListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = VIEWS.findIndex((view) => view.id === activeView);
    let nextIndex: number | null = null;

    // The tab list is RTL: Left moves forward and Right moves back.
    if (event.key === 'ArrowLeft') nextIndex = (currentIndex + 1) % VIEWS.length;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex - 1 + VIEWS.length) % VIEWS.length;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = VIEWS.length - 1;
    if (nextIndex === null) return;

    event.preventDefault();
    const nextView = VIEWS[nextIndex];
    selectTab(nextView.id, true);
  };

  const loadMap = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await requestNexusMap();
    if (result.ok) setData(result.data);
    else setError(result.error);
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    void requestNexusMap().then((result) => {
      if (!active) return;
      if (result.ok) setData(result.data);
      else setError(result.error);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const renderTab = () => {
    if (!data) return null;
    if (activeView === 'api') return <ApiView architecture={data.architecture} />;
    if (activeView === 'data') return <DataView architecture={data.architecture} />;
    if (activeView === 'files') return <FilesView data={data} />;
    if (activeView === 'evidence') return <EvidenceView records={data.evidence} />;
    return <OverviewView data={data} />;
  };

  return (
    <SecondaryPageShell current="system" currentPath="/system/map" width="2xl">
      <div className="space-y-6">
        <header className="space-y-4">
          <div className="flex flex-col justify-between gap-4 border-b border-zinc-200 pb-5 dark:border-zinc-800 md:flex-row md:items-end">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                <Network className="h-4 w-4" aria-hidden="true" /> Celasay · System Map
              </div>
              <h1 className="text-3xl font-black tracking-tight md:text-4xl">خريطة النظام بالكامل</h1>
              <p className="max-w-3xl text-sm leading-7 text-zinc-600 dark:text-zinc-400">واجهات المنتج، طبقات التنفيذ، مسارات REST، البيانات، التكاملات، الضوابط الأمنية وملفات الشجرة — من عقد مصدر واحد يُقرأ عبر API محمي.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a href="/api/nexus" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-zinc-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200">
                افتح REST JSON <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <button type="button" onClick={() => void loadMap()} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-zinc-300 px-4 py-2.5 text-xs font-semibold hover:bg-zinc-100 disabled:cursor-wait disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800">
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /> تحديث
              </button>
            </div>
          </div>
        </header>

        {data ? (
          <section aria-label="التنقل في الخريطة" className="sticky top-0 z-10 -mx-1 overflow-x-auto rounded-xl border border-zinc-200 bg-zinc-50/95 p-1 backdrop-blur dark:border-zinc-800 dark:bg-arena-bg/95">
            <div
              role="tablist"
              aria-label="أقسام خريطة النظام"
              dir="rtl"
              onKeyDown={onTabListKeyDown}
              className="flex min-w-max gap-1"
            >
              {VIEWS.map(({ id, title, icon: Icon }) => (
                <button
                  key={id}
                  ref={(node) => {
                    tabRefs.current[id] = node;
                  }}
                  id={`system-map-tab-${id}`}
                  type="button"
                  role="tab"
                  aria-selected={activeView === id}
                  aria-controls="system-map-panel"
                  tabIndex={activeView === id ? 0 : -1}
                  onClick={() => selectTab(id)}
                  className={`inline-flex items-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${activeView === id ? 'bg-white text-zinc-900 shadow-sm dark:bg-arena-surface dark:text-white' : 'text-zinc-500 hover:bg-white/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-white'}`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />{title}
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {loading && !data ? <LoadingView /> : error && !data ? <ErrorView error={error} retry={() => void loadMap()} /> : data ? (
          <>
            {error && <div role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-800 dark:text-amber-200">تعذّر التحديث؛ نعرض آخر خريطة محمّلة.</div>}
            <div
              role="tabpanel"
              id="system-map-panel"
              aria-labelledby={`system-map-tab-${activeView}`}
              key={activeView}
              tabIndex={0}
            >
              {renderTab()}
            </div>
            <footer className={`${CARD} space-y-3`}>
              <div className="flex items-center gap-2 font-bold"><GitBranch className="h-4 w-4 text-zinc-500" aria-hidden="true" />هوية ومصدر الخريطة</div>
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-zinc-500 dark:text-zinc-400">
                <span>المستودع: <code dir="ltr">{data.identity.repo ?? 'غير معروف'}</code></span>
                <span>الفرع: <code dir="ltr">{data.identity.branch ?? 'غير معلن من منصة النشر'}</code></span>
                <span>الالتزام: <code dir="ltr">{data.identity.commit ?? 'غير معلن من منصة النشر'}</code></span>
              </div>
              <p className={MUTED}>{data.architecture.scopeAr}</p>
              <details className="text-xs">
                <summary className="cursor-pointer font-semibold">افتح حدود ودقة الخريطة</summary>
                <ul className="mt-2 list-inside list-disc space-y-1 text-zinc-500 dark:text-zinc-400">
                  {data.architecture.boundaries.map((boundary) => <li key={boundary}>{boundary}</li>)}
                </ul>
              </details>
              <div className="flex flex-wrap gap-3 border-t border-zinc-100 pt-3 text-xs dark:border-zinc-800">
                <a href="/api/health" target="_blank" rel="noreferrer" className="underline underline-offset-2">حالة الصحة العامة</a>
                <a href="/api/health?deep=true" target="_blank" rel="noreferrer" className="underline underline-offset-2">فحص الصحة العميق · مسؤول</a>
                <a href="/api/health/subsystems" target="_blank" rel="noreferrer" className="underline underline-offset-2">الأنظمة الفرعية · سر/مسؤول</a>
              </div>
            </footer>
          </>
        ) : null}
      </div>
    </SecondaryPageShell>
  );
}
