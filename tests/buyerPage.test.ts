import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The buyer page is a commercial promise, so it gets the same treatment as the
 * contract: the claims are checked against the tree, and the prices are checked
 * against the decision that was actually made.
 *
 * What this can catch: a page that drifts from the ledger, a feature that starts
 * working (or breaks) without the page noticing, and a price edited in one place
 * only. What it cannot catch: whether anyone will pay. That is not a test.
 */

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
const PAGE = 'docs/BUYER-PAGE.md';

describe('the buyer page tells the truth about what works', () => {
  it('exists and stays short enough to be read before paying', () => {
    expect(existsSync(join(process.cwd(), PAGE))).toBe(true);
    const lines = read(PAGE).split('\n').length;
    // A page nobody finishes is a page that hides things by length.
    expect(lines).toBeLessThan(140);
  });

  it('names the features that are off in production, instead of omitting them', () => {
    const page = read(PAGE);
    // These are measured off today: the service key and the encryption key are
    // not in Vercel Production. When they are added, this test fails and the
    // page must be updated — which is the point.
    const health = read('src/app/api/health/route.ts');
    expect(health).toContain('supabaseSyncConfigured');
    const syncConfigured = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!syncConfigured) {
      expect(page).toContain('المزامنة السحابية');
      expect(page).toContain('معطّلة في الإنتاج اليوم');
    }
    const tokenKey = process.env.TOKEN_ENCRYPTION_KEY;
    if (!tokenKey) {
      expect(page).toContain('الموصّلات');
      expect(page).toContain('مفتاح تشفير لم يُضف بعد');
    }
  });

  it('states the two things that have not been done at all', () => {
    const page = read(PAGE);
    // Neither exists anywhere in the repo; if one appears, this fails and the
    // page has to stop denying it.
    expect(existsSync(join(process.cwd(), 'docs/PRIVACY.md'))).toBe(false);
    expect(page).toContain('سياسة خصوصية منشورة');
    expect(page).toContain('لم يُجرَ');
  });

  it('quotes a suite size the tree can back', () => {
    const page = read(PAGE);
    // The precise count belongs to `npx vitest run`, which CI runs on this very
    // commit. What this guards is the property instead: the page quotes exactly
    // one headline number, and that number is never below what the readiness
    // tool can see. Pinning 682 here would make the guard go stale the next
    // time a test is added — the failure mode this repo already learned twice.
    const quoted = [...page.matchAll(/(\d{3,}) اختبارًا/g)].map((m) => Number(m[1]));
    expect(quoted).toHaveLength(1);
    const readiness = JSON.parse(
      execFileSync(
        'node',
        ['-e', "import('./tools/readinessScore.mjs').then(m=>console.log(JSON.stringify(m.computeReadiness())))"],
        { encoding: 'utf8' }
      )
    ).items.find((i: { id: string }) => i.id === 'tests') as { value: number };
    expect(readiness.value).toBeGreaterThan(0);
    expect(quoted[0]).toBeGreaterThanOrEqual(readiness.value);
    // A number this large would be a typo, not a suite.
    expect(quoted[0]).toBeLessThan(3000);
  });

  it('carries the prices that were decided, and no others', () => {
    const page = read(PAGE);
    expect(page).toContain('1,500 ج.م');
    expect(page).toContain('$50');
    expect(page).toContain('6,000 ج.م');
    expect(page).toContain('$200');
    // A price that appeared by accident is a price someone will be asked to
    // honour. $200 is the annual floor; anything else in dollars is a typo.
    const dollarAmounts = [...page.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]));
    expect(dollarAmounts.sort((a, b) => a - b)).toEqual([50, 200]);
  });

  it('sells with an invoice, never with a card', () => {
    const page = read(PAGE);
    expect(page).toContain('InstaPay');
    expect(page).toContain('لا بوابة دفع');
    // Repository rule, already enforced elsewhere: no payment data in any file.
    expect(page).not.toMatch(/\b(?:\d[ -]*?){13,16}\b/);
    expect(page).not.toMatch(/(01)[0-9]{9}/);
  });

  it('does not promise isolation it cannot deliver yet', () => {
    const page = read(PAGE);
    expect(page).toContain('ليست منصة سحابية متعددة المستأجرين');
    // The word SLA appears only where it is refused.
    const sla = page.match(/SLA/g) ?? [];
    expect(sla.length).toBe(1);
  });
});
