#!/usr/bin/env node
/**
 * `npm run verify:owner-settings` — read-only check of the four owner-only
 * settings. Prints PASS/FAIL per item and exits non-zero while any is missing.
 *
 * It never writes: enabling private reporting, topics, a ruleset, or Supabase
 * self-signup requires the account owner. This tool exists so the owner does
 * not have to trust a claim — the same principle as the rest of the repo.
 *
 * Requires `gh` authenticated with a token that can read repo settings.
 */
import { execFileSync } from 'node:child_process';

const REPO = 'celiaelazamey-arch/celasay';

const gh = (args) => {
  try {
    return { ok: true, out: execFileSync('gh', args, { encoding: 'utf8' }).trim() };
  } catch (err) {
    return { ok: false, out: String(err?.stderr ?? err?.message ?? 'error').trim() };
  }
};

const checks = [];

// 1. Private vulnerability reporting
{
  const r = gh(['api', `repos/${REPO}/private-vulnerability-reporting`]);
  const enabled = r.ok && /"enabled"\s*:\s*true/.test(r.out);
  checks.push({
    name: 'Private vulnerability reporting',
    pass: enabled,
    detail: r.ok ? r.out : `cannot read (${r.out.split('\n')[0]})`,
    fix: 'Settings → Security → Code security → Private vulnerability reporting → Enable',
  });
}

// 2. Topics
{
  const r = gh(['api', `repos/${REPO}/topics`]);
  const names = r.ok ? (JSON.parse(r.out).names ?? []) : [];
  checks.push({
    name: 'Topics',
    pass: names.length >= 5,
    detail: names.length ? `${names.length} set: ${names.join(', ')}` : 'none set',
    fix: 'gh api -X PUT repos/…/topics -f names[]=… (see docs/OWNER-SETTINGS.md §2)',
  });
}

// 3. Branch ruleset on the default branch
{
  const r = gh(['api', `repos/${REPO}/rulesets`]);
  let list = [];
  try {
    list = r.ok ? JSON.parse(r.out) : [];
  } catch {
    list = [];
  }
  checks.push({
    name: 'Ruleset on default branch',
    pass: list.length > 0,
    detail: list.length ? list.map((x) => x.name).join(', ') : 'none',
    fix: 'gh api -X POST repos/…/rulesets --input /tmp/main-ruleset.json (docs/OWNER-SETTINGS.md §3)',
  });
}

// 4. Supabase self-signup — cannot be read from here; report as manual.
checks.push({
  name: 'Supabase self-signup disabled',
  pass: null,
  detail: 'not verifiable from this environment (no Supabase management token)',
  fix: 'Supabase → Authentication → Sign In / Providers → Email → disable "Allow new users to sign up", then try a signup',
});

let failed = 0;
for (const c of checks) {
  const mark = c.pass === true ? 'PASS' : c.pass === false ? 'FAIL' : 'MANUAL';
  if (c.pass === false) failed += 1;
  console.log(`[${mark}] ${c.name} — ${c.detail}`);
  if (c.pass !== true) console.log(`        fix: ${c.fix}`);
}

console.log(
  failed === 0
    ? '\nAll readable checks pass. The manual item above still needs your confirmation.'
    : `\n${failed} owner setting(s) still missing — the repo is not ready for a public link.`
);
process.exit(failed === 0 ? 0 : 1);
