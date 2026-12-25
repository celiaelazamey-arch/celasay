// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import SystemMapPage from '@/app/system/map/page';
import nexusMap from '@/data/nexusMap.json';
import { SYSTEM_ARCHITECTURE } from '@/data/systemArchitecture';
import { SYSTEM_ARCHITECTURE_EVIDENCE } from '@/data/architectureEvidence';

const payload = {
  ok: true as const,
  identity: {
    repo: nexusMap.identity.repo,
    repoFiles: nexusMap.identity.repoFiles,
    driveManifestAt: nexusMap.identity.driveManifestAt,
    branch: 'arena/test-map',
    commit: null,
    commitSource: 'unknown',
    productionUrl: 'https://celasay.pro',
    healthPath: '/api/health',
  },
  counts: nexusMap.counts,
  rule: nexusMap.rule,
  architecture: SYSTEM_ARCHITECTURE,
  evidence: SYSTEM_ARCHITECTURE_EVIDENCE,
  entries: nexusMap.entries,
};

function installFetch(implementation: () => Response | Promise<Response>) {
  const fetchMock = vi.fn(implementation);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('/system/map — REST architecture explorer', () => {
  it('loads the protected Nexus REST resource without caching and renders the overview', async () => {
    const fetchMock = installFetch(async () => Response.json(payload));
    render(<SystemMapPage />);

    expect(await screen.findByRole('heading', { name: 'من الواجهة إلى الخدمات والبيانات' })).toBeTruthy();
    expect(screen.getByText('خريطة النظام بالكامل')).toBeTruthy();
    expect(screen.getByText('مسارات REST')).toBeTruthy();
    expect(screen.getByText('طلب الوكيل')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith('/api/nexus', {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
  });

  it('filters REST routes by text and by route group, showing access scope', async () => {
    installFetch(async () => Response.json(payload));
    render(<SystemMapPage />);
    await screen.findByRole('heading', { name: 'من الواجهة إلى الخدمات والبيانات' });

    fireEvent.click(screen.getByRole('tab', { name: 'REST API' }));
    expect(await screen.findByRole('heading', { name: 'كتالوج REST API' })).toBeTruthy();
    const search = screen.getByRole('textbox', { name: 'ابحث في REST API' });
    fireEvent.change(search, { target: { value: '/api/agent/queue/drain' } });
    expect(screen.getByText('/api/agent/queue/drain')).toBeTruthy();
    expect(screen.queryByText('/api/auth/signin')).toBeNull();
    expect(screen.getByText('سر مجدول أو مستخدم موثّق')).toBeTruthy();

    fireEvent.change(search, { target: { value: '' } });
    const groupFilter = screen.getByRole('combobox', { name: 'فلتر مجموعات API' });
    fireEvent.change(groupFilter, { target: { value: 'identity' } });
    expect(screen.getByText('/api/auth/signin')).toBeTruthy();
    expect(screen.queryByText('/api/agent')).toBeNull();

    fireEvent.change(groupFilter, { target: { value: 'workspace-data' } });
    fireEvent.change(search, { target: { value: '/api/supabase/purge' } });
    expect(screen.getByText('/api/supabase/purge')).toBeTruthy();
    expect(screen.getByText('GET: عام · حالة إعداد محدودة · POST: مستخدم موثّق')).toBeTruthy();
  });

  it('shows tables, the distinction between FK and app scope, integrations and live-health links', async () => {
    installFetch(async () => Response.json(payload));
    render(<SystemMapPage />);
    await screen.findByRole('heading', { name: 'من الواجهة إلى الخدمات والبيانات' });
    fireEvent.click(screen.getByRole('tab', { name: 'البيانات والتكاملات' }));

    expect(await screen.findByRole('heading', { name: 'مخطط البيانات' })).toBeTruthy();
    expect(screen.getByText('public.agent_sessions')).toBeTruthy();
    expect(screen.getByText('public.semantic_probe_daily')).toBeTruthy();
    // علاقة «نطاق تطبيقي» مرتين: response_cache وdrive_file_index — كلتاهما تُحذف بـ purge_user_data.
    expect(screen.getAllByText('نطاق تطبيقي · purge_user_data')).toHaveLength(2);
    expect(screen.getByText('Supabase')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'GET /api/health' })).toBeTruthy();
    expect(screen.getByText(/Gmail يقرأ وينشئ مسودات بلا إرسال/)).toBeTruthy();
  });

  it('labels Drive as a dated snapshot and Vercel as a README reference, not live inventory', async () => {
    installFetch(async () => Response.json(payload));
    render(<SystemMapPage />);
    await screen.findByRole('heading', { name: 'من الواجهة إلى الخدمات والبيانات' });
    fireEvent.click(screen.getByRole('tab', { name: 'ملفات المشروع' }));

    expect(await screen.findByText(/لقطة Drive مؤرخة في 12 ديسمبر 2026/)).toBeTruthy();
    expect(screen.getByText(/هذه ليست حالة حية/)).toBeTruthy();
    expect(screen.getByText(/مرجع README\.md فقط، لا جرد نشر أو مسارات منشورة/)).toBeTruthy();
  });

  it('renders evidence states and keeps unobserved CI/live claims Unknown', async () => {
    installFetch(async () => Response.json(payload));
    render(<SystemMapPage />);
    await screen.findByRole('heading', { name: 'من الواجهة إلى الخدمات والبيانات' });
    fireEvent.click(screen.getByRole('tab', { name: 'الأدلة والتحقق' }));

    expect(await screen.findByRole('heading', { name: 'سجل أدلة المعمارية' })).toBeTruthy();
    expect(screen.getByText('الخريطة غير معتمدة بعد')).toBeTruthy();
    expect(screen.getByText('صلاحيات semantic_probe_daily من كتالوج PostgreSQL')).toBeTruthy();
    expect(screen.getByText('نتيجة CI للالتزام نفسه على Node 24 و26')).toBeTruthy();
    expect(screen.getAllByText('لا يوجد تاريخ تحقق مسجل').length).toBeGreaterThan(0);
  });

  it('searches the complete path inventory and pages through results', async () => {
    installFetch(async () => Response.json(payload));
    render(<SystemMapPage />);
    await screen.findByRole('heading', { name: 'من الواجهة إلى الخدمات والبيانات' });
    fireEvent.click(screen.getByRole('tab', { name: 'ملفات المشروع' }));

    expect(await screen.findByRole('heading', { name: 'فهرس كامل لمسارات الشجرة' })).toBeTruthy();
    const total = nexusMap.entries.length.toLocaleString('en-US');
    expect(screen.getByText(`يعرض 60 من ${total} نتيجة مطابقة.`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /اعرض المزيد/ }));
    expect(screen.getByText(`يعرض 120 من ${total} نتيجة مطابقة.`)).toBeTruthy();

    const search = screen.getByRole('textbox', { name: 'ابحث في ملفات النظام' });
    fireEvent.change(search, { target: { value: 'src/app/api/nexus/route.ts' } });
    expect(screen.getByText('يعرض 1 من 1 نتيجة مطابقة.')).toBeTruthy();
    expect(screen.getByText('src/app/api/nexus/route.ts')).toBeTruthy();
  });

  it('offers sign-in for 401 and never shows the repository inventory to anonymous visitors', async () => {
    installFetch(async () => Response.json({ ok: false, error: 'unauthorized' }, { status: 401 }));
    render(<SystemMapPage />);

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('تسجيل الدخول مطلوب')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'الذهاب لتسجيل الدخول' }).getAttribute('href')).toBe('/');
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'فهرس كامل لمسارات الشجرة' })).toBeNull();
  });

  it('reports rate limiting and can recover from a transient failure via retry', async () => {
    const fetchMock = installFetch(async () => Response.json({ ok: false }, { status: 429 }));
    render(<SystemMapPage />);
    expect(await screen.findByText('تم تجاوز حد الطلبات مؤقتًا')).toBeTruthy();

    fetchMock.mockResolvedValueOnce(Response.json(payload));
    fireEvent.click(screen.getByRole('button', { name: 'أعد المحاولة' }));
    expect(await screen.findByRole('heading', { name: 'من الواجهة إلى الخدمات والبيانات' })).toBeTruthy();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it('treats malformed and unreachable responses as unavailable, with an explicit retry path', async () => {
    const fetchMock = installFetch(async () => { throw new TypeError('network unavailable'); });
    render(<SystemMapPage />);
    expect(await screen.findByText('تعذّر تحميل خريطة النظام')).toBeTruthy();

    fetchMock.mockResolvedValueOnce(Response.json({ ok: true, entries: [] }));
    fireEvent.click(screen.getByRole('button', { name: 'أعد المحاولة' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});

describe('/system/map — keyboard tabs', () => {
  it('supports RTL arrows, Home and End while keeping focus on the selected tab', async () => {
    installFetch(async () => Response.json(payload));
    render(<SystemMapPage />);
    await screen.findByRole('heading', { name: 'من الواجهة إلى الخدمات والبيانات' });

    const tabList = screen.getByRole('tablist', { name: 'أقسام خريطة النظام' });
    const overview = screen.getByRole('tab', { name: 'المشهد العام' });
    const api = screen.getByRole('tab', { name: 'REST API' });
    expect(overview.getAttribute('tabindex')).toBe('0');
    expect(api.getAttribute('tabindex')).toBe('-1');

    overview.focus();
    fireEvent.keyDown(tabList, { key: 'ArrowLeft' });
    expect(api.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(api);
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(
      'system-map-tab-api',
    );

    fireEvent.keyDown(tabList, { key: 'End' });
    const evidence = screen.getByRole('tab', { name: 'الأدلة والتحقق' });
    expect(evidence.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(evidence);

    fireEvent.keyDown(tabList, { key: 'Home' });
    expect(overview.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(overview);

    fireEvent.keyDown(tabList, { key: 'ArrowRight' });
    expect(evidence.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(evidence);
  });
});
