#!/usr/bin/env node
/**
 * `npm run verify:owner-settings` — read-only check of the four owner-only
 * settings. Prints PASS/FAIL per item and exits non-zero while any is missing.
 *
 * It never writes. This tool exists so the owner does not have to trust a
 * claim — the same principle as the rest of the repo.
 *
 * Two kinds of evidence, each with its own access requirement:
 *
 * - private reporting, topics, ruleset: `gh api` reads. The sandbox token is
 *   refused (403 Resource not accessible by integration) even though it reports
 *   admin:true, so these are effectively owner-run.
 * - Supabase signup: the project's PUBLIC auth settings endpoint, the same one
 *   the browser calls. No management token, but it needs outbound access to
 *   <ref>.supabase.co, which restricted sandboxes may not have.
 *
 * A check that cannot reach its evidence prints UNVERIFIED, never MANUAL — the
 * difference is 'we could not look' versus 'a human must look'.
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

// 4. Supabase self-signup — read from the project's public auth settings.
//
// The same unauthenticated endpoint the browser uses (`/auth/v1/settings`)
// answers `disable_signup`. No management token, nothing secret: if the web app
// can see it, a check can too. Reporting this as MANUAL was only ever true
// because it had not been tried this way. It stays UNVERIFIED when the sandbox
// has no outbound route to the project.
{
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const anonKey = (
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim();

  if (!supabaseUrl || !anonKey) {
    checks.push({
      name: 'Supabase self-signup disabled',
      pass: null,
      detail:
        'no SUPABASE_URL / publishable key in the environment — set them, or run with the project ref (see below)',
      fix: 'export NEXT_PUBLIC_SUPABASE_URL=… NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=… then re-run',
    });
  } else {
    try {
      const res = await fetch(`${supabaseUrl}/auth/v1/settings`, {
        headers: { apikey: anonKey },
        signal: AbortSignal.timeout(10_000),
      });
      const body = res.ok ? await res.json() : null;
      const disabled =
        body && typeof body.disable_signup === 'boolean' ? body.disable_signup : null;
      checks.push({
        name: 'Supabase self-signup disabled',
        pass: disabled === null ? null : disabled,
        detail:
          disabled === null
            ? `cannot read disable_signup (HTTP ${res.status})`
            : `disable_signup = ${disabled}`,
        fix: 'Supabase → Authentication → Sign In / Providers → Email → disable "Allow new users to sign up"',
      });
    } catch (err) {
      checks.push({
        name: 'Supabase self-signup disabled',
        pass: null,
        detail: `unreachable: ${String(err?.message ?? err).slice(0, 120)}`,
        fix: 'check network access to the Supabase project URL',
      });
    }
  }
}

let failed = 0;
for (const c of checks) {
  const mark = c.pass === true ? 'PASS' : c.pass === false ? 'FAIL' : 'UNVERIFIED';
  if (c.pass === false) failed += 1;
  console.log(`[${mark}] ${c.name} — ${c.detail}`);
  if (c.pass !== true) console.log(`        fix: ${c.fix}`);
}

console.log(
  failed === 0
    ? '\nAll readable checks pass.'
    : `\n${failed} owner setting(s) still missing — the repo is not ready for a public link.`
);
process.exit(failed === 0 ? 0 : 1);
