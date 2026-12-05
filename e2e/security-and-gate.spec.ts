import { expect, test } from '@playwright/test';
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

  test('sign-in gate renders with no console errors or failed resources', async ({ page, baseURL }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    const failedResources: string[] = [];

    page.on('pageerror', (err) => pageErrors.push(err.message));
    // Chrome logs a console error for every failed resource load, including the
    // intended 401/503 answers from the auth routes and the auto-requested
    // favicon. Those are not defects; everything else is.
    const isExpectedConsoleNoise = (text: string) =>
      /\/favicon\.ico/i.test(text) ||
      /Failed to load resource.*\b(401|503)\b/i.test(text) ||
      /\b(401|503)\b.*\/api\/auth\//i.test(text);

    page.on('console', (msg) => {
      if (msg.type() === 'error' && !isExpectedConsoleNoise(msg.text())) {
        consoleErrors.push(msg.text());
      }
    });
    page.on('response', (res) => {
      const url = res.url();
      const isSameOrigin = Boolean(baseURL) && url.startsWith(baseURL as string);
      // 401/503 are the intended fail-closed answers from the auth routes, not
      // defects. A missing favicon is also not a defect: browsers request it
      // automatically and the app never advertises one.
      const expectedFailClosed = res.status() === 401 || res.status() === 503;
      const isFavicon = /\/favicon\.ico$/i.test(url);
      if (isSameOrigin && !res.ok() && !expectedFailClosed && !isFavicon) {
        failedResources.push(`${res.status()} ${url}`);
      }
    });

    await page.goto('/');
    await expect(page.getByRole('dialog')).toBeVisible();
    // A fixed settle window instead of `networkidle`: networkidle is officially
    // discouraged by Playwright and can time out on any long-polling request,
    // which would fail this test for a reason unrelated to the gate.
    await page.waitForTimeout(2000);

    // Print what was collected before asserting: when this fails in CI the log
    // must name the offending message, otherwise the failure is undiagnosable
    // (which is exactly what happened on the first run of this test).
    if (pageErrors.length || consoleErrors.length || failedResources.length) {
      console.log('[gate-diagnostics]', JSON.stringify({ pageErrors, consoleErrors, failedResources }, null, 2));
    }

    expect(pageErrors, `uncaught errors: ${pageErrors.join(' | ')}`).toEqual([]);
    expect(consoleErrors, `console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
    expect(failedResources, `failed resources: ${failedResources.join(' | ')}`).toEqual([]);

    // The gate must be a real, usable surface: a heading, an email field and a
    // submit control — not an empty shell that merely has role="dialog".
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('textbox').first()).toBeVisible();
    await expect(dialog.getByRole('button').first()).toBeVisible();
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
