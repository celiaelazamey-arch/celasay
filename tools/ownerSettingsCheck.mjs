#!/usr/bin/env node
/**
 * `npm run verify:owner-settings` — read-only check of the four owner-only
 * settings. Prints PASS/FAIL/UNVERIFIED per item and exits:
 *   0 = every readable item passes and nothing was skipped
 *   1 = an owner setting is genuinely missing
 *   2 = at least one item could not be measured ("not read" is not "fine").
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
import { pathToFileURL } from 'node:url';

const REPO = 'celiaelazamey-arch/celasay';

/**
 * Turn a `gh api` read into a verdict without lying about it.
 *
 * This is the same bug the Production environment check already fixed: an
 * unreadable item is UNVERIFIED (null), not FAIL. Before 2026-12-12, private
 * reporting and topics passed `r.ok && …`, so a 403 — the steady state of this
 * sandbox's token, documented in docs/OWNER-SETTINGS.md §8 — printed
 * "[FAIL] Private vulnerability reporting — cannot read (403 …)". The tool
 * asserted the setting was missing from the one outcome where it had not
 * looked. Ruleset check had the same shape and was silently *passing* a read
 * it never made.
 *
 * `discriminate` is pure so the three outcomes are tested, not hoped for.
 */
export function discriminate(read, interpret) {
  if (!read || read.ok !== true) {
    const first = String(read?.out ?? read?.output ?? 'error').split('\n')[0];
    const unread = /HTTP 404|\b404\b/i.test(first);
    return unread
      ? { known: false, unread, detail: `not available (${first})` }
      : { known: false, unread: true, detail: `cannot read (${first})` };
  }
  let parsed;
  try {
    parsed = JSON.parse(read.out);
  } catch {
    return { known: false, unread: true, detail: 'unreadable response (not JSON)' };
  }
  return { known: true, unread: false, ...interpret(parsed) };
}

const gh = (args) => {
  try {
    return { ok: true, out: execFileSync('gh', args, { encoding: 'utf8' }).trim() };
  } catch (err) {
    return { ok: false, out: String(err?.stderr ?? err?.message ?? 'error').trim() };
  }
};

/**
 * قرار المالك 2026-12-26: توقيع الالتزامات على `main` **مفروض**. هذه الدالة النقية
 * تقيس هل الفرض حاصل فعلًا، بدل أن تُكرر النص.
 *
 * الفرق الذي يهم: قاعدة `required_signatures` كانت **نشطة نصيًّا** بينما خمسة رؤوس
 * PR مدموجة كلها `verified=false · reason=unsigned` (قياس 2026-12-26) — أي أن
 * «القاعدة موجودة» ليست دليل «الفرض حاصل». لذلك يُقاس الاثنان معًا، ويُكتب الفشل
 * باسمه: الفرض غير حاصل = FAIL، لا UNVERIFIED. ما لا يمكن قراءته وحده هو UNVERIFIED.
 *
 * @param rulesetDetails قواعد protectBranch المفصّلة (أو null إن لم تُقرأ)
 * @param heads رؤوس PRs مدموجة: [{ pr, verified, reason }]
 */
export function evaluateCommitSigning(rulesetDetails, heads) {
  const name = 'Commit signing enforced on main';
  const fix =
    'owner: add a verified signing key to the account, then `git -c gpg.format=ssh -c user.signingkey=… commit -S`; ' +
    'prove it with `gh api repos/…/commits/<sha> --jq .commit.verification.verified` = true (docs/OWNER-SETTINGS.md §12)';

  if (!Array.isArray(rulesetDetails)) {
    return { name, pass: null, detail: 'rulesets unreadable — enforcement not measured', fix };
  }

  const ruleActive = rulesetDetails.some(
    (d) => d?.enforcement === 'active'
      && Array.isArray(d?.rules)
      && d.rules.some((r) => r?.type === 'required_signatures'),
  );
  if (!ruleActive) {
    return {
      name,
      pass: false,
      detail: 'no ACTIVE ruleset on the default branch carries `required_signatures`',
      fix,
    };
  }

  const measured = Array.isArray(heads) ? heads.filter((h) => h && h.pr) : [];
  if (measured.length === 0) {
    return { name, pass: null, detail: 'rule active, but 0 merged PR heads could be read', fix };
  }

  const unsigned = measured.filter((h) => h.verified !== true);
  if (unsigned.length > 0) {
    const list = unsigned.slice(0, 6).map((h) => `#${h.pr}(${h.reason || 'unverified'})`).join(' ');
    return {
      name,
      pass: false,
      detail: `rule active but NOT enforced: ${unsigned.length}/${measured.length} merged PR heads unsigned (${list})`,
      fix,
    };
  }

  return {
    name,
    pass: true,
    detail: `rule active and enforced on the last ${measured.length} merged PR heads (all verified)`,
    fix,
  };
}

async function collectChecks() {
  const checks = [];

  // 1. Private vulnerability reporting
  {
    const r = gh(['api', `repos/${REPO}/private-vulnerability-reporting`]);
    const v = discriminate(r, (body) => ({
      pass: body?.enabled === true,
      detail: `enabled=${body?.enabled === true}`,
    }));
    checks.push({
      name: 'Private vulnerability reporting',
      pass: v.known ? v.pass : null,
      detail: v.known ? v.detail : v.detail,
      fix: 'Settings → Security → Code security → Private vulnerability reporting → Enable',
    });
  }

  // 2. Topics
  {
    const r = gh(['api', `repos/${REPO}/topics`]);
    const v = discriminate(r, (body) => {
      const names = Array.isArray(body?.names) ? body.names : [];
      return {
        pass: names.length >= 5,
        detail: names.length ? `${names.length} set: ${names.join(', ')}` : 'none set',
      };
    });
    checks.push({
      name: 'Topics',
      pass: v.known ? v.pass : null,
      detail: v.detail,
      fix: 'gh api -X PUT repos/…/topics -f names[]=… (see docs/OWNER-SETTINGS.md §2)',
    });
  }

  // 3. Branch ruleset on the default branch
  {
    const r = gh(['api', `repos/${REPO}/rulesets`]);
    // The old shape defaulted an unreadable list to `[]` and then reported
    // "none" — a FAIL — for the same 403 that means "not read". Worse, an
    // unreadable read was indistinguishable from an empty one in the output.
    const v = discriminate(r, (body) => {
      const list = Array.isArray(body) ? body : [];
      return {
        pass: list.length > 0,
        detail: list.length ? list.map((x) => x?.name).filter(Boolean).join(', ') : 'none',
      };
    });
    checks.push({
      name: 'Ruleset on default branch',
      pass: v.known ? v.pass : null,
      detail: v.detail,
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

  // 6. Commit signing — decision (2026-12-26): enforced. Read-only measurement.
  {
    const list = gh(['api', `repos/${REPO}/rulesets`]);
    let details = null;
    if (list.ok) {
      try {
        const ids = (JSON.parse(list.out) || []).map((x) => x?.id).filter(Boolean);
        details = ids
          .map((id) => {
            const one = gh(['api', `repos/${REPO}/rulesets/${id}`]);
            if (!one.ok) return null;
            try { return JSON.parse(one.out); } catch { return null; }
          })
          .filter(Boolean);
      } catch {
        details = null;
      }
    }

    let heads = [];
    const closed = gh(['api', `repos/${REPO}/pulls?state=closed&sort=updated&direction=desc&per_page=20`]);
    if (closed.ok) {
      try {
        const merged = (JSON.parse(closed.out) || []).filter((pr) => pr?.merged_at).slice(0, 5);
        heads = merged
          .map((pr) => {
            const c = gh(['api', `repos/${REPO}/commits/${pr.head?.sha}`]);
            if (!c.ok) return null;
            try {
              const body = JSON.parse(c.out);
              return {
                pr: pr.number,
                verified: body?.commit?.verification?.verified === true,
                reason: body?.commit?.verification?.reason ?? 'unknown',
              };
            } catch { return null; }
          })
          .filter(Boolean);
      } catch {
        heads = [];
      }
    }

    checks.push(evaluateCommitSigning(details, heads));
  }

  // 5. Production GitHub Environment locked to `main`
  {
    const envRes = gh(['api', `repos/${REPO}/environments/Production`]);
    let policiesRes = null;
    if (envRes.ok && /"custom_branch_policies"\s*:\s*true/.test(envRes.out)) {
      policiesRes = gh([
        'api',
        `repos/${REPO}/environments/Production/deployment-branch-policies`,
      ]);
    }
    checks.push(evaluateProductionEnvironment(envRes, policiesRes));
  }

  return checks;
}

/**
 * تقييم حتمي لسياسة فروع بيئة `Production` في GitHub (دالة نقية قابلة للاختبار).
 *
 * - `pass: true` ⟵ البيئة مقيدة إما بـ`protected_branches: true`، أو بـ`custom_branch_policies: true`
 *   مع قائمة سياسات غير فارغة تقتصر حصراً على `main`.
 * - `pass: false` ⟵ البيئة غير موجودة (404)، أو `deployment_branch_policy === null`،
 *   أو تسمح بفرع غير `main` (مثل `*` أو `arena/*`)، أو قائمة السياسات فارغة.
 * - `pass: null` ⟵ تعذّرت القراءة (403 / انقطاع شبكة / JSON تالف) ⟵ `UNVERIFIED`.
 *
 * @param {{ ok: boolean, out?: string } | null | undefined} envResult
 * @param {{ ok: boolean, out?: string } | null | undefined} [policiesResult]
 */
export function evaluateProductionEnvironment(envResult, policiesResult = null) {
  const fix =
    'gh api -X PUT repos/…/environments/Production + POST …/deployment-branch-policies -f name=main -f type=branch (docs/OWNER-SETTINGS.md §3-ب)';
  if (!envResult || !envResult.ok) {
    const msg = String(envResult?.out ?? 'error').split('\n')[0];
    if (/HTTP 404|\b404\b/i.test(msg)) {
      return {
        name: 'Production environment restricted to main',
        pass: false,
        detail: 'environment "Production" does not exist',
        fix,
      };
    }
    return {
      name: 'Production environment restricted to main',
      pass: null,
      detail: `cannot read (${msg})`,
      fix,
    };
  }

  let envObj;
  try {
    envObj = JSON.parse(envResult.out);
  } catch {
    return {
      name: 'Production environment restricted to main',
      pass: null,
      detail: 'cannot parse environment JSON',
      fix,
    };
  }

  const policy = envObj?.deployment_branch_policy ?? null;
  if (!policy) {
    return {
      name: 'Production environment restricted to main',
      pass: false,
      detail: 'deployment_branch_policy = null (any branch can enter Production)',
      fix,
    };
  }

  if (policy.protected_branches === true && policy.custom_branch_policies !== true) {
    return {
      name: 'Production environment restricted to main',
      pass: true,
      detail: 'protected_branches = true',
      fix,
    };
  }

  if (policy.custom_branch_policies === true) {
    if (!policiesResult || !policiesResult.ok) {
      const msg = String(policiesResult?.out ?? 'error').split('\n')[0];
      return {
        name: 'Production environment restricted to main',
        pass: null,
        detail: `custom_branch_policies = true, but branch list unreadable (${msg})`,
        fix,
      };
    }
    let parsed;
    try {
      parsed = JSON.parse(policiesResult.out);
    } catch {
      return {
        name: 'Production environment restricted to main',
        pass: null,
        detail: 'cannot parse deployment-branch-policies JSON',
        fix,
      };
    }
    const branches = Array.isArray(parsed?.branch_policies)
      ? parsed.branch_policies.map((b) => String(b?.name ?? '')).filter(Boolean)
      : [];
    const mainOnly = branches.length > 0 && branches.every((b) => b === 'main');
    return {
      name: 'Production environment restricted to main',
      pass: mainOnly,
      detail: branches.length
        ? `custom_branch_policies: [${branches.join(', ')}]`
        : 'custom_branch_policies = true, but 0 branch rules configured',
      fix,
    };
  }

  return {
    name: 'Production environment restricted to main',
    pass: false,
    detail: 'neither protected_branches nor custom_branch_policies is enabled',
    fix,
  };
}

/**
 * القرار من الحصيلة — دالة نقية، لأن الحارس يجب أن يستطيع الفشل.
 *
 * ثلاثة نتائج لا نتيجتان:
 * - `0` كل ما أمكن قراءته سليم، ولا بند غير مقروء.
 * - `1` إعداد مالك ناقص فعلاً (FAIL مقيس).
 * - `2` **لم يُقس** بند واحد على الأقل.
 */
export function summarize(checks) {
  const failed = checks.filter((c) => c.pass === false).length;
  const unverified = checks.filter((c) => c.pass === null || c.pass === undefined).length;

  let line;
  if (failed > 0) {
    line = `${failed} owner setting(s) still missing — the repo is not ready for a public link.`;
    if (unverified > 0) line += ` (${unverified} could not be read)`;
  } else if (unverified > 0) {
    // لا نقول «كل ما يُقرأ سليم» ثم نصمت عن أنه لم يُقرأ. الجملة تسمّي الاثنين.
    line = `no failures among readable checks, but ${unverified} could not be read — not a clean pass.`;
  } else {
    line = 'All readable checks pass.';
  }

  const code = failed > 0 ? 1 : unverified > 0 ? 2 : 0;
  return { failed, unverified, line, code };
}

async function main() {
  const checks = await collectChecks();
  for (const c of checks) {
    const mark = c.pass === true ? 'PASS' : c.pass === false ? 'FAIL' : 'UNVERIFIED';
    console.log(`[${mark}] ${c.name} — ${c.detail}`);
    if (c.pass !== true) console.log(`        fix: ${c.fix}`);
  }

  const verdict = summarize(checks);
  console.log(`\n${verdict.line}`);
  return verdict.code;
}

// يُشغَّل كأمر فقط عند الاستدعاء المباشر: الاختبارات تستورد الدوال النقية وحدها.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(await main());
}
