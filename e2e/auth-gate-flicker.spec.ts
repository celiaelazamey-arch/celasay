import { expect, test } from '@playwright/test';

const workspace = '.celasay-app, textarea';
const loading = 'جارٍ التحقق من الجلسة';

function deferredSession() {
  let release!: (id: string | null) => void;
  const response = new Promise<string | null>(resolve => { release = resolve; });
  return { response, release };
}

test('does not mount the workspace before session resolution, including on refocus', async ({ page }) => {
  let session = deferredSession();
  await page.route('**/api/**', route => route.fulfill({ json: { sessions: [] } }));
  await page.route('**/api/auth/session', async route => {
    const id = await session.response;
    await route.fulfill({ json: { ok: true, user: id ? { id } : null } });
  });

  // Record even short-lived insertions by the server HTML or by hydration.
  await page.addInitScript(selector => {
    const observer = new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof Element && (node.matches(selector) || node.querySelector(selector))) {
            document.documentElement.setAttribute('data-e2e-workspace-mounted', 'true');
          }
        }
      }
    });
    observer.observe(document, { childList: true, subtree: true });
  }, workspace);

  const initialRequest = page.waitForRequest('**/api/auth/session');
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await initialRequest;
  await expect(page.getByLabel(loading)).toBeVisible();
  await expect(page.locator(workspace)).toHaveCount(0);
  await expect(page.locator('[data-e2e-workspace-mounted]')).toHaveCount(0);
  session.release('fixture-account');
  await expect(page.locator('.celasay-app')).toBeVisible();
  await expect(page.locator('[data-e2e-workspace-mounted]')).toHaveCount(1);

  session = deferredSession();
  const focusRequest = page.waitForRequest('**/api/auth/session');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await focusRequest;
  await expect(page.getByLabel(loading)).toBeVisible();
  await expect(page.locator(workspace)).toHaveCount(0);
  session.release(null);
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.locator(workspace)).toHaveCount(0);
});
