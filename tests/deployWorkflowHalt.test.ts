import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, writeFileSync, chmodSync, mkdtempSync, readFileSync as read } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

/**
 * مفتاح الإيقاف على **مسار الدمج**، لا على `/api/vercel` وحده.
 *
 * المسار بعد قياس 2026-12-21: `deploy-production.yml` يعمل فقط عبر `workflow_run`
 * لنجاح `CI` على دفعة `push` إلى `main` لنفس `head_sha` (بلا `push:` وبلا `workflow_dispatch`
 * حتى لا يكون هناك التفاف على CI)، و`deploymentEnabled.main=false` أوقف نشر Git التلقائي.
 * مفتاح `VERCEL_DEPLOY_HALTED` يبقى مقروءًا بعد بوابة المصدر:
 * يصل إلى job يبدأ قبل النشر. فدمجٌ واحد ينشر، بلا أي إيقاف.
 *
 * القياس هنا **تنفيذ** لا قراءة: يُستخرج جسم خطوة الإيقاف من الـworkflow كما
 * هو، ويُشغَّل بـ`bash` مع كل قيمة، ثم يُقرأ ما كتبه في `GITHUB_OUTPUT`.
 * ولهذا السبب لا يُقبل «الملف يحتوي الكلمة» كدليل.
 *
 * وحدّ التصميم معلن: الإيقاف **صريح** لا افتراضي. غياب المتغيّر = استمرار
 * النشر. المفتاح المعكوس (غياب = إيقاف) كان سيوقف كل نشر عند أول خطأ إعداد،
 * وهو عطل صامت أسوأ من الحالة التي يمنعها. لذلك تُقاس الحالتان معًا:
 * القيم المعروفة توقف، وما عداها لا توقف — بلا استنتاج.
 */

const WORKFLOW = '.github/workflows/deploy-production.yml';

/**
 * يستخرج جسم خطوة من الـworkflow بمعرّفها (لا نسخة يدوية تُباعد عن الملف).
 * @param stepId قيمة `id:` للخطوة
 */
function stepScript(stepId: string): string {
  return stepScriptIn(WORKFLOW, stepId);
}
function stepScriptIn(file: string, stepId: string): string {
  const src = readFileSync(file, 'utf8');
  const lines = src.split('\n');
  const start = lines.findIndex((l) => l.includes(`id: ${stepId}`));
  if (start < 0) throw new Error(`step ${stepId} not found`);
  // أول `run: |` بعد معرّف الخطوة، ثم السطور الأكثر إزاحة منه حتى نهايتها.
  const runAt = lines.findIndex((l, i) => i > start && /^\s+run: \|\s*$/.test(l));
  if (runAt < 0) throw new Error(`step ${stepId} has no run block`);
  const indent = lines[runAt].search(/run:/);
  const body: string[] = [];
  for (let i = runAt + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim() === '') {
      body.push('');
      continue;
    }
    const lead = line.length - line.trimStart().length;
    if (lead <= indent) break;
    body.push(line.slice(indent));
  }
  return body.join('\n');
}

/**
 * يشغّل جسم خطوة كما يشغّله Actions: `bash -e` مع الملفات لا المتغيّرات.
 * @param script جسم الخطوة المستخرج من الـworkflow
 * @param extra متغيّرات الخطوة (قيم `env:` كما تمرّرها Actions)
 */
function runStep(script: string, extra: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'step-'));
  const outFile = join(dir, 'github_output');
  const summary = join(dir, 'summary');
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: process.env.NODE_ENV ?? 'test',
    PATH: process.env.PATH ?? '',
    // في Actions تُكتب هذه المتغيّرات في الملف، لا في البيئة.
    GITHUB_OUTPUT: outFile,
    GITHUB_STEP_SUMMARY: summary,
    ...extra,
  };
  const res = spawnSync('bash', ['-eo', 'pipefail', '-c', script], {
    env,
    encoding: 'utf8',
  });
  const out = (() => {
    try {
      return read(outFile, 'utf8');
    } catch {
      return '';
    }
  })();
  const summaryText = (() => {
    try {
      return read(summary, 'utf8');
    } catch {
      return '';
    }
  })();
  return { status: res.status, stdout: res.stdout, stderr: res.stderr, out, summary: summaryText };
}

/**
 * يشغّل خطوة الإيقاف كما تُمرّرها Actions: `OPERATOR_HALT` من **vars.**،
 * و`OPERATOR_HALT_SECRET` من **secrets.**. كلاهما مصدر صالح؛ وأي قيمة
 * مفعّلة توقف النشر دون طباعة قيمة السر.
 */
/**
 * الحكم النهائي = **آخر** قيمة مكتوبة لـ`halted`.
 *
 * الخطوة تكتب `halted=true` أول شيء (قيمة محافظة تُغلق الباب لو سقطت)، ثم
 * تستبدلها بـ`false` في المسار المكتمل. فالسؤال الصحيح ليس «هل ذُكر true؟»
 * بل «ما آخر ما كُتب؟».
 */
function finalHalted(out: string): string | null {
  const vals = out
    .split('\n')
    .filter((l) => l.startsWith('halted='))
    .map((l) => l.slice('halted='.length).trim());
  return vals.length ? vals[vals.length - 1] : null;
}
/** آخر قيمة `allowed` مكتوبة — البوابة تكتب false أولًا ولا تكتب true إلا بعد كل الشروط. */
function finalAllowed(out: string): string | null {
  const vals = out
    .split('\n')
    .filter((l) => l.startsWith('allowed='))
    .map((l) => l.slice('allowed='.length).trim());
  return vals.length ? vals[vals.length - 1] : null;
}
const TEST_CI_SHA = '0123456789abcdef0123456789abcdef01234567';
const OTHER_SHA = 'fedcba9876543210fedcba9876543210fedcba98';
const VALID_SOURCE_ENV: Record<string, string> = {
  EVENT_NAME: 'workflow_run',
  SOURCE_REF: 'refs/heads/main',
  DEPLOY_HEAD_SHA: TEST_CI_SHA,
  CI_CONCLUSION: 'success',
  CI_BRANCH: 'main',
  CI_EVENT: 'push',
  CI_HEAD_SHA: TEST_CI_SHA,
  CI_HEAD_REPO: 'celiaelazamey-arch/celasay',
  EXPECTED_REPO: 'celiaelazamey-arch/celasay',
  MAIN_TIP_FOR_TEST: TEST_CI_SHA,
};

/**
 * مجلد مؤقت فيه `git` و`curl` وهميّان يُضافان أولًا إلى `PATH` أثناء اختبار الخطوات
 * التي تحتاج قراءة حيّة من origin أو GitHub API — فتُختبَر كتابة الخطوة الفعلية بلا شبكة.
 * سلوك الأداة الوهمية يتحكّم به فقط عبر متغيرات البيئة الممرّرة لكل تشغيل.
 */
let mockBinCache: string | null = null;
function mockBinDir(): string {
  if (mockBinCache) return mockBinCache;
  const dir = mkdtempSync(join(tmpdir(), 'pr1-mock-bin-'));
  const gitScript = [
    '#!/bin/sh',
    'if [ "${MOCK_GIT_FAIL:-0}" = "1" ]; then',
    '  echo "mock git ls-remote network error" >&2',
    '  exit 128',
    'fi',
    'printf \'%s\\trefs/heads/main\\n\' "${MAIN_TIP_FOR_TEST-0123456789abcdef0123456789abcdef01234567}"',
    '',
  ].join('\n');
  const curlScript = [
    '#!/bin/sh',
    'if [ "${MOCK_CURL_FAIL:-0}" = "1" ]; then',
    '  echo "curl: mock HTTP failure" >&2',
    '  exit 22',
    'fi',
    'printf \'%s\' "${MOCK_CURL_JSON:-}"',
    '',
  ].join('\n');
  writeFileSync(join(dir, 'git'), gitScript);
  writeFileSync(join(dir, 'curl'), curlScript);
  chmodSync(join(dir, 'git'), 0o755);
  chmodSync(join(dir, 'curl'), 0o755);
  mockBinCache = dir;
  return dir;
}
function withMockPath(extra: Record<string, string>): Record<string, string> {
  return { PATH: `${mockBinDir()}:${process.env.PATH ?? ''}`, ...extra };
}
function runSource(overrides: Record<string, string> = {}) {
  return runStep(stepScript('source'), withMockPath({
    ...VALID_SOURCE_ENV,
    MAIN_BRANCH_URL: 'https://github.example.test/celiaelazamey-arch/celasay.git',
    ...overrides,
  }));
}
function lastOutput(out: string, key: string): string | null {
  const vals = out.split('\n').filter((l) => l.startsWith(`${key}=`)).map((l) => l.slice(key.length + 1).trim());
  return vals.length ? vals[vals.length - 1] : null;
}
const PD_WORKFLOW = '.github/workflows/post-deploy-verify.yml';
function runPdStep(overrides: Record<string, string> = {}) {
  return runStep(stepScriptIn(PD_WORKFLOW, 'dpdeployed'), withMockPath({
    EVENT_NAME: 'workflow_run',
    API_URL: 'https://api.github.example.test',
    EXPECTED_REPO: 'celiaelazamey-arch/celasay',
    DP_RUN_ID: '987654321',
    GH_TOKEN: 'x',
    ...overrides,
  }));
}
function runHalt(value: string | undefined, secretValue?: string) {
  const extra: Record<string, string> = {};
  if (value !== undefined) extra.OPERATOR_HALT = value;
  if (secretValue !== undefined) extra.OPERATOR_HALT_SECRET = secretValue;
  return runStep(stepScript('halt'), extra);
}

afterEach(() => {
  /* لا شيء عالمي — كل نداء يعمل في مجلد مؤقت خاص به */
});

/**
 * بنية الملف: كل خطوة جديدة تُضاف تحت `steps:` في الـjob الصحيح.
 *
 * الخطوة تُدرَج بإزاحة 6 مسافات؛ إدراجها في عمق خاطئ يجعل YAML خطأً أو يضعها
 * خارج الـjob بلا أثر — ولا يكشف ذلك أي `grep`. هذا فحص بنيوي بسيط (مسافات
 * وموضع المفاتيح) لأن لا محلّل YAML في الاعتماديات.
 */
function jobBlocks(src: string): Record<string, string> {
  const lines = src.split('\n');
  const out: Record<string, string[]> = {};
  let current: string | null = null;
  for (const line of lines) {
    const m = line.match(/^  ([a-zA-Z_-]+):\s*$/);
    if (m) {
      current = m[1];
      out[current] = [];
      continue;
    }
    if (current) out[current].push(line);
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.join('\n')]));
}

describe('بنية deploy-production.yml', () => {
  const src = readFileSync(WORKFLOW, 'utf8');
  const jobs = jobBlocks(src);

  it('يحتوي job النشر وjob التهيئة — لا ثالث (المفاتيح العليا ليست jobs)', () => {
    // `on:` يضم `workflow_run:` بإزاحة مشابهة، فتُستبعد صراحةً
    // (و`push` يبقى في القائمة كحارس حتى لو حاول أحد إعادته دون فحص البنية).
    const ignored = new Set(['push', 'workflow_dispatch', 'workflow_run', 'pull_request']);
    const jobNames = Object.keys(jobs).filter((k) => !ignored.has(k)).sort();
    expect(jobNames).toEqual(['deploy', 'readiness']);
  });

  it('job التهيئة لا ينشر ولا يقرأ أي سرّ', () => {
    const readiness = jobs.readiness;
    expect(readiness).toBeTruthy();
    expect(readiness).not.toContain('secrets.');
    expect(readiness).not.toContain('environment:');
    expect(readiness).not.toContain('vercelDeploy.mjs');
    expect(readiness).not.toContain('VERCEL_TOKEN');
    expect(readiness).toContain('/api/health');
    expect(readiness).not.toMatch(/--method\s+POST/i);
  });

  it('job النشر مربوط ببيئة Production لعزل أسرار النشر على مستوى المنصّة', () => {
    expect(jobs.deploy).toMatch(/^ {4}environment:\s*Production\s*$/m);
  });

  it('بوابة ci.yml حتمية بالكامل ولا تقرأ أي سر من secrets.* في أي خطوة', () => {
    const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
    expect(ci).not.toContain('secrets.');
    expect(ci).toContain("OPENAI_API_KEY: ''");
    expect(ci).toContain("OPENROUTER_API_KEY: ''");
    expect(ci).toContain("GEMINI_API_KEY: ''");
  });

  it('أسرار النشر (VERCEL_TOKEN وVERCEL_DEPLOY_HOOK_URL) محصورة في deploy-production.yml وحده', () => {
    const otherWorkflows = [
      '.github/workflows/ci.yml',
      '.github/workflows/codeql.yml',
      '.github/workflows/post-deploy-verify.yml',
      '.github/workflows/queue-drain.yml',
      '.github/workflows/sentinel.yml',
      '.github/workflows/welcome.yml',
    ];
    for (const wf of otherWorkflows) {
      const content = readFileSync(wf, 'utf8');
      expect(content, `${wf} must not reference VERCEL_TOKEN`).not.toContain('VERCEL_TOKEN');
      expect(content, `${wf} must not reference VERCEL_DEPLOY_HOOK_URL`).not.toContain(
        'VERCEL_DEPLOY_HOOK_URL'
      );
    }
  });

  /**
   * الربط بالعقد الحقيقي، لا باسم حقل تخيّلته.
   *
   * النسخة الأولى من الخطوة قرأت `runtime-readiness`، وهو غير موجود في رد
   * `/api/health` العام — فكانت تطبع «غير مهيّأ» دائمًا: حارس لا يمكن أن ينجح.
   * الاختبار يقرأ الـroute نفسه ويشترط أن كل حقل تقرؤه الخطوة موجود فيه.
   */
  it('حقول التهيئة التي تقرؤها الخطوة موجودة فعلًا في /api/health', () => {
    const route = readFileSync('src/app/api/health/route.ts', 'utf8');
    const readiness = jobs.readiness;
    const fields = [...readiness.matchAll(/checks(?:\)|\.get\()\s*\(?\s*"([a-zA-Z]+)"|checks\.([a-zA-Z]+)/g)]
      .map((m) => m[1] || m[2])
      .filter(Boolean);
    const expected = [...new Set([...fields, 'distributedRateLimit'])];
    for (const field of expected) {
      expect(route, `route does not expose checks.${field}`).toContain(field);
    }
    // والحقل الذي تخيّلته النسخة السابقة يجب ألا يعود **كقراءة**؛
    // ذكره في تعليق توضيحي ليس قراءة.
    const codeOnly = (text: string) =>
      text
        .split('\n')
        .filter((l) => !/^\s*#/.test(l) && !/^\s*\*/.test(l) && !/^\s*\/\//.test(l))
        .join('\n');
    expect(codeOnly(readiness)).not.toContain('runtime-readiness');
    expect(route).not.toContain('runtime-readiness');
  });

  it('job التهيئة تقرير لا بوّابة: لا يفشل التشغيل إن تعذّر الوصول', () => {
    expect(jobs.readiness).toContain('readiness UNVERIFIED');
    expect(jobs.readiness).toContain('--max-time');
  });

  /**
   * خطوة «State plainly» كانت تستخدم `$HALTED`/`$ALLOWED` بينما بيئتها تعرّف
   * `HALTED`/`ALLOWED` — لكن المتغيّر الذي يصل من Actions يُسمّى بالمفتاح في
   * `env:`، والأسماء كانت غير متطابقة في نسخة سابقة. النتيجة: عند الإيقاف كانت
   * الخطوة تقع في فرع «لم يُنفَّذ نشر» وتطبع تحذيرًا مضلّلًا `reason=unknown`.
   * الاختبار ينفّذ الخطوة في الحالات الثلاث ويقيس عدد التحذيرات.
   */
  it('حالة التشغيل: الإيقاف والرفض بلا تحذير مضلّل، والفشل الحقيقي بتحذير واحد', () => {
    const lines = readFileSync(WORKFLOW, 'utf8').split('\n');
    const startIdx = lines.findIndex((l) => l.includes('name: State plainly whether a deployment actually happened'));
    expect(startIdx).toBeGreaterThan(0);
    const runAt = lines.findIndex((l, i) => i > startIdx && /^\s+run: \|\s*$/.test(l));
    const indent = lines[runAt].search(/run:/);
    const body: string[] = [];
    for (let i = runAt + 1; i < lines.length; i += 1) {
      const line = lines[i];
      if (line.trim() === '') { body.push(''); continue; }
      const lead = line.length - line.trimStart().length;
      if (lead <= indent) break;
      body.push(line.slice(indent));
    }
    const script = body.join('\n');

    // الحالة 1: الإيقاف مفعّل.
    const halted = runStep(script, { HALTED_OUT: 'true', ALLOWED_OUT: 'true', DEPLOYED: '', REASON_OUT: '' });
    expect(halted.status).toBe(0);
    expect(halted.stdout).toContain('stopped by the operator halt');
    expect(halted.stdout).not.toContain('::warning::');
    expect(halted.stdout).not.toContain('reason=unknown');

    // الحالة 2: مصدر غير main.
    const refused = runStep(script, { HALTED_OUT: 'false', ALLOWED_OUT: 'false' });
    expect(refused.status).toBe(0);
    expect(refused.stdout).toContain('refused');
    expect(refused.stdout).not.toContain('::warning::');

    // الحالة 3: لم يُنفَّذ نشر لسبب حقيقي (لا توكن).
    const noToken = runStep(script, { HALTED_OUT: 'false', ALLOWED_OUT: 'true', DEPLOYED: 'false', REASON_OUT: 'no-token' });
    expect(noToken.stdout).toContain('::warning::no production deployment was made');
    expect(noToken.stdout).toContain('reason=no-token');
  });

  it('كل خطوة في job النشر بإزاحة 6 مسافات', () => {
    const badIndent = jobs.deploy
      .split('\n')
      .filter((l) => /^ {1,5}- /.test(l) || /^ {7,}- /.test(l));
    expect(badIndent).toEqual([]);
  });
});

describe('مفتاح إيقاف مسار الدمج — تنفيذ فعلي للخطوة', () => {
  it('القيم المعروفة توقف النشر وتُعلن السبب', () => {
    for (const v of ['1', 'true', 'TRUE', ' yes ', 'YES']) {
      const r = runHalt(v);
      expect(r.status, `value=${v} stderr=${r.stderr}`).toBe(0);
      expect(r.out).toContain('halted=true');
      expect(r.out).not.toContain('halted=false');
      expect(r.summary).toContain('VERCEL_DEPLOY_HALTED');
    }
  });

  /**
   * «لا يوقف» لا يعني «لا يقول شيئًا».
   *
   * الحارس القديم كان يطلب صمتًا عند عدم الإيقاف — وهذا بالضبط ما أخفى الحالة
   * الواقعية (اسم في المخزن الخطأ). الآن: القرار `halted=false`، ومع غياب
   * المتغيّر **يجب** أن يظهر تحذير بأنه غير معرّف، وإلا مرّ النشر بلا أثر.
   */
  it('ما عداها لا يوقف: غياب المتغيّر، 0، false، نص غريب', () => {
    for (const v of [undefined, '', '0', 'false', 'no', 'off', 'yes-please', '2']) {
      const r = runHalt(v);
      expect(r.status, `value=${v} stderr=${r.stderr}`).toBe(0);
      expect(finalHalted(r.out)).toBe('false');
      // لا تحذير «موقوف» كاذب…
      expect(r.stdout).not.toContain('production deploy skipped');
      // …لكن الغياب نفسه يجب أن يُصرَّح به لا أن يمرّ صامتًا.
      if (v === undefined || v === '') {
        expect(r.stdout).toContain('::warning::VERCEL_DEPLOY_HALTED is not defined in Variables or Secrets');
      } else {
        expect(r.stdout).toContain("::notice::vars.VERCEL_DEPLOY_HALTED='");
      }
    }
  });

  /**
   * الحالة التي وقعت فعلًا: الاسم موجود في **الأسرار** لا **المتغيّرات**.
   *
   * الحارس يقرأ المصدرين صراحةً الآن. قيمة سرّ مفعّلة توقف النشر، لكن قيمتها
   * نفسها تبقى محجوبة من السجل والملخص؛ الظاهر فقط هو مصدر القرار.
   */
  it('إيجابية: الاسم المفعّل في الأسرار وحدها ⟵ إيقاف فعلي بلا كشف القيمة', () => {
    const r = runHalt(undefined, 'TrUe');
    expect(r.status).toBe(0);
    expect(finalHalted(r.out)).toBe('true');
    expect(r.out).toContain('halted_secret_present=yes');
    expect(r.out).toContain('halt_source=secret');
    expect(r.stdout).toContain('::warning::production deploy skipped: operator halt is on (source=secret)');
    expect(r.stdout).not.toContain('TrUe');
    expect(r.summary).not.toContain('TrUe');
  });

  it('سلبية: غير معرّف في أي مخزن ⟵ تحذير "not defined"', () => {
    const r = runHalt(undefined, undefined);
    expect(finalHalted(r.out)).toBe('false');
    expect(r.out).toContain('halted_secret_present=no');
    expect(r.stdout).toContain('::warning::VERCEL_DEPLOY_HALTED is not defined in Variables or Secrets');
  });

  it('إيجابية: المتغيّر وحده مفعّل ⟵ إيقاف بلا تحذير إعداد', () => {
    const r = runHalt('1', undefined);
    expect(finalHalted(r.out)).toBe('true');
    expect(r.out).toContain('halt_source=variable');
    expect(r.stdout).toContain('::warning::production deploy skipped');
    expect(r.stdout).not.toContain('is not defined');
  });

  it('إيجابية: قيمة غير مفعّلة في أي مصدر ⟵ ملاحظة لا تحذير ولا كشف للسر', () => {
    const variableOff = runHalt('0', undefined);
    expect(finalHalted(variableOff.out)).toBe('false');
    expect(variableOff.stdout).toContain("::notice::vars.VERCEL_DEPLOY_HALTED='0'");

    const secretOff = runHalt(undefined, 'secret-off-value');
    expect(finalHalted(secretOff.out)).toBe('false');
    expect(secretOff.stdout).toContain('::notice::secrets.VERCEL_DEPLOY_HALTED is present but not one of 1/true/yes');
    expect(secretOff.stdout).not.toContain('secret-off-value');
    expect(secretOff.summary).not.toContain('secret-off-value');
  });

  it('الملخص يعرض المصدرين المحجوبين، وأي تعارض يتوقف fail-closed', () => {
    const r = runHalt(undefined, '1');
    expect(r.summary).toContain('vars.VERCEL_DEPLOY_HALTED');
    expect(r.summary).toContain('secrets.VERCEL_DEPLOY_HALTED');
    expect(r.summary).toContain('القيمة محجوبة');
    expect(r.summary).toContain('`secret`');
    // Variable=false لا يلغي Secret=true؛ أي مصدر مفعّل يكفي للإيقاف.
    const conflict = runHalt('0', 'yes');
    expect(finalHalted(conflict.out)).toBe('true');
    expect(conflict.out).toContain('halt_source=secret');
    // وفي حالة الإيقاف الفعلي يظهر السبب.
    const on = runHalt('1');
    expect(on.summary).toContain('النشر الإنتاجي موقوف بمفتاح المشغّل');
  });

  it('الإيقاف يُسجَّل تحذيرًا مرئيًا في Actions — لا صمت', () => {
    const r = runHalt('1');
    expect(r.stdout).toContain('::warning::production deploy skipped: operator halt is on');
  });

  it('خطوتا النشر والتحقق مشروطان فعلاً بمخرج خطوة الإيقاف', () => {
    const src = readFileSync(WORKFLOW, 'utf8');
    const lines = src.split('\n');
    const at = (needle: string) => lines.findIndex((l) => l.includes(needle));
    const deploy = at('name: Deploy the merged SHA to production');
    const verify = at('name: Re-verify the health contract after deploy');
    expect(deploy).toBeGreaterThan(0);
    expect(verify).toBeGreaterThan(deploy);

    const gateOf = (from: number) => {
      for (let i = from; i < Math.min(from + 12, lines.length); i += 1) {
        if (/^\s+if: /.test(lines[i])) return lines[i].trim();
      }
      return '';
    };
    expect(gateOf(deploy)).toBe(
      "if: steps.source.outputs.allowed == 'true' && steps.halt.outputs.halted != 'true'"
    );
    expect(gateOf(verify)).toBe(
      "if: always() && steps.source.outputs.allowed == 'true' && steps.halt.outputs.halted != 'true'"
    );
  });

  /**
   * صيغة تعبير `if:` في Actions ليست JavaScript.
   *
   * السلسلة قد تبدو صحيحة وتُفسَّر خطأً: `&&` و`||` تُقيَّم من اليسار بلا دعم
   * `!` العادية إلا بصيغة `!=`، والأهم أن **أي** خطأ صيغة في التعبير يُسقط
   * التشغيل بفشل بدل التخطي — أي أن الإيقاف الذي نثق به قد لا يُقرأ أصلًا.
   *
   * الحارس هنا لا يقيس «هل التعبير قابل للتنفيذ» (ذلك يحتاج runner)، بل يقيس
   * أنه ضمن الصيغة الجزئية التي يسمح بها Actions: أسماء `steps.<id>.outputs.<k>`،
   * `==`/`!=`، `&&`، `always()`. وأي شكل آخر يُسقط الاختبار بدل أن يمرّ صامتًا.
   */
  it('تعبيرات if: كلها داخل الصيغة التي يقبلها Actions (بلا استنتاج عن الإعداد)', () => {
    const lines = readFileSync(WORKFLOW, 'utf8').split('\n');
    const gates = lines
      .map((l) => l.trim())
      .filter((l) => l.startsWith('if: '))
      .map((l) => l.slice('if: '.length).trim());
    expect(gates.length).toBeGreaterThanOrEqual(2);

    // `steps.<id>.outputs.<key>` ثم مقارنة حرفية بمقتبس واحد.
    const ALLOWED = /^(always\(\)|steps\.[a-zA-Z_]+\.outputs\.[a-zA-Z_]+ [!=]= '[^']*')$/;
    for (const gate of gates) {
      for (const term of gate.split(' && ')) {
        expect(ALLOWED.test(term.trim()), `unsupported if: term -> ${term}`).toBe(true);
      }
      // `!` المفرد ليس عاملًا في Actions؛ وجوده يعني تعبيرًا لن يُقيَّم كما نريد.
      expect(gate).not.toMatch(/(^|[^=!])!(?!=)/);
    }
  });

  /**
   * حارس المصدر: تشغيل الملف من غير main مرفوض.
   *
   * وهذا لا يُثبت أن GitHub يمرّر المتغيّرات كما نتوقع — يُثبت أن الخطوة،
   * بمدخلاتها الموثقة، تأخذ القرار الصحيح في الحالتين. الفرق بين الأمرين
   * مذكور صراحةً في §18 من KNOWN-LIMITS ولا يُطوى.
   */
  /**
   * الفرق بين «غائب» و«ساقط» — وهو أهم من كليهما.
   *
   * خطوة الإيقاف لو سقطت (خطأ صيغة، أمر مفقود، مهلة) فلا تُكتب قيمة في
   * `GITHUB_OUTPUT`، ويصير `steps.halt.outputs.halted` فارغًا. الشرط
   * `halted != 'true'` يقرأ الفراغ كـ«غير موقوف» ← **نشر بلا حارس**.
   * لذلك القيمة تُكتب `true` أول شيء، ولا تصير `false` إلا في مسار مكتمل.
   */
  it('سلبية: خطوة الإيقاف الساقطة لا تفتح النشر (الافتراضي true)', () => {
    const script = stepScript('halt');
    // سقوط مبكّر: نُبقي أول سطرين (كتابة الافتراضي + قراءة المتغيّر) ثم نكسر الباقي
    // بمحاكاة انهيار عبر أمر غير موجود قبل الوصول إلى فرع `*)`.
    const crashy = script.replace(
      'if [ -n "${OPERATOR_HALT_SECRET:-}" ]; then secret_present="yes"; else secret_present="no"; fi',
      'celasay_deliberate_missing_command_xyz'
    );
    const r = runStep(crashy, {});
    // الفشل متوقع (الأمر غير موجود)…
    expect(r.status).not.toBe(0);
    // …لكن ما كُتب قبل الفشل هو `halted=true` لا قيمته `false`.
    expect(r.out).toContain('halted=true');
    expect(r.out).not.toContain('halted=false');
  });

  it('إيجابية: المسار المكتمل يكتب false صريحًا حين لا إيقاف', () => {
    const r = runHalt('0');
    const lines = r.out.trim().split('\n');
    // آخر قيمة مكتوبة هي الحكم النهائي، لا الأولى.
    expect(lines.filter((l) => l.startsWith('halted=')).pop()).toBe('halted=false');
    const halted = runHalt('1');
    expect(finalHalted(halted.out)).toBe('true');
    expect(halted.out).not.toContain('halted=false');
  });

  it('خطوة المصدر (Cond 1): تسمح فقط لـCI ناجح على push إلى main من نفس المستودع لنفس head_sha', () => {
    const ok = runSource();
    expect(ok.status, `stderr=${ok.stderr}`).toBe(0);
    expect(finalAllowed(ok.out)).toBe('true');
    expect(ok.out).toContain(`sha=${TEST_CI_SHA}`);
    expect(ok.stdout).not.toContain('production deploy refused');
    expect(ok.stdout).not.toContain('::error::');
  });

  it('Cond 1/4: يرفض برمز غير صفري كل conclusion عدا success (ومنها failure وcancelled والغياب)', () => {
    for (const conclusion of ['failure', 'cancelled', 'timed_out', 'skipped', 'neutral', 'action_required', '']) {
      const r = runSource({ CI_CONCLUSION: conclusion });
      expect(r.status, `conclusion=${conclusion} must exit non-zero`).not.toBe(0);
      expect(finalAllowed(r.out), `conclusion=${conclusion} must refuse`).toBe('false');
      expect(r.out).not.toContain('allowed=true');
      expect(r.stdout).toContain('production deploy refused');
      expect(r.summary).toContain('النشر الإنتاجي مرفوض');
      expect(r.summary).toContain('CI conclusion');
    }
  });

  it('Cond 1/4: يرفض برمز غير صفري branch غير main أو event غير push أو ref تشغيل غير main', () => {
    for (const branch of ['develop', 'arena/a3dad4a7-celasay', 'feat/test', '']) {
      const r = runSource({ CI_BRANCH: branch });
      expect(r.status, `CI_BRANCH=${branch}`).not.toBe(0);
      expect(finalAllowed(r.out), `CI_BRANCH=${branch}`).toBe('false');
      expect(r.out).not.toContain('allowed=true');
    }
    for (const event of ['pull_request', 'workflow_dispatch', 'schedule', '']) {
      const r = runSource({ CI_EVENT: event });
      expect(r.status, `CI_EVENT=${event}`).not.toBe(0);
      expect(finalAllowed(r.out), `CI_EVENT=${event}`).toBe('false');
      expect(r.out).not.toContain('allowed=true');
    }
    for (const ref of ['refs/heads/arena/a3dad4a7-celasay', 'refs/tags/v1.0.0', '']) {
      const r = runSource({ SOURCE_REF: ref });
      expect(r.status).not.toBe(0);
      expect(finalAllowed(r.out), `SOURCE_REF=${ref}`).toBe('false');
      expect(r.out).not.toContain('allowed=true');
      expect(r.summary).toContain('ليس main');
    }
  });

  it('Cond 1/4: يرفض برمز غير صفري فرع main القادم من مستودع آخر (fork)', () => {
    for (const repo of ['someone-else/celasay', 'celiaelazamey-arch/celasay-fork', '']) {
      const r = runSource({ CI_HEAD_REPO: repo });
      expect(r.status).not.toBe(0);
      expect(finalAllowed(r.out)).toBe('false');
      expect(r.out).not.toContain('allowed=true');
      expect(r.summary).toContain('المستودع');
    }
  });

  it('Cond 1/4: يرفض برمز غير صفري نشر غير head_sha الذي اجتاز CI (مثل github.sha لرأس main الأحدث)', () => {
    const newerMainTip = runSource({ DEPLOY_HEAD_SHA: OTHER_SHA, CI_HEAD_SHA: TEST_CI_SHA });
    expect(newerMainTip.status).not.toBe(0);
    expect(finalAllowed(newerMainTip.out)).toBe('false');
    expect(newerMainTip.out).not.toContain('allowed=true');
    expect(newerMainTip.summary).toContain('head_sha');

    for (const bad of ['', 'abc1234', 'Z'.repeat(40), 'g'.repeat(40)]) {
      const r1 = runSource({ DEPLOY_HEAD_SHA: bad });
      expect(r1.status).not.toBe(0);
      expect(finalAllowed(r1.out)).toBe('false');
      const r2 = runSource({ CI_HEAD_SHA: bad, DEPLOY_HEAD_SHA: TEST_CI_SHA });
      expect(r2.status).not.toBe(0);
      expect(finalAllowed(r2.out)).toBe('false');
    }
  });

  it('Cond 1/4: خطوة source نفسها ترفض exit≠0 إن جاءها push أو pull_request أو workflow_dispatch أو schedule', () => {
    for (const ev of ['push', 'pull_request', 'pull_request_target', 'workflow_dispatch', 'schedule', '']) {
      const r = runSource({ EVENT_NAME: ev });
      expect(r.status, `EVENT_NAME=${ev}`).not.toBe(0);
      expect(finalAllowed(r.out), `EVENT_NAME=${ev}`).toBe('false');
      expect(r.out).not.toContain('allowed=true');
    }
  });

  it('البنية (Cond 4): كل خطوات deploy بعد بوابة source مشروطة بـ allowed==true (عدا تقرير always)', () => {
    const text = readFileSync(WORKFLOW, 'utf8');
    const jobLines = text.split('  deploy:\n')[1].split('\n  readiness:')[0].split('\n');
    const starts = jobLines.map((l, i) => (/^      - /.test(l) ? i : -1)).filter((i) => i >= 0);
    expect(starts.length).toBeGreaterThanOrEqual(8);
    const blocks = starts.map((st, idx) =>
      jobLines.slice(st, idx + 1 < starts.length ? starts[idx + 1] : jobLines.length).join('\n')
    );
    for (const block of blocks) {
      const label = block.split('\n')[0].trim();
      if (label.includes('id: source') || block.includes('\n        id: source')) continue;
      if (label.includes('State plainly whether a deployment actually happened')) {
        expect(block).toContain('if: always()');
        continue;
      }
      expect(block, `${label} must be gated on steps.source.outputs.allowed == 'true'`).toMatch(
        /^\s+if: .*steps\.source\.outputs\.allowed == 'true'/m
      );
    }
  });

  it('خطوة المصدر تسبق الإيقاف والنشر — لا نشر بلا بوّابة مصدر خضراء', () => {
    const lines = readFileSync(WORKFLOW, 'utf8').split('\n');
    const at = (n: string) => lines.findIndex((l) => l.includes(n));
    const source = at('id: source');
    const halt = at('id: halt');
    const deploy = at('name: Deploy the merged SHA to production');
    expect(source).toBeGreaterThan(0);
    expect(halt).toBeGreaterThan(source);
    expect(deploy).toBeGreaterThan(halt);
  });

  it('خطوة الإيقاف تسبق خطوة النشر (وإلا كانت بلا معنى)', () => {
    const lines = readFileSync(WORKFLOW, 'utf8').split('\n');
    const halt = lines.findIndex((l) => l.includes('id: halt'));
    const deploy = lines.findIndex((l) => l.includes('name: Deploy the merged SHA to production'));
    expect(halt).toBeGreaterThan(0);
    expect(deploy).toBeGreaterThan(halt);
  });

  it('خطوتا وكيل بايثون (plan + deploy) مشروطتان ببوّابتَي المصدر والإيقاف وبلا حقن أسرار في run:', () => {
    const src = readFileSync(WORKFLOW, 'utf8');
    const lines = src.split('\n');
    const at = (n: string) => lines.findIndex((l) => l.includes(n));
    const halt = at('id: halt');
    const plan = at('id: agent_plan');
    const deploy = at('id: deploy');
    const pyAgent = at('id: py_agent');
    expect(plan).toBeGreaterThan(halt);
    expect(deploy).toBeGreaterThan(plan);
    expect(pyAgent).toBeGreaterThan(deploy);

    const gateAfter = (idx: number) => {
      for (let i = idx; i < Math.min(idx + 8, lines.length); i += 1) {
        if (/^\s+if: /.test(lines[i])) return lines[i].trim();
      }
      return '';
    };
    const expectedGate = "if: steps.source.outputs.allowed == 'true' && steps.halt.outputs.halted != 'true'";
    expect(gateAfter(plan)).toBe(expectedGate);
    expect(gateAfter(pyAgent)).toBe(expectedGate);

    // لا أسرار تمرَّر في خطوة المعاينة (plan)، وكل الأسرار في py_agent تمرّ عبر env: فقط.
    const planBlock = lines.slice(plan, deploy).join('\n');
    expect(planBlock).not.toContain('secrets.');
    const pyRun = stepScript('py_agent');
    expect(pyRun).not.toContain('${{');
    expect(pyRun).toContain('python3 tools/vercel_deploy_agent.py deploy');
    expect(pyRun).toContain('--notify');
  });
});

describe('PR1 Q2 — حارس رأس main الحالي يمنع نشر SHA أقدم بعد الأحدث', () => {
  it('يتخطّى (skip برمز 0 وallowed=false) الـhead_sha عندما تقدّم main لالتزام أحدث ويكتب السبب في GITHUB_STEP_SUMMARY', () => {
    const r = runSource({ MAIN_TIP_FOR_TEST: OTHER_SHA });
    expect(r.status, `stale head_sha must be a clean skip, stderr=${r.stderr}`).toBe(0);
    expect(finalAllowed(r.out)).toBe('false');
    expect(r.out).not.toContain('allowed=true');
    expect(r.out).not.toMatch(/^sha=/m);
    expect(r.out).toContain('reason=superseded-head-sha');
    expect(r.summary).toContain('تخطّي النشر الإنتاجي');
    expect(r.summary).toContain('superseded head_sha');
    expect(r.summary).toContain(TEST_CI_SHA);
    expect(r.summary).toContain(OTHER_SHA);
    expect(r.stdout).toContain('production deploy skipped (superseded head_sha)');
    expect(r.stdout).not.toContain('::error::');
    expect(r.stdout).not.toContain('production deploy allowed');
  });

  it('رفض fail-closed (exit 1) عند تعذّر قراءة رأس main من origin أو قيمة غير 40-hex — لا يتخطّى صامتًا ولا ينشر', () => {
    const tipCases: Record<string, string>[] = [
      { MOCK_GIT_FAIL: '1' },
      { MAIN_TIP_FOR_TEST: '' },
      { MAIN_TIP_FOR_TEST: 'abc1234' },
      { MAIN_TIP_FOR_TEST: 'z'.repeat(40) },
  ];
    for (const over of tipCases) {
      const r = runSource(over);
      expect(r.status, `over=${JSON.stringify(over)}`).not.toBe(0);
      expect(finalAllowed(r.out)).toBe('false');
      expect(r.out).not.toContain('allowed=true');
      expect(r.stdout).toContain('production deploy refused');
      expect(r.summary).toContain('النشر الإنتاجي مرفوض');
    }
  });

  it('الحارس داخل خطوة source قبل sha وallowed=true وبنصه بلا github.sha، وState plainly يفرّق التخطي عن الرفض', () => {
    const script = stepScript('source');
    const codeOnly = script.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
    expect(codeOnly).not.toContain('github.sha');
    expect(codeOnly).toContain('git ls-remote "$MAIN_BRANCH_URL" refs/heads/main');
    expect(codeOnly.indexOf('reason=superseded-head-sha')).toBeLessThan(codeOnly.lastIndexOf('echo "allowed=true"'));
    expect(codeOnly).toContain('exit 0');
    const src = readFileSync(WORKFLOW, 'utf8');
    expect(src).toContain('concurrency:\n  group: deploy-production\n  cancel-in-progress: false');

    const lines = src.split('\n');
    const stIdx = lines.findIndex((l) => l.includes('name: State plainly whether a deployment actually happened'));
    const runAt = lines.findIndex((l, i) => i > stIdx && /^\s+run: \|$/.test(l));
    const indent = lines[runAt].search(/run:/);
    const body: string[] = [];
    for (let i = runAt + 1; i < lines.length; i += 1) {
      const line = lines[i];
      if (line.trim() === '') { body.push(''); continue; }
      const lead = line.length - line.trimStart().length;
      if (lead <= indent) break;
      body.push(line.slice(indent));
    }
    const r = runStep(body.join('\n'), { HALTED_OUT: 'false', ALLOWED_OUT: 'false', SOURCE_REASON: 'superseded-head-sha' });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('production deploy skipped');
    expect(r.stdout).not.toContain('production deploy refused');
    expect(r.stdout).not.toContain('::warning::');
  });
});

describe('PR1 Q2 — post-deploy-verify يتخطّى الفحص فقط إن تخطّى DP خطوة النشر فعلًا ولا يسلسل مستمعًا رابعًا', () => {
  const pdJobs = (stepsConclusion: string, jobConclusion = 'success') => JSON.stringify({
    jobs: [
      {
        name: 'deploy',
        conclusion: jobConclusion,
        steps: [
          { name: 'Gate on green CI on main for the exact head_sha (fail-closed)', conclusion: 'success' },
          { name: 'Deploy the merged SHA to production', conclusion: stepsConclusion },
        ],
      },
    ],
  });

  it('يُجري التحقق العادي (ran=true) عندما نُفِّذت خطوة النشر فعليًا وعند workflow_dispatch حتى لو تعذّر API', () => {
    const r1 = runPdStep({ MOCK_CURL_JSON: pdJobs('success') });
    expect(r1.status).toBe(0);
    expect(lastOutput(r1.out, 'ran')).toBe('true');

    const r2 = runPdStep({ EVENT_NAME: 'workflow_dispatch', MOCK_CURL_FAIL: '1' });
    expect(r2.status).toBe(0);
    expect(lastOutput(r2.out, 'ran')).toBe('true');
  });

  it('يتخطّى الفحص بهدوء (ran=false برمز 0 مع السبب في الملخص) إن كانت خطوة النشر أو job النشر نفسها skipped', () => {
    const byStep = runPdStep({ MOCK_CURL_JSON: pdJobs('skipped') });
    expect(byStep.status).toBe(0);
    expect(lastOutput(byStep.out, 'ran')).toBe('false');
    expect(byStep.summary).toContain('تخطّي التحقق بعد النشر');
    expect(byStep.stdout).toContain('skipping post-deploy verification');

    const byJob = runPdStep({ MOCK_CURL_JSON: pdJobs('skipped', 'skipped') });
    expect(byJob.status).toBe(0);
    expect(lastOutput(byJob.out, 'ran')).toBe('false');
  });

  it('fail-safe للتحقق القراءة-فقط: عطل API أو JSON غير صالح أو بنية غير معروفة لا تُسقط الفحص ولا تتخطّاه (تبقى ran=true)', () => {
    const curlCases: Record<string, string>[] = [
      { MOCK_CURL_FAIL: '1' },
      { MOCK_CURL_JSON: 'not-json{' },
      { MOCK_CURL_JSON: '{"jobs":[]}' },
      { MOCK_CURL_JSON: pdJobs('skipped').replace('Deploy the merged SHA to production', 'renamed-step') },
    ];
    for (const over of curlCases) {
      const r = runPdStep(over);
      expect(r.status).toBe(0);
      expect(lastOutput(r.out, 'ran')).toBe('true');
      expect(r.out).not.toContain('ran=false');
    }
  });

  it('خطوات التحقق في post-deploy-verify مشروطة برغم معرفة أن النشر جرى ولا يوجد workflow رابع عبر workflow_run بعد PDV أو في Sentinel', () => {
    const post = readFileSync(PD_WORKFLOW, 'utf8');
    expect(post).toContain('actions: read');
    for (const name of [
      'uses: actions/checkout@',
      'uses: actions/setup-node@',
      'name: Wait for deploy propagation and verify health contract + commit SHA',
      'name: Production PASS gate (live URL serves the merged commit)',
      'name: Pinned Drive folder is the one the owner chose (digest, not id)',
    ]) {
      const idx = post.split('\n').findIndex((l) => l.trim().replace(/^-\s+/, '').startsWith(name));
      expect(idx, `step not found: ${name}`).toBeGreaterThan(0);
      const block = post.split('\n').slice(idx, idx + 12);
      const nextIdx = block.findIndex((l, i) => i > 0 && /^      - /.test(l));
      const after = block.slice(0, nextIdx === -1 ? block.length : nextIdx).join('\n');
      expect(after).toContain("if: steps.dpdeployed.outputs.ran != 'false'");
    }

    // لا workflow رابع ينتظر اكتمال PDV عبر workflow_run — السلسلة تقف عند PDV.
    const wfDir = '.github/workflows';
    for (const f of readdirSync(wfDir).filter((n) => n.endsWith('.yml'))) {
      const text = readFileSync(join(wfDir, f), 'utf8');
      if (text.includes('workflow_run:')) {
        expect(text, `${f} must not chain from Post-deploy verify`).not.toContain("Post-deploy verify (production)'");
      }
    }
    const sentinel = readFileSync('.github/workflows/sentinel.yml', 'utf8');
    expect(sentinel).not.toContain('workflow_run:');
    expect(sentinel).toContain('schedule:');
    expect(sentinel).toContain('workflow_dispatch:');
  });
});
