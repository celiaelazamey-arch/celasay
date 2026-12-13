import { expect, test } from '@playwright/test';

test('first workspace is provisioned with the expected identity, Drive remains optional', async ({ page }) => {
  let attempts = 0;
  let redirects = 0;
  await page.route('**/api/**', route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/api/auth/session') return route.fulfill({ json: { ok: true, user: { id: 'first-user' } } });
    if (path === '/api/supabase') {
      expect(req.headers()['x-expected-user']).toBe('first-user');
      if (req.method() === 'GET') return route.fulfill({ json: { sessions: [], provisioning: true } });
      expect(req.postDataJSON()).toEqual({ action: 'provision', lang: 'ar' });
      attempts++;
      return route.fulfill({ json: { ok: true, created: true, id: 'personal-workspace' } });
    }
    if (path.endsWith('/google-drive/status')) return route.fulfill({ json: { configured: true, connected: false } });
    if (path.endsWith('/connect')) redirects++;
    return route.fulfill({ status: 403, json: {} });
  });
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'المتابعة إلى Google' })).toHaveAttribute('href', '/api/connectors/google-drive/connect');
  await page.getByRole('button', { name: 'المتابعة دون ربط' }).click();
  await expect(page.locator('textarea').first()).toBeVisible();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('celasay:v2:first-user:workspace') || '{}').activeSessionId === 'personal-workspace');
  expect(attempts).toBe(1);
  expect(redirects).toBe(0);
});

test('short phone keeps Google and submit visible in Arabic and English', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.route('**/api/auth/session', route => route.fulfill({ json: { ok: true, user: null } }));
  await page.route('**/auth/v1/settings', route => route.fulfill({ json: { external: { google: true }, disable_signup: false } }));
  await page.goto('/');
  for (const name of ['English', 'العربية']) {
    await expect(page.getByRole('button', { name: /Google/ })).toBeInViewport({ ratio: 1 });
    await expect(page.locator('button[type="submit"]')).toBeInViewport({ ratio: 1 });
    await page.getByRole('button', { name }).click();
  }
});
