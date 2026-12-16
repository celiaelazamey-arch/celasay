import { expect, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { PREVIEW_HANDOFF_CHANNEL, PREVIEW_HANDOFF_KEY } from '../src/lib/previewBundle';

test.describe('Security headers & public health probe', () => {
  test('serves strict security headers and never wildcard CORS', async ({ request }) => {
    const res = await request.get('/');
    expect(res.status()).toBe(200);
    const h = res.headers();
    expect(h['access-control-allow-origin']).toBeUndefined();
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['x-frame-options']).toBe('SAMEORIGIN');
    expect(h['content-security-policy']).toContain("object-src 'none'");
    expect(h['content-security-policy']).toContain("frame-ancestors 'self'");
    expect(h['content-security-policy']).toContain("'strict-dynamic'");
    expect(h['content-security-policy']).toContain("'nonce-");
    const scriptDirective =
      h['content-security-policy']
        ?.split(';')
        .find((d) => d.trim().startsWith('script-src')) || '';
    expect(scriptDirective).not.toContain("'unsafe-inline'");
    expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(h['x-powered-by']).toBeUndefined();
  });

  test('/api/health reports readiness booleans without leaking secrets', async ({ request }) => {
    const res = await request.get('/api/health');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(typeof body.checks.distributedRateLimit).toBe('boolean');
    expect(typeof body.checks.supabaseSyncConfigured).toBe('boolean');
    const raw = JSON.stringify(body);
    expect(raw).not.toContain('sb_secret');
    expect(raw).not.toContain('service_role');
  });

  test('every protected API route fails closed (401/503) without a bearer token', async ({ request }) => {
    const calls = [
      () => request.post('/api/agent', { data: { prompt: 'hello' } }),
      () => request.post('/api/vercel', { data: { action: 'deploy' } }),
      () => request.post('/api/supabase', { data: { session: { id: 'x' } } }),
      () => request.get('/api/supabase'),
      () => request.get('/api/github'),
    ];
    for (const call of calls) {
      const res = await call();
      expect([401, 503]).toContain(res.status());
      const body = await res.json();
      expect(body.ok).toBe(false);
    }
  });
});

test.describe('SSR RTL, mandatory sign-in gate & responsive layout', () => {
  test('renders SSR dir="rtl" on <html> and gates the workspace behind sign-in', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('dialog')).toBeVisible();
    // Workspace composer must NOT be reachable to signed-out visitors.
    await expect(page.locator('textarea')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /إيقاف|Stop/ })).toHaveCount(0);
  });

  test('/system serves measured evidence, not claims', async ({ page }) => {
    // صفحة الأدلة يجب أن تكون **عامة**: عرض أرقام مقيسة لا يسرّب شيئًا، وإخفاؤها
    // خلف تسجيل الدخول يجعل «التحقق أهم من الثقة» مبدأً لغير المستخدم.
    const res = await page.goto('/system');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('حالة الحراس');

    // الرقم يُقرأ من ملف الدليل الملتزَم، لا من نصّ مكتوب بيد.
    const report = JSON.parse(
      readFileSync('docs/evidence/cvab-report.json', 'utf8')
    ) as { cases: { pass: boolean }[] };
    const passed = report.cases.filter((c) => c.pass).length;
    await expect(page.getByTestId('cvab-count')).toHaveText(
      `${passed} / ${report.cases.length} حالة`
    );

    // الحدود المكتوبة معروضة — لا تُخفى.
    await expect(page.getByText('نطاق مُعلن')).toBeVisible();
    await expect(page.getByText(/صفر انحدار مكتشَف/)).toBeVisible();
  });

  test('sign-in gate has no horizontal overflow on mobile viewports', async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith('mobile'), 'mobile project only');
    await page.goto('/');
    await expect(page.getByRole('dialog')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});

test.describe('Isolated /preview-tab XSS & network containment (P0 regression)', () => {
  test('untrusted preview HTML cannot read localStorage, touch parent, or make network calls', async ({
    page,
    context,
  }) => {
    await page.goto('/preview-tab');
    await expect(page.getByText(/No preview payload found/)).toBeVisible();

    const malicious = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; img-src data: blob:; base-uri 'none'"></head>
      <body><h1>demo</h1><script>
        try { window.top.__pwned = true; } catch (e) { window.name = 'blocked-top'; }
        try { localStorage.setItem('pwned', '1'); } catch (e) {}
        try { fetch('/api/health').then(r => r.json()).then(d => { document.body.dataset.leaked = 'yes'; }); } catch (e) {}
      </script></body></html>`;

    // Stage the exact handoff used by WorkspaceStudio (sessionStorage for
    // window.open + BroadcastChannel responder for fresh browsing contexts).
    await page.evaluate(
      ([key, channel, doc]) => {
        window.sessionStorage.setItem(key, doc);
        const bc = new BroadcastChannel(channel);
        bc.onmessage = (ev) => {
          if ((ev.data as { type?: string })?.type === 'preview-ready') {
            bc.postMessage({ type: 'preview-doc', doc });
            bc.close();
          }
        };
      },
      [PREVIEW_HANDOFF_KEY, PREVIEW_HANDOFF_CHANNEL, malicious] as const
    );

    let leakedNetworkCall = false;
    const tab = await context.newPage();
    tab.on('request', (req) => {
      if (req.url().includes('/api/health')) leakedNetworkCall = true;
    });
    await tab.goto('/preview-tab');

    // The host mounts the <iframe> asynchronously after the BroadcastChannel
    // handoff resolves — wait for the element before grabbing its Frame.
    const frameHandle = await tab.waitForSelector('iframe[title="Isolated Workspace Preview"]');
    const frame = await frameHandle.contentFrame();
    expect(frame).toBeTruthy();
    await expect(frame!.locator('h1')).toHaveText('demo');
    await tab.waitForTimeout(500);

    expect(await tab.evaluate(() => (window as unknown as { __pwned?: boolean }).__pwned)).toBeUndefined();
    expect(await tab.evaluate(() => window.localStorage.getItem('pwned'))).toBeNull();
    expect(await frame!.evaluate(() => document.body.dataset.leaked || '')).not.toBe('yes');
    expect(leakedNetworkCall).toBe(false);
    await tab.close();
  });
});

/**
 * سطح الموصلات: 24 مسارًا تحت /api/connectors، ومنها واجهة Workspace الموحّدة وعمليات GitHub.
 *
 * القائمة تُشتق من الشجرة نفسها لا من نسخة مكتوبة بيد، فأي مسار جديد يظهر هنا
 * تلقائيًا ويُفحص. الغرض إثبات أن «العقد الموحّد» ليس وعدًا في التوثيق: كل مسار
 * يفشل مغلقًا بلا جلسة، وما لا يُصدَّر له GET لا يهرب عبر طريقة أخرى.
 */
test.describe('Connector OAuth surface fails closed', () => {
  const connectorsRoot = 'src/app/api/connectors';

  function routeFiles(dir: string, acc: string[] = []): string[] {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = `${dir}/${entry.name}`;
      if (entry.isDirectory()) routeFiles(full, acc);
      else if (entry.name === 'route.ts') acc.push(full);
    }
    return acc;
  }

  const routes = routeFiles(connectorsRoot)
    .map((file) => ({
      file,
      path: `/api/${file.replace(/^src\/app\/api\//, '').replace(/\/route\.ts$/, '')}`,
      source: readFileSync(file, 'utf8'),
    }))
    .sort((a, b) => a.path.localeCompare(b.path));

  test('discovers the full connector surface (guards against a silently dropped route)', () => {
    expect(routes.length).toBe(24);
    expect(routes.map((r) => r.path)).toContain('/api/connectors/github/operations');
    expect(routes.map((r) => r.path)).toContain('/api/connectors/google-drive/status');
    expect(routes.map((r) => r.path)).toContain('/api/connectors/google-workspace');
  });

  // مسار يُصدّر POST فقط يردّ على GET بـ405 من الإطار نفسه — وهذا سلوك صحيح
  // ومُختبَر أدناه؛ لذلك هنا نفحص ما يستجيب لـGET فعلاً.
  const getRoutes = routes.filter((r) => /\bexport async function GET\b/.test(r.source));
  const postRoutes = routes.filter((r) => /\bexport async function POST\b/.test(r.source));

  test('every GET connector route rejects an anonymous request and never returns data', async ({ request }) => {
    for (const route of getRoutes) {
      const res = await request.get(route.path);
      expect([401, 503], `GET ${route.path} returned ${res.status()}`).toContain(res.status());
      const body = await res.json();
      expect(body.ok, `GET ${route.path} body.ok`).toBe(false);
      const raw = JSON.stringify(body);
      expect(raw).not.toMatch(/access_token|refresh_token|sb_secret_|service_role/);
    }
  });

  test('POST-only mutations do not leak through GET (405, not a silent 200)', async ({ request }) => {
    const postOnly = routes.filter(
      (r) => /\bexport async function POST\b/.test(r.source) && !/\bexport async function GET\b/.test(r.source)
    );
    expect(postOnly.length).toBeGreaterThan(0);
    for (const route of postOnly) {
      const res = await request.get(route.path);
      expect(res.status(), `GET ${route.path}`).toBe(405);
    }
  });

  test('every POST connector route rejects an anonymous write with the same fail-closed contract', async ({ request }) => {
    expect(postRoutes.length).toBeGreaterThanOrEqual(4);
    for (const route of postRoutes) {
      const res = await request.post(route.path, { data: { connector: 'linear' } });
      expect([401, 503], `POST ${route.path} returned ${res.status()}`).toContain(res.status());
      expect((await res.json()).ok).toBe(false);
    }
  });
});
