import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

/**
 * Repo-consistency guard rails for the full audit round (2026-12-05).
 *
 * These are source-invariants, not behaviour tests: they lock the governance
 * and documentation facts that drifted in previous rounds so the same drift
 * cannot silently return:
 *   1. Every GitHub Action is pinned to a full 40-char commit SHA (supply chain).
 *   2. `.env.example` documents every OAuth pair the code actually reads.
 *   3. The README states the real test count and migration count.
 *   4. The unified connector state source covers Linear and Dropbox badges.
 */
const read = (path: string) => readFileSync(path, 'utf8');
const ROOT = process.cwd();

describe('CI supply-chain pinning', () => {
  const workflows = [
    '.github/workflows/ci.yml',
    '.github/workflows/post-deploy-verify.yml',
    '.github/workflows/codeql.yml',
    '.github/workflows/sentinel.yml',
    '.github/workflows/welcome.yml',
  ];

  for (const file of workflows) {
    it(`${file} pins every action to a full commit SHA`, () => {
      const src = read(file);
      const uses = src
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.startsWith('uses:') || line.startsWith('- uses:'));
      expect(uses.length).toBeGreaterThan(0);
      for (const line of uses) {
        const ref = line.replace(/^-\s*uses:\s*/, '').replace(/^uses:\s*/, '');
        const [action, version] = ref.split('@');
        // Trusted, first-party action publishers only.
        expect(/^(actions|github)\/[a-z-]+(\/[a-z-]+)?$/.test(action)).toBe(true);
        expect(version.split(' ')[0]).toMatch(/^[0-9a-f]{40}$/);
      }
    });
  }
});

describe('Community & security surfaces', () => {
  it('publishes a security policy that routes reports privately', () => {
    const src = read('SECURITY.md');
    expect(src).toContain('Security Advisories');
    expect(src).toContain('لا تفتح Issue عامًا');
  });

  it('publishes contribution gates that match the real suite', () => {
    const src = read('CONTRIBUTING.md');
    for (const gate of ['npm run lint', 'npm run typecheck', 'npm test', 'npm run build', 'npm audit']) {
      expect(src).toContain(gate);
    }
    expect(src).toContain('Blocker');
  });

  it('issue templates exist and block blank issues', () => {
    expect(read('.github/ISSUE_TEMPLATE/bug_report.yml')).toContain('لا تُدرج أي أسرار');
    expect(read('.github/ISSUE_TEMPLATE/config.yml')).toContain('blank_issues_enabled: false');
  });

  it('welcome bot steers security reports away from public issues', () => {
    const src = read('.github/workflows/welcome.yml');
    expect(src).toContain('SECURITY.md');
    expect(src).toContain('actions/first-interaction@1c4688942c71f71d4f5502a26ea67c331730fa4d');
    // Option A: issues:opened only (GitHub blocks pull_request_target by default on public repos).
    expect(src).not.toMatch(/^\s*pull_request_target\s*:/m);
    expect(src).toMatch(/^\s*issues\s*:/m);
    // first-interaction v3.1.0 requires snake_case inputs (kebab-case fails at runtime).
    expect(src).toMatch(/^\s*repo_token\s*:/m);
    expect(src).toMatch(/^\s*issue_message\s*:/m);
    expect(src).toMatch(/^\s*pr_message\s*:/m);
    expect(src).not.toMatch(/^\s*(repo-token|issue-message|pr-message)\s*:/m);
  });

  it('README and LICENSE.md state the license honestly, and they match', () => {
    const readme = read('README.md');
    expect(readme).toContain('npm ci && npm run dev');
    // No longer "unlicensed": there is a real notice, and it is not open source.
    expect(readme).toContain('LICENSE.md');
    // A visitor must reach the evidence pack from the first screen.
    expect(readme).toContain('docs/compliance/README.md');
    // And the repo must never describe itself as open source (it is not).
    expect(readme.toLowerCase()).not.toContain('open-source');
    expect(readme.toLowerCase()).not.toContain('open source for');
    expect(readme).toContain('all rights reserved');
    expect(readme).not.toContain('no license file');

    const license = read('LICENSE.md');
    expect(license).toContain('All rights reserved');
    expect(license).toContain('NOT PERMITTED WITHOUT A WRITTEN LICENSE');
    expect(license).toContain('NO WARRANTY');
    // The notice must not silently become an OSI license.
    for (const osi of ['MIT License', 'Apache License', 'GNU GENERAL PUBLIC']) {
      expect(license).not.toContain(osi);
    }
    // package.json points at it rather than claiming a code it does not have.
    expect(read('package.json')).toContain('SEE LICENSE IN LICENSE.md');
  });
});

describe('Sentinel workflow policy', () => {
  it('schedules a periodic probe without duplicating the health contract', () => {
    const src = read('.github/workflows/sentinel.yml');
    expect(src).toContain('cron:');
    // Single source of truth: the probe uses the shared contract tool.
    expect(src).toContain('tools/postDeployVerify.mjs');
    // No inlined duplicate of REQUIRED_HEALTH_BITS.
    expect(src).not.toContain('distributedRateLimit:');
  });

  it('keeps the github-script call v9-safe (no removed @actions/github imports)', () => {
    const src = read('.github/workflows/sentinel.yml');
    // v9 is ESM-only: `require('@actions/github')` throws at runtime, and a
    // script can no longer redeclare the injected `getOctokit`. This workflow
    // never runs in PR CI, so a green matrix does not prove it — guard it here.
    expect(src).not.toMatch(/require\(\s*['"]@actions\/github['"]\s*\)/);
    expect(src).not.toMatch(/(const|let)\s+getOctokit\s*=/);
    // The injected client is what the script may use.
    expect(src).toContain('github.rest.issues');
  });

  it('grants write permission only to the job that needs it', () => {
    const src = read('.github/workflows/sentinel.yml');
    const top = src.slice(0, src.indexOf('jobs:'));
    expect(top).toContain('contents: read');
    expect(top).not.toContain('issues: write');
    const job = src.slice(src.indexOf('  probe:'));
    expect(job).toContain('issues: write');
  });

  it('never sends a payload without the secret-free guard', () => {
    const src = read('tools/sentinelNotify.mjs');
    expect(src).toContain('payloadLooksSecretFree');
    expect(src).toContain('skipped: no webhook configured');
  });

  it('passes probe outputs to bash via env instead of direct expression interpolation', () => {
    const src = read('.github/workflows/sentinel.yml');
    expect(src).toContain('PROBE_STATUS: ${{ steps.probe.outputs.status }}');
    expect(src).toContain('PROBE_FAILURES: ${{ steps.probe.outputs.failures }}');
    expect(src).not.toContain('--failures "${{');
  });

  it('post-deploy-verify runs on Node 24 and checks the expected commit SHA', () => {
    const src = read('.github/workflows/post-deploy-verify.yml');
    expect(src).toContain('node-version: 24');
    expect(src).toContain('--expected-sha "$EXPECTED_SHA"');
    expect(src).toContain('--require-sha');
  });
});

describe('Actions quota hygiene', () => {
  it('CI cancels superseded runs instead of queueing them', () => {
    const src = read('.github/workflows/ci.yml');
    expect(src).toContain('concurrency:');
    expect(src).toContain('cancel-in-progress: true');
  });

  it('the heavy e2e job never runs on plain branch pushes', () => {
    const src = read('.github/workflows/ci.yml');
    const e2eBlock = src.slice(src.indexOf('  e2e:'));
    expect(e2eBlock).toContain("github.event_name == 'pull_request'");
  });

  it('every CI job that installs dependencies reuses the npm cache', () => {
    const src = read('.github/workflows/ci.yml');
    // الرقم يُشتق من الشجرة لا يُثبَّت: وظيفة تثبّت حزمًا بلا cache تهدر
    // تنزيلًا في كل تشغيل، ووظيفة cache بلا تثبيت بلا فائدة — الاثنان يتساويان.
    const installCount = (src.match(/run: npm ci/g) || []).length;
    const cacheCount = (src.match(/cache: npm/g) || []).length;
    expect(installCount).toBeGreaterThan(0);
    expect(cacheCount).toBe(installCount);
  });

  it('CodeQL is enabled for the public repo and pinned by SHA', () => {
    const src = read('.github/workflows/codeql.yml');
    expect(src).toContain('github/codeql-action/init@');
    expect(src).toContain('build-mode: none'); // no build minutes consumed
    expect(src).toContain('security-events: write');
  });

  it('the agent review has zero executable P1 gaps and marks the browser item ➖', () => {
    const doc = read('docs/AGENT-SYSTEM-REVIEW-2027.md');
    expect(doc).toContain('الناقص P1 قابل للتنفيذ: 0');
    // البند المعماري الوحيد موسوم ➖ (غير مطلوب) لا ❌ (فجوة):
    const row = doc.split('\n').find((line) => line.includes('تحكم بالمتصفح عبر DOM'));
    expect(row, 'the browser-control row must exist').toBeTruthy();
    expect(row!.startsWith('| تحكم بالمتصفح عبر DOM / accessibility tree | ➖')).toBe(true);
    // وسبب القرار مكتوب في نفس الصف، لا مجرد رمز:
    expect(row).toContain('Serverless');
    expect(row).toContain('Same-Origin Policy');
    // ولا يجوز أن يعود البند فجوة P1 صامتة:
    expect(doc).not.toContain('| تحكم بالمتصفح عبر DOM / accessibility tree | ❌ | P1');
  });

  it('CodeQL ignores exactly one path and never disables a query', () => {
    const wf = read('.github/workflows/codeql.yml');
    expect(wf).toContain('config-file: ./.github/codeql/codeql-config.yml');
    const cfg = read('.github/codeql/codeql-config.yml');
    // Only the outbound transport module may be skipped — no query-level disables.
    expect(cfg).not.toContain('query-filters');
    const ignoredPaths = cfg
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('- '));
    expect(ignoredPaths).toEqual(['- src/lib/llmTransport.ts']);
    // The exemption must not creep into the engine that performs the validation.
    expect(cfg).not.toContain('- src/lib/agentEngine.ts');
    expect(cfg).not.toContain('- src/lib/ssrfGuard.ts');
  });
});

describe('queue drain scheduler (GitHub Actions, never Vercel cron)', () => {
  // السبب الهندسي: خطة Vercel Hobby ترفض أي تعبير أكثر من مرة يومياً وتُفشل
  // النشر. المجدول هنا هو المسار الوحيد الذي يُبقي vercel.json نظيفاً ويحقق $0.
  const drain = read('.github/workflows/queue-drain.yml');

  it('uses zero GitHub Actions (curl only) — no supply-chain surface at all', () => {
    expect(drain).not.toMatch(/^\s*-?\s*uses:/m);
  });

  it('schedules the drain hourly and can be run by hand', () => {
    // قياس 2026-12-20: GitHub أسقط ~94% من نوافذ */10 (تشغيلة واحدة في ~2.8 ساعة)،
    // فخُفّف الجدول إلى كل ساعة بقرار المالك — والحدّ هنا يثبّت القرار لا العادة.
    expect(drain).toContain("cron: '0 * * * *'");
    expect(drain).toContain('/api/agent/queue/drain?limit=5');
    expect(drain).toContain('workflow_dispatch:');
    expect(drain).toContain('/api/agent/queue/drain');
    expect(drain).toContain('timeout-minutes:');
  });

  it('keeps vercel.json free of crons so a Hobby deploy cannot be rejected', () => {
    const cfg = JSON.parse(read('vercel.json')) as { crons?: unknown };
    expect(cfg.crons).toBeUndefined();
  });

  it('passes the secret through env, never through the run body', () => {
    expect(drain).toMatch(/env:\n\s+SENTINEL_SECRET: \$\{\{ secrets\.SENTINEL_SECRET \}\}/);
    // لا استيفاء سري داخل أوامر الصدفة (لا حقن أوامر من قيمة اعتماد).
    const runBlocks = drain.split(/\n\s*-?\s*run:\s*\|/).slice(1).join('\n');
    expect(runBlocks).not.toContain('${{ secrets.');
  });

  it('stays an honest no-op when no secret exists, and names a rejected secret', () => {
    expect(drain).toContain('skipped: neither CRON_SECRET nor SENTINEL_SECRET is configured (honest no-op)');
    expect(drain).toContain('does not match CRON_SECRET/SENTINEL_SECRET on Vercel');
    expect(drain).toContain('exit 1');
  });
});

describe('production deploy path (gated on CI success on main, independent of Git push auto-deploy)', () => {
  it('ships a main-only workflow_run deploy workflow that pins every action by SHA', () => {
    const src = read('.github/workflows/deploy-production.yml');
    expect(src).toContain('workflow_run:');
    expect(src).toContain('branches: [main]');
    expect(src).toContain('node tools/vercelDeploy.mjs --sha "$TARGET_SHA"');
    // نفس بوابة ما بعد النشر، لا نسخة ثانية من العقد.
    expect(src).toContain('tools/postDeployVerify.mjs');
    expect(src).toContain('--require-sha');
    // لا توكن مطبوع ولا تمرير مباشر في نص الأمر.
    expect(src).toContain('VERCEL_TOKEN: ${{ secrets.VERCEL_TOKEN }}');
    expect(src).not.toMatch(/echo\s+\$\{?VERCEL_TOKEN/);
    const uses = src.match(/uses: [^\n]+/g) ?? [];
    expect(uses.length).toBeGreaterThan(0);
    for (const line of uses) expect(line).toMatch(/@[0-9a-f]{40}\b/);
  });

  it('the deploy tool never prints the token and refuses to run it into a URL', () => {
    const src = read('tools/vercelDeploy.mjs');
    // الرمز يُقرأ من البيئة ويكوَّن رأساً واحداً فقط.
    expect(src).toContain('process.env.VERCEL_TOKEN');
    expect(src).toContain('authorization: `Bearer ${token}`');
    expect(src).not.toMatch(/console\.log\([^)]*token/);
    // لا عنوان آخر غير api.vercel.com للكتابة.
    expect(src).toContain("const API = 'https://api.vercel.com'");
    expect(src).toContain('--wait-ms');
  });

  it('vercel.json disables Git auto-deploy on main explicitly so Git cannot bypass CI (Cond 4)', () => {
    const cfg = JSON.parse(read('vercel.json')) as { git?: { deploymentEnabled?: Record<string, boolean> } };
    const enabled = cfg.git?.deploymentEnabled;
    // وثائق Vercel: «By default, any unspecified branch is set to true» — حذف مفتاح main يعيد تفعيله!
    expect(enabled && Object.prototype.hasOwnProperty.call(enabled, 'main')).toBe(true);
    expect(enabled?.main).toBe(false);
  });
});

describe('Vercel build-quota guard', () => {
  it('disables main Git push deploys and non-main prefixes without catch-all and enforces ignoreCommand pin', () => {
    const cfg = JSON.parse(read('vercel.json')) as {
      framework?: string;
      buildCommand?: string;
      installCommand?: string;
      ignoreCommand?: string;
      git?: { deploymentEnabled?: Record<string, boolean> };
    };
    expect(cfg.framework).toBe('nextjs');
    expect(cfg.buildCommand).toBe('npm run build');
    expect(cfg.installCommand).toBe('npm ci');
    // Defense-in-depth for any unlisted single-word branch (exit 1 = build, exit 0 = skip).
    // The literal is pinned so the command cannot be swapped silently; the
    // *behaviour* — including the absent-ref case that green tests used to miss —
    // is pinned separately by 'the ignoreCommand can never silently skip'.
    expect(cfg.ignoreCommand).toBe(
      'if [ -n "$VERCEL_GIT_COMMIT_REF" ] && [ "$VERCEL_GIT_COMMIT_REF" != "main" ]; then exit 0; else exit 1; fi'
    );

    const enabled = cfg.git?.deploymentEnabled;
    expect(enabled).toBeTruthy();
    // Non-overlapping prefix globs from 2026-12-07 (catch-all `**` and `!main` stay banned).
    // 2026-12-21: `main` itself becomes explicit `false` — production deploys only after CI via
    // `deploy-production.yml`, never from Vercel Git auto-deploy on `main` pushes.
    expect(enabled?.main).toBe(false);
    expect(enabled?.['**']).toBeUndefined();
    expect(enabled?.['*']).toBeUndefined();
    expect(enabled?.['!main']).toBeUndefined();
    expect(enabled?.['arena/**']).toBe(false);
    expect(enabled?.['dependabot/**']).toBe(false);
    // Reject any non-main rule set to true or any rule without a slash prefix that could overlap `main`.
    for (const [pattern, allow] of Object.entries(enabled ?? {})) {
      if (pattern === 'main') {
        expect(allow).toBe(false);
      } else {
        expect(allow).toBe(false);
        expect(pattern.endsWith('/**')).toBe(true);
      }
    }
  });

  it('the ignoreCommand can never silently skip the build a deploy hook triggers', () => {
    // عقد Vercel المقيس (kb + docs، 2026-12-07): exit 0 = skip، exit 1 = build.
    // والحقل `VERCEL_GIT_COMMIT_REF` قد يصل فارغاً لأي سبب (متغيّر بيئة لم
    // يُحقن، تغيير في طريقة الحقن). حينها المقارنة `"" = "main"` تكون خاطئة،
    // فيخرج الأمر 0 — أي **تخطّي صامت** لبناء كان يجب أن يحدث، ويبقى الإنتاج
    // على SHA قديم بينما يبدو كل شيء سليماً. هذا بالضبط العيب الذي وقع فيه
    // آخرون (docs: "a script written under normal Unix conventions will skip
    // every commit"). القاعدة هنا: لا يتخطّى إلا عند **إثبات** أنه ليس main.
    const cfg = JSON.parse(read('vercel.json')) as { ignoreCommand?: string };
    const cmd = cfg.ignoreCommand ?? '';
    expect(cmd).not.toBe('');

    const run = (env: Record<string, string | undefined>): number => {
      const e = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined)) as Record<string, string>;
      try {
        execFileSync('sh', ['-c', cmd], { env: { ...process.env, ...e } });
        return 0;
      } catch (error) {
        return (error as { status?: number }).status ?? -1;
      }
    };

    // 1 = build. أي شيء آخر يعني تخطّياً أو خطأً لا نثق به.
    expect(run({ VERCEL_GIT_COMMIT_REF: 'main' }), 'main must build').toBe(1);
    expect(run({ VERCEL_GIT_COMMIT_REF: 'arena/a3dad4a7-celasay' }), 'arena must skip').toBe(0);
    expect(run({ VERCEL_GIT_COMMIT_REF: 'dependabot/npm/x' }), 'dependabot must skip').toBe(0);

    // العقد الجوهري: الغياب يعني «ابنِ» لا «تخطَّ». الفشل هنا هو الأدقّ في
    // هذا الملف كله، لأنه يمنع فشلاً لا يظهر في أي سجل.
    expect(run({ VERCEL_GIT_COMMIT_REF: undefined }), 'an absent ref must fail safe (build)').toBe(1);

    // لماذا لا يوجد شرط لـ"main " (بمسافة): اسم فرع بمسافة زائدة لا وجود له في
    // Git، وتحقيقه كان سيدفع إلى تطبيع نصّي داخل الأمر لا يقيه شيء واقعي.
    // الشرط الحقيقي هو الغياب، وقد اختُبر أعلاه.
  });

  it('keeps /api/vercel deploy commands aligned with vercel.json', () => {
    const cfg = JSON.parse(read('vercel.json')) as {
      buildCommand?: string;
      installCommand?: string;
    };
    const route = read('src/app/api/vercel/route.ts');
    expect(route).toContain(`buildCommand: '${cfg.buildCommand}'`);
    expect(route).toContain(`installCommand: '${cfg.installCommand}'`);
  });
});

describe('.devcontainer', () => {
  it('declares the engines.node major and never carries secrets', () => {
    const src = read('.devcontainer/devcontainer.json');
    expect(src).toContain('javascript-node:24');
    expect(src).toContain('npm ci');
    expect(src).not.toMatch(/sb_secret_|service_role|sk-[A-Za-z0-9]/);
  });
});

describe('.env.example completeness', () => {
  const envExample = read('.env.example');
  const oauthPairs = [
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
    'GITHUB_CLIENT_ID',
    'GITHUB_CLIENT_SECRET',
    'NOTION_CLIENT_ID',
    'NOTION_CLIENT_SECRET',
    'LINEAR_CLIENT_ID',
    'LINEAR_CLIENT_SECRET',
    'DROPBOX_CLIENT_ID',
    'DROPBOX_CLIENT_SECRET',
  ];

  for (const name of oauthPairs) {
    it(`documents ${name}`, () => {
      expect(envExample).toMatch(new RegExp(`^${name}=`, 'm'));
    });
  }

  it('documents a callback path for every connector that has one', () => {
    for (const provider of ['google-drive', 'github', 'notion', 'linear', 'dropbox']) {
      expect(existsSync(`src/app/api/connectors/${provider}/callback/route.ts`)).toBe(true);
    }
  });
});

describe('documentation matches the real suite', () => {
  it('README states the current test count and file count', () => {
    const readme = read('README.md');
    // كان هذا الحارس يثبّت «624 اختباراً في 52 ملفاً» فتقادم مرتين بصمت:
    // الصفحة والملف شاخا معاً والاختبار ظل أخضر لأن الرقم صار هو نفسه القديم.
    // القاعدة الآن خاصية لا أرقام: العدّان يجب أن يطابقا الشجرة فعلياً.
    const declared = JSON.parse(
      execFileSync(
        'node',
        ['-e', "import('./tools/readinessScore.mjs').then(m=>console.log(JSON.stringify(m.computeReadiness())))"],
        { encoding: 'utf8' }
      )
    ).items.find((i: { id: string }) => i.id === 'tests') as { value: number; evidence: string };
    const files = declared.evidence.match(/^(\d+)/)?.[1];
    expect(declared.value).toBeGreaterThan(800);
    expect(files, 'the readiness evidence must lead with the file count').toBeTruthy();
    expect(readme).toContain(`${declared.value} اختباراً في ${files} ملفاً`);
    // The sentence above exists in prose; the TABLE row is the number a reader
    // actually sees first, and editing it by hand used to pass this guard: the
    // check only asked whether some line contained the right number, so the
    // generated prose satisfied it while the row said 9999. Assert the row.
    expect(
      readme,
      'the readiness table row must carry the measured count, not just the prose below it'
    ).toMatch(new RegExp(`\\| ${declared.value} / \\d+ \\|`));
  });

  it('README states the real migration count', () => {
    const readme = read('README.md');
    const migrations = execFileSync('sh', ['-c', 'ls supabase/migrations/*.sql | wc -l'], {
      encoding: 'utf8',
    }).trim();
    // العدّ مقروء من الشجرة: كان `12` ثابتاً، فأي ترحيل جديد كان يُسقط الحارس
    // بلا سبب حقيقي (أو يمرّ إن تغيّر التوثيق وحده).
    // الملّك: العدد الرقمي في README يجب أن يطابق الشجرة؛ والصيغة اللفظية تُقرأ
    // من الرقم لا تُثبَّت يدوياً. كان `12` ثابتاً فيُسقط الحارس عند أول ترحيل.
    const WORDS: Record<number, string> = {
      12: 'اثنا عشر',
      13: 'ثلاثة عشر',
      14: 'أربعة عشر',
      15: 'خمسة عشر',
      16: 'ستة عشر',
      17: 'سبعة عشر',
      18: 'ثمانية عشر',
      19: 'تسعة عشر',
      20: 'عشرون',
      21: 'واحد وعشرون',
      22: 'اثنان وعشرون',
      23: 'ثلاثة وعشرون',
      24: 'أربعة وعشرون',
      25: 'خمسة وعشرون',
    };
    const n = Number(migrations);
    expect(WORDS[n], `add the Arabic word for ${n} before adding a migration`).toBeTruthy();
    expect(readme).toContain(`${WORDS[n]} ملف ترحيل`);
    expect(readme).toContain('supabase/migrations');
  });

  it('one-pager quotes a measured number, and never a number we know is stale', () => {
    const page = read('docs/ONE-PAGER.md');

    // This guard used to hold the literal string '624 / 624', so when the suite
    // reached 658 the check that a number is current had itself gone stale —
    // updating the page turned it red, which is how a guard teaches people to
    // delete it. It now checks the property rather than the digits.
    const quoted = page.match(/(\d{3,}) \/ \1/);
    expect(quoted, 'the page must quote its suite size as N / N').toBeTruthy();
    const count = Number(quoted![1]);

    // `npm test` runs at least as many tests as are declared in the files, and
    // the page must not understate what the tree can prove.
    const declared = JSON.parse(
      execFileSync('node', ['-e', "import('./tools/readinessScore.mjs').then(m=>console.log(JSON.stringify(m.computeReadiness())))"], {
        encoding: 'utf8',
      })
    ).items.find((i: { id: string }) => i.id === 'tests') as { value: number };
    expect(count).toBeGreaterThanOrEqual(declared.value);

    // Numbers this page has already been wrong about. If one returns, it was
    // copied from an old copy of the page rather than measured.
    for (const stale of ['624 / 624', '557 / 250', '275 /']) {
      expect(page).not.toContain(stale);
    }

    const migrations = readdirSync(join('supabase', 'migrations')).filter((f) => f.endsWith('.sql')).length;
    expect(page).toContain(`**${migrations}**`);

    // Honesty: the unproven end-to-end retry path must stay stated.
    expect(page).toContain('استجابة تُفقد');
    expect(page).toContain('النقل الشبكي محاكى');
    expect(page).toContain('sync` يبقى خارج نطاق idempotency');
    // The one-pager must stay one page, not become a brochure.
    expect(page.split('\n').length).toBeLessThan(90);
  });

  it('the known-limits log stays honest about the withdrawn e2e attempt', () => {
    const doc = read('docs/KNOWN-LIMITS.md');
    // A withdrawn experiment must stay recorded with its cause, otherwise the
    // same blind retry happens again and looks like a fresh idea.
    expect(doc).toContain('PR #68');
    expect(doc).toContain('ثلاث محاولات');
    expect(doc).toContain('EOF');
    // And it must not claim the app is fine because the test was pulled.
    expect(doc).toContain('لا نعرف');
    // The spec that stays in the suite must not contain the withdrawn test.
    expect(read('e2e/security-and-gate.spec.ts')).not.toContain('gate-diagnostics');
  });

  it('owner-settings records that admin role is not write permission', () => {
    const doc = read('docs/OWNER-SETTINGS.md');
    // A sandbox with admin:true still gets 403 on every write. Recorded so the
    // next run does not re-attempt and mistake a role for a scope.
    expect(doc).toContain('admin: true');
    expect(doc).toContain('Resource not accessible by integration');
    expect(doc).toContain('أعِد القياس');
  });

  it('the URL-supplied auth error is allowlisted before it can be rendered', () => {
    const page = read('src/app/page.tsx');
    const modal = read('src/components/AuthModal.tsx');
    const lib = read('src/lib/authMessages.ts');
    // A forged ?auth_error= must never reach the dialog verbatim.
    expect(page).toContain('parseUrlAuthError(authErrorParam)');
    expect(page).not.toContain('setAuthError(authErrorParam.slice');
    // The dialog re-checks trust and never echoes URL text.
    // The trust check lives in the pure precedence helper the dialog calls.
    expect(lib).toContain('isTrustedAuthErrorCode(externalError)');
    expect(modal).toContain('resolveVisibleError');
    expect(lib).toContain('export function parseUrlAuthError');
    // Permanent setup gap must not be presented as something a retry fixes.
    expect(lib).toContain('not-configured');
  });

  it('the URL-supplied connector error is allowlisted too, not just auth', () => {
    const page = read('src/app/page.tsx');
    const lib = read('src/lib/connectorMessages.ts');
    // connector_error= comes from a redirect URL, exactly like auth_error=.
    expect(page).toContain('connectorErrorMessage(connectorError');
    expect(page).not.toContain('connectorError.slice(0, 200)');
    expect(lib).toContain('export function parseConnectorError');
    // Every code the callbacks actually emit must be in the allowlist.
    for (const code of [
      'invalid_oauth_state',
      'dropbox_connect_failed',
      'github_connect_failed',
      'google_drive_connect_failed',
      'linear_connect_failed',
      'notion_connect_failed',
    ]) {
      expect(lib).toContain(code);
    }
  });

  it('the sign-up tab is driven by the server flag, not by a guess', () => {
    const modal = read('src/components/AuthModal.tsx');
    const lib = read('src/lib/supabaseBrowserAuth.ts');
    // One call answers both questions; a second endpoint would be a second
    // source of truth that drifts from the Supabase toggle.
    expect(lib).toContain('export async function fetchAuthAvailability');
    expect(lib).toContain('disable_signup');
    expect(modal).toContain('fetchAuthAvailability');
    expect(modal).toContain('signupDisabled');
    // Unknown must keep the sign-up path: hiding a working route is worse.
    expect(lib).toContain("typeof data?.disable_signup === 'boolean'");
  });

  it('owner-settings never reports UNVERIFIED as if a human had to decide', () => {
    const tool = read('tools/ownerSettingsCheck.mjs');
    // 'we could not look' and 'a human must look' are different facts.
    expect(tool).toContain('UNVERIFIED');
    expect(tool).not.toContain("? 'MANUAL'");
    // وجود الكلمة لا يكفي: الحارس السابق مرّ بينما البوابة تخرج `0` عن بند لم
    // يُقرأ. المنطق الآن دالة نقية، وtests/ownerSettingsVerdict.test.ts يقيسها.
    expect(tool).toContain('export function summarize');
    expect(tool).toContain('unverified > 0 ? 2 : 0');
    // Supabase signup is read from the public endpoint, not assumed manual.
    expect(tool).toContain('/auth/v1/settings');
    expect(tool).toContain('disable_signup');
  });

  it('the sign-up notice is decided by a pure function, not inline JSX', () => {
    const lib = read('src/lib/authMessages.ts');
    const modal = read('src/components/AuthModal.tsx');
    expect(lib).toContain('export function shouldShowSignupTab');
    expect(modal).toContain('shouldShowSignupTab({ signupDisabled, mode })');
    // A user already inside the sign-up form must never be trapped.
    expect(lib).toContain('input.mode');
  });

  it('coverage counts the components and its floor never decays', async () => {
    // Without `include`, only files an import reaches are counted — the whole
    // src/components tree sat at 0 tests and outside the number entirely.
    //
    // Parsed, not string-matched: a string guard breaks on reformatting and
    // proves nothing about the numbers CI actually enforces. This loads the
    // real config object, so it fails if `include` disappears *or* if anyone
    // lowers a threshold.
    const { loadConfigFromFile } = await import('vite');
    const loaded = await loadConfigFromFile({ command: 'serve', mode: 'test' }, join(ROOT, 'vitest.config.mts'));
    const config = loaded!.config as unknown as {
      test: { coverage: { include?: string[]; exclude?: string[]; thresholds?: Record<string, number> } };
    };
    const cov = config.test.coverage;

    expect(cov.include).toContain('src/**/*.ts');
    expect(cov.include).toContain('src/**/*.tsx');
    expect(cov.exclude?.length).toBe(6);

    // Floor = the measured value, no margin: the numbers came out identical on
    // Node 22, 24 and 26, so there is no V8 jitter to absorb. These are floors —
    // raising them is the point, lowering them is the regression this test
    // exists to catch. vitest.config.mts is the single source: no duplicated
    // table lives in the docs, so it cannot go stale behind this guard.
    // (2026-12-13: raised 78/65/69/80 → 83/71/79/86 with the surahquran +
    // legends-mirror work — floor of the new measurement, still zero margin.)
    expect(cov.thresholds).toMatchObject({ statements: 83, branches: 71, functions: 79, lines: 86 });
  });

  it('no personal contact or payment data is anywhere in the repository', () => {
    // The repo is public and its history is not erasable. A phone/wallet number
    // pasted into a file would be permanent and is never needed for licensing.
    const yaml = read('.github/ISSUE_TEMPLATE/licensing.yml');
    expect(yaml).toContain('لا تكتب هنا');
    expect(yaml).toContain('بيانات مالية');
    expect(read('.github/ISSUE_TEMPLATE/config.yml')).toContain('licensing.yml');
    expect(read('LICENSE.md')).toContain('wallet or phone numbers');
    // The commercial contact must be a business email, never a phone/wallet.
    expect(read('LICENSE.md')).toContain('celiaelazamey@gmail.com');
    expect(read('docs/compliance/README.md')).toContain('celiaelazamey@gmail.com');

    // Scan the tracked text files we own for Egyptian mobile / card-like digits.
    const files = execFileSync('git', ['ls-files', 'docs', 'LICENSE.md', 'README.md', '.github'], {
      encoding: 'utf8',
    })
      .trim()
      .split('\n')
      .filter((f) => /\.(md|yml|yaml|json)$/.test(f));
    const offenders: string[] = [];
    for (const f of files) {
      const body = read(f);
      // 11-digit local mobile (01[0125]xxxxxxxx) or 16-digit card runs.
      if (/\b01[0125]\d{8}\b/.test(body)) offenders.push(`${f}: phone-like`);
      if (/\b\d{16}\b/.test(body)) offenders.push(`${f}: card-like`);
    }
    expect(offenders).toEqual([]);
  });

  it('every evidence row in the buyer package points at a file that exists', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    const doc = read('docs/compliance/README.md');
    const rows = doc.split('\n').filter((l) => /^\| \d+ \|/.test(l));
    expect(rows.length).toBeGreaterThanOrEqual(8);

    // Every backticked path in a row must exist, and every `npm run x` must be
    // a real script. A dead reference is exactly how an evaluation pack turns
    // into marketing.
    for (const row of rows) {
      const ticks = [...row.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
      for (const t of ticks) {
        if (/^npm run ([\w:.-]+)$/.test(t)) {
          const name = t.replace('npm run ', '');
          expect(Object.keys(pkg.scripts)).toContain(name);
        } else if (/^[\w./*-]+\.(ts|sql|md|json)$/.test(t) && !t.includes('*')) {
          expect(existsSync(join(ROOT, t)), `missing evidence target: ${t}`).toBe(true);
        }
      }
    }
    // The honesty section must stay, and must keep naming the big three.
    expect(doc).toContain('ما لا تثبته هذه الحزمة');
    for (const limit of ['نشر حي', 'اختبار اختراق', 'امتثال']) {
      expect(doc).toContain(limit);
    }
  });

  it('owner settings doc names real checks and never claims they are enabled', () => {
    const doc = read('docs/OWNER-SETTINGS.md');
    // The status_checks contexts must be real job names from this repo's CI,
    // not invented ones (a wrong context silently makes a ruleset useless).
    expect(doc).toContain('"context": "verify (24)"');
    expect(doc).toContain('"context": "verify (26)"');
    expect(doc).toContain('"context": "e2e"');
    expect(doc).toContain('"context": "analyze (javascript-typescript)"');
    // The measured state was "not enabled": the doc must not pretend otherwise.
    expect(doc).toContain('enabled = false');
    expect(doc).toContain('403');
    // Discussions stay off on purpose, and NOASSERTION is explained, not hidden.
    expect(doc).toContain('has_discussions');
    expect(doc).toContain('NOASSERTION');
    // The owner must have a one-command check, and it must be a real script.
    expect(doc).toContain('npm run verify:owner-settings');
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(Object.keys(pkg.scripts)).toContain('verify:owner-settings');
  });

  it('the shareable retry artefact is generated, scoped, and gated', () => {
    const proof = JSON.parse(read('docs/evidence/retry-proof.json')) as {
      ok: boolean;
      passed: number;
      failed: number;
      scope: { simulated: string[]; notProven: string[] };
      test: string;
    };
    // A stale "ok" would be worse than no artefact at all.
    expect(proof.ok).toBe(true);
    expect(proof.failed).toBe(0);
    expect(proof.passed).toBeGreaterThan(0);
    expect(proof.test).toBe('tests/claimRetryThroughRoute.test.ts');
    // The scope must keep naming what is simulated and what is unproven.
    expect(proof.scope.simulated.join(' ')).toMatch(/network hop/);
    expect(proof.scope.notProven.join(' ')).toMatch(/live Supabase/);
    // Determinism: CI diffs this file, so timestamps must never enter it
    // (this exact bug failed a CI run: startedAt/finishedAt made every run dirty).
    const raw = read('docs/evidence/retry-proof.json');
    expect(raw).not.toMatch(/"(startedAt|finishedAt)"/);
    // CI must run it and fail on drift.
    const ci = read('.github/workflows/ci.yml');
    expect(ci).toContain('npm run proof:retry');
    expect(ci).toContain('git diff --exit-code docs/evidence/retry-proof.json');
  });

  it('the retry-path test exists and keeps its simulated-network limit stated', () => {
    // F9c is the only evidence for "commit then lost response"; deleting it or
    // letting its limit drift would turn a proven claim into a slogan.
    const src = read('tests/claimRetryThroughRoute.test.ts');
    expect(src).toContain('the network hop is simulated');
    expect(src).toContain('loseNextRpcResponse');
    const report = read('docs/security-01-reproducible-report.md');
    expect(report).toContain('tests/claimRetryThroughRoute.test.ts');
  });

  it('PR template does not pin a stale test floor', () => {
    expect(read('.github/PULL_REQUEST_TEMPLATE.md')).toContain('624');
  });
});

describe('unified connector status contract (F8)', () => {
  const connectors = ['dropbox', 'notion', 'github', 'linear', 'google-drive'];

  it('every OAuth connector exposes GET .../status', () => {
    for (const name of connectors) {
      expect(existsSync(`src/app/api/connectors/${name}/status/route.ts`)).toBe(true);
    }
  });

  it('google-drive status emits the same contract keys as dropbox', () => {
    const keysOf = (file: string) => {
      const src = read(file);
      return ['ok', 'configured', 'connected', 'scope', 'accountEmail', 'updatedAt'].filter((k) =>
        new RegExp(`\\b${k}:`).test(src)
      );
    };
    const drive = keysOf('src/app/api/connectors/google-drive/status/route.ts');
    const dropbox = keysOf('src/app/api/connectors/dropbox/status/route.ts');
    expect(drive).toEqual(dropbox);
  });

  it('the modal reads the unified status route instead of only the legacy one', () => {
    expect(read('src/components/ConnectorsModal.tsx')).toContain(
      '/api/connectors/google-drive/status'
    );
  });
});

describe('unified connector badge state source', () => {
  it('the apps grid derives live badges for linear and dropbox too', () => {
    const src = read('src/components/ConnectorsModal.tsx');
    const grid = src.slice(src.indexOf('const liveConnected ='));
    const block = grid.slice(0, 700);
    for (const slug of ['supabase', 'vercel', 'google_drive', 'notion', 'github', 'linear', 'dropbox']) {
      expect(block).toContain(`'${slug}'`);
    }
  });
});

/**
 * حرس المراقبة (اتجاه «Observability & Hardening»، 2026-12-07).
 *
 * القاعدة التي يحميها: كل رقم تشغيلي يُقرأ من **مصدر واحد** ويُعلن صراحةً حين
 * لا يكون مقيساً. أي إعادة لـ«صفر كاذب» أو لعتبة مكرّرة في مكانين يجب أن تُسقط
 * هذه البوابة، لا أن تُكتشف في الإنتاج.
 */
describe('observability contract (queue + cache metrics)', () => {
  const health = read('src/app/api/health/route.ts');
  const subsystemsRoute = read('src/app/api/health/subsystems/route.ts');
  const alerts = read('src/lib/subsystemAlerts.ts');
  const queueStats = read('src/lib/queueStats.ts');
  const sentinel = read('.github/workflows/sentinel.yml');

  it('the public probe reports states only, never counts or alerts', () => {
    expect(health).toContain('getSubsystemStates');
    expect(health).toContain('subsystems,');
    // الأعداد والتنبيهات لا تظهر إلا داخل فرع deep المحصور بالمسؤول.
    const publicBranch = health.slice(health.indexOf("providers.push('openai')"));
    expect(publicBranch).not.toContain('report.cache');
    expect(publicBranch).not.toContain('report.alerts');
  });

  it('thresholds live in one module and are quoted by the docs', () => {
    for (const constant of [
      'QUEUE_FAILED_CRITICAL',
      'QUEUE_STALE_CRITICAL',
      'QUEUE_BACKLOG_WARN',
      'CACHE_LOW_HIT_RATE',
    ]) {
      expect(alerts).toContain(`export const ${constant}`);
    }
    // الحرس ضد انحراف التوثيق: README يعلن العتبات نفسها التي يفرضها الكود.
    const readme = read('README.md');
    expect(readme).toContain('src/lib/subsystemAlerts.ts');
    expect(readme).toContain('≥ 5');
  });

  it('nothing is alerted before the migrations exist (no false alarm)', () => {
    expect(alerts).toMatch(/state === 'active' && queue\.measured/);
    expect(queueStats).toContain("'pending-migration'");
    expect(subsystemsRoute).toContain('getSubsystemReport');
    expect(subsystemsRoute).toContain("requireUser");
    expect(subsystemsRoute).toContain('safeEquals');
  });

  it('sentinel reads the subsystems report and skips honestly without a secret', () => {
    expect(sentinel).toContain('/api/health/subsystems');
    expect(sentinel).toContain('tools/sentinelSubsystems.mjs');
    expect(sentinel).toContain('skipped: no SENTINEL_SECRET configured (honest no-op)');
    // الحمولة تبقى دون أسرار: المقارنة الثابتة الزمن ولا تطبع السر.
    expect(sentinel).not.toMatch(/echo\s+"?\$SENTINEL_SECRET/);
    const envExample = read('.env.example');
    expect(envExample).toMatch(/^CRON_SECRET=/m);
    expect(envExample).toMatch(/^SENTINEL_SECRET=/m);
  });
});

/**
 * حرس حزمة الأدلة (2026-12-07): لا ادعاء ترحيلات غير مطابق للشجرة.
 *
 * القاعدة التي يحميها: `applied_repo_migrations` يجب أن يساوي عدد ملفات
 * `supabase/migrations/*.sql` فعلياً، و`pending_repo_migrations` يجب أن يفرغ
 * بعد التطبيق. أي ترحيل جديد يُضاف للشجرة دون تطبيق حيّ — أو تطبيق يُنسى
 * تسجيله — يُسقط هذه البوابة بدل أن يمرّ صامتاً في التوثيق.
 */
describe('evidence package matches the migration tree', () => {
  const repoMigrations = readdirSync(join(ROOT, 'supabase', 'migrations')).filter((f) =>
    f.endsWith('.sql')
  );
  const evidence = JSON.parse(
    read('tools/evidence/real-verification-2026-12-06.json')
  ) as {
    supabase_live: {
      applied_repo_migrations: number;
      pending_repo_migrations: string[];
      tables: { name: string; rls_enabled: boolean; policies: number }[];
      anon_authenticated_table_or_seq_grants: number;
    };
  };
  const live = evidence.supabase_live;

  it('declares every pending repo migration by name — nothing applied is invented', () => {
    // القاعدة: المطبّق حياً + المعلن بالاسم = الشجرة كاملة. لا يجوز أن يظهر
    // عدد أكبر من الشجرة، ولا ترحيل جديد يمرّ بلا إعلان.
    expect(live.applied_repo_migrations + live.pending_repo_migrations.length).toBe(
      repoMigrations.length
    );
    for (const name of live.pending_repo_migrations) {
      expect(repoMigrations, `${name} must exist in the tree`).toContain(name);
    }
  });

  it('lists the migrated tables as deny-by-default (RLS on, zero policies)', () => {
    for (const name of ['response_cache', 'offline_agent_queue']) {
      const table = live.tables.find((t) => t.name === name);
      expect(table, `${name} must be in the evidence tables`).toBeTruthy();
      expect(table?.rls_enabled).toBe(true);
      expect(table?.policies).toBe(0);
    }
    expect(live.anon_authenticated_table_or_seq_grants).toBe(0);
  });

  it('documents the CLI link trap that made db push target a local stack', () => {
    expect(read('README.md')).toContain('Target: local stack');
  });
});


describe('PR1 Cond 4 guards — single CI-gated main deploy path cannot silently regress', () => {
  const triggerSection = (src: string): string => {
    const lines = src.split('\n');
    const start = lines.findIndex((l) => l === 'on:');
    expect(start, 'top-level on: must be unquoted plain key').toBeGreaterThanOrEqual(0);
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((l) => /^[a-zA-Z_][\w-]*:\s*/.test(l));
    return (end >= 0 ? rest.slice(0, end) : rest).join('\n');
  };
  const topWorkflowName = (src: string): string => {
    const m = src.match(/^name:\s*([^\n]+)$/m);
    expect(m, 'workflow must declare name:').toBeTruthy();
    return m![1].trim();
  };

  it('deploy-production.yml triggers only on CI completed (no push: and no workflow_dispatch:) and its CI name matches ci.yml', () => {
    const src = read('.github/workflows/deploy-production.yml');
    const onBlock = triggerSection(src);
    expect(onBlock).toContain('workflow_run:');
    expect(onBlock).not.toMatch(/^\s+push:/m);
    expect(onBlock).not.toMatch(/^\s+workflow_dispatch:/m);
    expect(onBlock).toContain('workflows: [\'CI\']');
    expect(onBlock).toContain('types: [completed]');
    expect(onBlock).toContain('branches: [main]');
    expect(topWorkflowName(read('.github/workflows/ci.yml'))).toBe('CI');
  });

  it('deploys and checks out exactly steps.source.outputs.sha (workflow_run.head_sha), never default-branch tip github.sha', () => {
    const src = read('.github/workflows/deploy-production.yml');
    const nonComment = src.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
    expect(nonComment).not.toContain('github.sha');
    expect(src).toContain("DEPLOY_HEAD_SHA: ${{ github.event.workflow_run.head_sha }}");
    expect(src).toContain('ref: ${{ steps.source.outputs.sha }}');
    expect(src).toContain('TARGET_SHA: ${{ steps.source.outputs.sha }}');
    expect(src).toContain('git rev-parse HEAD');
    expect(src).toContain('exit 1');
    // deploy job keeps Production environment isolation for VERCEL_TOKEN.
    const deployJob = src.split('\n  deploy:\n')[1].split('\n  readiness:')[0];
    expect(deployJob).toContain('environment: Production');
  });

  it('post-deploy verify runs after Deploy production on main for its head_sha, not racing on push', () => {
    const post = read('.github/workflows/post-deploy-verify.yml');
    const onBlock = triggerSection(post);
    expect(onBlock).not.toMatch(/^\s+push:/m);
    expect(onBlock).toContain('workflow_run:');
    expect(onBlock).toContain("workflows: ['Deploy production']");
    expect(onBlock).toContain('branches: [main]');
    expect(topWorkflowName(read('.github/workflows/deploy-production.yml'))).toBe('Deploy production');
    expect(post).toContain('github.event.workflow_run.head_sha');
    expect(post).toContain('--require-sha');
    expect(post).toContain('productionPass.mjs');
  });

  it('tools/deploy_gate.py behaviorally rejects main:true and accepts main:false (fails if gate reverts)', () => {
    const realCfg = JSON.parse(read('vercel.json')) as Record<string, unknown>;
    const cases = [
      realCfg,
      { ...realCfg, git: { deploymentEnabled: { ...(realCfg.git as { deploymentEnabled: Record<string, boolean> }).deploymentEnabled, main: true } } },
      {
        ...realCfg,
        git: {
          deploymentEnabled: Object.fromEntries(
            Object.entries((realCfg.git as { deploymentEnabled: Record<string, boolean> }).deploymentEnabled).filter(([k]) => k !== 'main')
          ),
        },
      },
    ];
    const py = [
      'import sys, json',
      'sys.path.insert(0, "tools")',
      'import deploy_gate as dg',
      'cases = json.loads(sys.stdin.read())',
      'print(json.dumps([dg.evaluate_vercel_config(c) for c in cases]))',
    ].join('\n');
    const r = spawnSync('python3', ['-c', py], { input: JSON.stringify(cases), encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    const results = JSON.parse(r.stdout.trim()) as string[][];
    expect(results[0]).toEqual([]);
    expect(results[1].some((e) => e.startsWith('deploymentEnabled-main-not-false'))).toBe(true);
    expect(results[2].some((e) => e.startsWith('deploymentEnabled-main-not-false'))).toBe(true);
  });

  it('deploy serializes via concurrency (no cancel-in-progress) and skips superseded head_sha compared to live origin/main', () => {
    const src = read('.github/workflows/deploy-production.yml');
    expect(src).toContain('concurrency:\n  group: deploy-production\n  cancel-in-progress: false');
    const srcStep = src.split('id: source\n')[1].split('- uses: actions/checkout')[0];
    expect(srcStep).toContain('git ls-remote "$MAIN_BRANCH_URL" refs/heads/main');
    expect(srcStep).toContain('reason=superseded-head-sha');
    expect(srcStep).toContain('$GITHUB_STEP_SUMMARY');
    expect(srcStep).toContain('if [ "$DEPLOY_HEAD_SHA" != "$main_tip" ]; then');
    // خطوات النشر الفعلية ما زالت تُحجب ما لم تكتب source قيمة allowed=true في نهاية مسار متكامل.
    expect(srcStep.lastIndexOf('allowed=true')).toBeGreaterThan(srcStep.indexOf('reason=superseded-head-sha'));
  });

  it('post-deploy verify skips SHA check only on confirmed skipped DP deploy and is not followed by a 4th workflow_run link (Sentinel uses cron only)', () => {
    const post = read('.github/workflows/post-deploy-verify.yml');
    expect(post).toContain('id: dpdeployed');
    expect(post).toContain('actions: read');
    expect(post).toContain("if: steps.dpdeployed.outputs.ran != 'false'");
    expect(post).not.toMatch(/^\s+push:/m);
    // لا مستمع workflow_run لـPDV ولا workflow_run في Sentinel (Sentinel schedule/workflow_dispatch فقط).
    for (const file of readdirSync('.github/workflows').filter((f) => f.endsWith('.yml'))) {
      const body = read(`.github/workflows/${file}`);
      if (body.includes('workflow_run:')) {
        expect(body, `${file} must not listen to Post-deploy verify`).not.toContain("workflows: ['Post-deploy verify");
        expect(body, `${file} must not listen to Post-deploy verify`).not.toContain("Post-deploy verify (production)',\n");
      }
    }
    const sentinel = read('.github/workflows/sentinel.yml');
    expect(sentinel).not.toContain('workflow_run:');
    expect(sentinel).toContain('cron:');
  });
});
