import { describe, it, expect } from 'vitest';
import {
  getVercelRepoAction,
  resolveVercelStatus,
  VERCEL_PROJECT_DASHBOARD_URL,
} from '../src/lib/vercelStatus';
import { DEFAULT_REPO, INITIAL_CONNECTORS } from '../src/data/arenaData';

describe('resolveVercelStatus', () => {
  it('never shows Live when verification data is null or unconfigured', () => {
    const resNull = resolveVercelStatus(null, 'ar');
    expect(resNull.isLive).toBe(false);
    expect(resNull.label).toBe('تعذّر التحقق');
    expect(resNull.url).toBeNull();
    expect(resNull.detail).toBeNull();
    expect(resNull.warning).toBeNull();

    const resUnconfigured = resolveVercelStatus({ configured: false, error: 'missing-token' }, 'ar');
    expect(resUnconfigured.isLive).toBe(false);
    expect(resUnconfigured.label).toBe('تعذّر التحقق');
    expect(resUnconfigured.url).toBeNull();
    expect(resUnconfigured.detail).toContain('VERCEL_TOKEN');

    const resEn = resolveVercelStatus({ configured: false }, 'en');
    expect(resEn.isLive).toBe(false);
    expect(resEn.label).toBe('Unable to verify');
    expect(resEn.detail).toBeNull();
  });

  it('never shows Live when state is not READY or url is missing', () => {
    const resBuilding = resolveVercelStatus(
      { configured: true, state: 'BUILDING', url: 'https://celasay.vercel.app' },
      'ar'
    );
    expect(resBuilding.isLive).toBe(false);
    expect(resBuilding.label).toBe('تعذّر التحقق');
    expect(resBuilding.detail).toContain('BUILDING');

    const resErrorEn = resolveVercelStatus(
      { configured: true, state: 'ERROR', url: 'https://celasay.vercel.app' },
      'en'
    );
    expect(resErrorEn.isLive).toBe(false);
    expect(resErrorEn.detail).toContain('ERROR');

    const resNoUrl = resolveVercelStatus({ configured: true, state: 'READY' }, 'ar');
    expect(resNoUrl.isLive).toBe(false);
    expect(resNoUrl.label).toBe('تعذّر التحقق');
  });

  it('shows Live only when configured, READY, and https url is verified', () => {
    const res = resolveVercelStatus(
      {
        configured: true,
        state: 'READY',
        url: 'https://celasay.vercel.app',
        commitSha: '5c48ce68df3fee7ee2ad3ed21fb95c54afee6d2f',
      },
      'ar'
    );
    expect(res.isLive).toBe(true);
    expect(res.label).toContain('celasay.vercel.app');
    expect(res.url).toBe('https://celasay.vercel.app');
    expect(res.detail).toBe('commit: 5c48ce6');

    const resEn = resolveVercelStatus(
      { configured: true, state: 'READY', url: 'https://celasay.vercel.app' },
      'en'
    );
    expect(resEn.isLive).toBe(true);
    expect(resEn.label).toBe('Production Live: celasay.vercel.app');
    expect(resEn.detail).toBeNull();
  });

  it('explains structured diagnostic errors in both Arabic and English', () => {
    const codes: Array<[string, string, string]> = [
      ['forbidden', 'ADMIN_USER_IDS', 'ADMIN_USER_IDS'],
      ['missing-token', 'VERCEL_TOKEN', 'VERCEL_TOKEN'],
      ['scope-access-denied', 'VERCEL_TEAM_ID', 'VERCEL_TEAM_ID'],
      ['no-accessible-projects', 'VERCEL_TEAM_ID', 'VERCEL_TEAM_ID'],
      ['project-not-found', 'VERCEL_PROJECT_ID', 'VERCEL_PROJECT_ID'],
      ['no-deployments', 'production', 'No production deployments'],
      ['network-error', 'Vercel API', 'Vercel API'],
      ['vercel-unreachable', 'Vercel API', 'Vercel API'],
      ['projects-fetch-failed', 'Vercel API', 'Vercel API'],
      ['deployments-fetch-failed', 'Vercel API', 'Vercel API'],
      ['custom-upstream-error', 'custom-upstream-error', 'custom-upstream-error'],
    ];

    for (const [code, arFragment, enFragment] of codes) {
      expect(resolveVercelStatus({ configured: false, error: code }, 'ar').detail).toContain(
        arFragment
      );
      expect(resolveVercelStatus({ configured: false, error: code }, 'en').detail).toContain(
        enFragment
      );
    }
  });

  it('warns when duplicate Vercel projects share the same GitHub repository', () => {
    const ar = resolveVercelStatus(
      {
        configured: true,
        state: 'READY',
        url: 'https://celasay.vercel.app',
        duplicateProjects: ['celasay-m63k'],
      },
      'ar'
    );
    expect(ar.warning).toContain('celasay-m63k');

    const en = resolveVercelStatus(
      {
        configured: false,
        error: 'no-deployments',
        duplicateProjects: ['celasay-m63k'],
      },
      'en'
    );
    expect(en.warning).toContain('celasay-m63k');
  });

  it('the dashboard URL is a real Vercel path, never a mangled link', () => {
    // الحارس الذي كان غائبًا: القيمة القديمة كانت رابط GitHub أُزيلت منه `:` و`/`
    // و`.`، فمرّت من كل الفحوص لأن أحدًا لم يسأل عن *شكل* الرابط. القاعدة الآن:
    // الرابط يجب أن يطابق بنية اللوحة `/<seg1>/<seg2>`، وأن يكون الجزء الثاني
    // هو اسم المشروع نفسه — وهو ما يكشف `celapro2` بلا معرفة مسبقة بالحساب.
    expect(VERCEL_PROJECT_DASHBOARD_URL).toMatch(/^https:\/\/vercel\.com\/[a-zA-Z0-9_-]+\/celasay$/);
    expect(VERCEL_PROJECT_DASHBOARD_URL).not.toContain('httpsgithubcom');
    expect(VERCEL_PROJECT_DASHBOARD_URL).not.toContain('undefined');
    expect(VERCEL_PROJECT_DASHBOARD_URL).not.toContain('null');
    // `://` بعد المخطط يعني أن رابطًا لُصق داخل الرابط.
    expect(VERCEL_PROJECT_DASHBOARD_URL.slice('https://'.length)).not.toContain('://');

    // ولا نقطة في المقطع الأول: الـslug اسم حساب/فريق، لا نطاق.
    const segment = VERCEL_PROJECT_DASHBOARD_URL.split('/')[3];
    expect(segment).not.toContain('.');
  });

  it('links the default celasay repo to its existing dashboard instead of creating a duplicate import', () => {
    const defAr = getVercelRepoAction(DEFAULT_REPO, 'ar');
    expect(defAr.href).toBe(VERCEL_PROJECT_DASHBOARD_URL);
    expect(defAr.label).toContain('Vercel');

    const defEn = getVercelRepoAction(DEFAULT_REPO.toUpperCase(), 'en');
    expect(defEn.href).toBe(VERCEL_PROJECT_DASHBOARD_URL);
    expect(defEn.label).toBe('▲ Vercel Project');

    const otherAr = getVercelRepoAction('octocat/hello-world', 'ar');
    expect(otherAr.href).toContain('https://vercel.com/new/import?s=');
    expect(otherAr.href).toContain(encodeURIComponent('https://github.com/octocat/hello-world'));

    const otherEn = getVercelRepoAction('octocat/hello-world', 'en');
    expect(otherEn.label).toBe('▲ Deploy on Vercel');
  });

  it('does not hardcode a Live badge for vercel in INITIAL_CONNECTORS', () => {
    const vercel = INITIAL_CONNECTORS.find((c) => c.slug === 'vercel');
    expect(vercel).toBeDefined();
    expect(vercel?.liveResourceLabel).toBeUndefined();
    expect(vercel?.liveResourceUrl).toBeUndefined();
  });
});
