import { DEFAULT_REPO } from '@/data/arenaData';
import type { Language } from '@/types/arena';

// الـslug هنا هو اسم الحساب/الفريق في مسار لوحة Vercel — لا `team_…` ولا رابط.
//
// القيمة السابقة كانت `httpsgithubcomceliaelazamey-archcelapro2`: رابط GitHub
// أُزيلت منه `:` و`/` و`.` من تعليق `vercel[bot]` مفكوك base64. وليست رابط
// **هذا** المستودع: جزؤها الثاني `celapro2` هو اسم مشروع Vercel، لا مستودع —
// وهذا يكشفها: بنية رابط اللوحة هي `/<account-slug>/<project-name>`، والمشروع
// هنا اسمه `celasay`. فالشكل وحده يثبت أن القيمة لا تصلح لهذا المشروع، بلا
// حاجة إلى أي معرفة مسبقة بالحساب.
export const VERCEL_TEAM_SLUG = (
  process.env.NEXT_PUBLIC_VERCEL_TEAM_SLUG || 'celiaelazamey-arch'
)
  .trim()
  .replace(/^\/+|\/+$/g, '');
export const VERCEL_PROJECT_DASHBOARD_URL = `https://vercel.com/${VERCEL_TEAM_SLUG}/celasay`;
export const VERCEL_DOMAINS_SETTINGS_URL = `${VERCEL_PROJECT_DASHBOARD_URL}/settings/domains`;

export interface VercelStatusResponse {
  connected?: boolean;
  configured?: boolean;
  limited?: boolean;
  state?: string;
  url?: string;
  commitSha?: string | null;
  projectName?: string;
  duplicateProjects?: string[];
  error?: string;
}

export interface ResolvedVercelStatus {
  isLive: boolean;
  label: string;
  url: string | null;
  detail: string | null;
  warning: string | null;
}

/**
 * Returns the dashboard link for the already-linked `celasay` repository (so
 * clicking it does not accidentally import a duplicate project like
 * `celasay-m63k`), and the one-click import link for any other repository.
 */
export function getVercelRepoAction(
  repoName: string,
  lang: Language
): { href: string; label: string } {
  if (repoName.trim().toLowerCase() === DEFAULT_REPO.toLowerCase()) {
    return {
      href: VERCEL_PROJECT_DASHBOARD_URL,
      label: lang === 'ar' ? '▲ مشروع Vercel' : '▲ Vercel Project',
    };
  }
  return {
    href: `https://vercel.com/new/import?s=${encodeURIComponent(
      `https://github.com/${repoName}`
    )}&framework=nextjs`,
    label: lang === 'ar' ? '▲ نشر على Vercel' : '▲ Deploy on Vercel',
  };
}

function buildDuplicateWarning(
  duplicates: string[] | undefined,
  lang: Language
): string | null {
  if (!Array.isArray(duplicates) || duplicates.length === 0) return null;
  const list = duplicates.join(', ');
  return lang === 'ar'
    ? `مشاريع مكرّرة مرتبطة بنفس المستودع (${list}) — افصلها لتجنّب مضاعفة استهلاك حصة البناء اليومية.`
    : `Duplicate project(s) linked to this repo (${list}) — disconnect them to avoid doubling daily build quota usage.`;
}

function buildStatusDetail(data: VercelStatusResponse | null, lang: Language): string | null {
  if (!data) return null;
  const isAr = lang === 'ar';

  switch (data.error) {
    case 'forbidden':
      return isAr
        ? 'مقصور على المسؤول: أضف معرّف المستخدم إلى ADMIN_USER_IDS في Vercel.'
        : 'Admin only: add your Supabase user ID to ADMIN_USER_IDS on Vercel.';
    case 'missing-token':
      return isAr
        ? 'غير مهيأ: أضف VERCEL_TOKEN وADMIN_USER_IDS في متغيرات بيئة Vercel.'
        : 'Not configured: set VERCEL_TOKEN and ADMIN_USER_IDS in Vercel environment variables.';
    case 'scope-access-denied':
    case 'no-accessible-projects':
      return isAr
        ? 'التوكن لا يرى مشاريع الفريق — تحقّق من صلاحيات التوكن وضبط VERCEL_TEAM_ID.'
        : 'Token cannot access team projects — verify token scope and set VERCEL_TEAM_ID.';
    case 'project-not-found':
      return isAr
        ? 'لم يُعثر على مشروع celasay في هذا النطاق — تحقّق من VERCEL_TEAM_ID وVERCEL_PROJECT_ID.'
        : 'Project celasay not found in this scope — check VERCEL_TEAM_ID and VERCEL_PROJECT_ID.';
    case 'no-deployments':
      return isAr
        ? 'لا توجد عمليات نشر إنتاجية (production) مسجَّلة للمشروع بعد.'
        : 'No production deployments found for this project yet.';
    case 'network-error':
    case 'vercel-unreachable':
      return isAr
        ? 'تعذّر الاتصال بخادم Vercel API — حاول إعادة الفحص.'
        : 'Could not reach the Vercel API — try checking again.';
    case 'projects-fetch-failed':
    case 'deployments-fetch-failed':
      return isAr
        ? 'فشل جلب بيانات المشاريع/النشر من Vercel API.'
        : 'Failed to load projects or deployments from the Vercel API.';
    default:
      break;
  }

  if (data.configured === true && data.state && data.state !== 'READY') {
    return isAr
      ? `حالة آخر نشر إنتاجي: ${data.state}`
      : `Latest production deployment state: ${data.state}`;
  }

  if (data.error) {
    return data.error;
  }

  return null;
}

/**
 * Resolves the UI status for Vercel deployment based strictly on a real
 * verification response from `/api/vercel`. Never claims "Live" without
 * `configured === true`, `state === 'READY'`, and a verified `url`.
 */
export function resolveVercelStatus(
  data: VercelStatusResponse | null,
  lang: Language
): ResolvedVercelStatus {
  const warning = buildDuplicateWarning(data?.duplicateProjects, lang);

  if (
    data &&
    data.configured === true &&
    data.state === 'READY' &&
    typeof data.url === 'string' &&
    data.url.startsWith('https://')
  ) {
    const shortSha =
      typeof data.commitSha === 'string' && data.commitSha.length >= 7
        ? data.commitSha.slice(0, 7)
        : null;
    return {
      isLive: true,
      label:
        lang === 'ar'
          ? `الإنتاج الحي نشط: ${data.url.replace(/^https?:\/\//, '')}`
          : `Production Live: ${data.url.replace(/^https?:\/\//, '')}`,
      url: data.url,
      detail: shortSha ? `commit: ${shortSha}` : null,
      warning,
    };
  }

  return {
    isLive: false,
    label: lang === 'ar' ? 'تعذّر التحقق' : 'Unable to verify',
    url: null,
    detail: buildStatusDetail(data, lang),
    warning,
  };
}
