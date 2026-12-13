import { test, expect } from '@playwright/test';

test('shared browser: A → B → A, cross-tab signout and legacy quarantine', async ({ page, context }) => {
  let id: string | null = 'account-a';
  // Never send synthetic sessions or workspace contents to real API handlers.
  await context.route('**/api/**', route => route.fulfill({ status: 403, json: {} }));
  await context.route('**/api/auth/session', route => route.fulfill({
    json: { ok: true, user: id ? { id, email: `${id}@example.invalid` } : null },
  }));
  await context.route('**/api/supabase**', route => route.fulfill({ json: { sessions: [] } }));
  await context.route('**/auth/v1/settings', route => route.fulfill({ json: { external: {} } }));
  const marker = page.getByText('QA-ACCOUNT-A', { exact: true });
  const chat = page.locator('textarea').first();
  await page.goto('/');
  await expect(chat).toBeVisible();
  await page.waitForFunction(() => localStorage.getItem('celasay:v2:account-a:workspace'));
  await page.goto('/system');
  await page.evaluate(() => {
    const key = 'celasay:v2:account-a:workspace';
    const state = JSON.parse(localStorage.getItem(key)!);
    state.sessions[0].title = 'QA-ACCOUNT-A';
    localStorage.setItem(key, JSON.stringify(state));
    delete state.account;
    localStorage.setItem('celasay_arena_state_v1', JSON.stringify(state));
  });
  await page.goto('/');
  await expect(marker).toHaveCount(1);
  id = 'account-b';
  await page.reload();
  await expect(chat).toBeVisible();
  await expect(marker).toHaveCount(0);
  await page.waitForFunction(() => localStorage.getItem('celasay:v2:account-b:workspace'));
  expect(await page.evaluate(() => localStorage.getItem('celasay:v2:account-b:workspace'))).not.toContain('QA-ACCOUNT-A');
  id = 'account-a';
  await page.reload();
  await expect(marker).toHaveCount(1);
  const second = await context.newPage();
  await second.goto('/');
  await expect(second.getByText('QA-ACCOUNT-A', { exact: true })).toHaveCount(1);
  id = null;
  await second.reload();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(marker).toHaveCount(0);
  await expect(chat).toHaveCount(0);
});
