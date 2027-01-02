import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

/**
 * `npm run gate` claims to be the CI list in CI's order. That claim rots the
 * moment either side changes alone, so it is a test rather than a paragraph:
 * parse the workflow, parse the gate, compare the sets.
 *
 * The comparison is deliberately about *which steps exist*, not how they are
 * spelled. Several CI steps are multi-line shell blocks or use event variables
 * (`PR_BASE_SHA`) that a local run cannot reproduce; those are listed in
 * LOCAL_IMPOSSIBLE with the reason. Anything else drifting is a failure.
 */

const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
const gate = readFileSync('tools/gate.mjs', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };

function ciStepNames(): string[] {
  // Only the `verify` job: it is the one `npm run gate` mirrors. `e2e` needs a
  // browser download and CodeQL is a GitHub service.
  const verifyStart = ci.indexOf('\n  verify:');
  const verifyEnd = ci.indexOf('\n  e2e:', verifyStart);
  const block = ci.slice(verifyStart, verifyEnd === -1 ? undefined : verifyEnd);
  return [...block.matchAll(/^\s+- name: (.+)$/gm)].map((m) => m[1].trim());
}

function gateStepNames(): string[] {
  // Step objects may be one line or several, so match the name, then the cmd.
  return [...gate.matchAll(/name: '([^']+)',[\s\S]{0,40}?cmd:/g)].map((m) => m[1]);
}

const LOCAL_IMPOSSIBLE: Record<string, string> = {
  Checkout: 'the code is already checked out; there is nothing to clone',
  'Setup Node ${{ matrix.node }}': 'the operator already has a Node; the gate is not an installer',
  'Install dependencies': 'the operator installs; a gate does not mutate node_modules',
  'CELIA local benchmark (overall and code-edit regression gate)':
    'needs PR_BASE_SHA from the pull_request event to diff against the base commit',
  'Upload local benchmark results (including failures)': 'artifact upload, CI-only',
  'Upload zsh build logs on failure': 'artifact upload of build logs, CI-only (no local build dir)',
  'Surface zsh build logs to summary on failure': 'CI step summary, no local equivalent',
  'Comment zsh logs on PR on failure': 'PR comment via GITHUB_TOKEN, CI-only',
  'Upload python logs on failure': 'artifact upload of python logs, CI-only',
  'Surface python failure to PR comment': 'PR comment via GITHUB_TOKEN, CI-only',
};

describe('npm run gate -- --fast is the cheap subset the hook runs', () => {
  it('names four steps that all exist in the full list', () => {
    const fastBlock = gate.slice(gate.indexOf('const FAST_STEPS'), gate.indexOf(']', gate.indexOf('const FAST_STEPS')));
    const fast = [...fastBlock.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(fast).toHaveLength(4);
    const full = new Set(gateStepNames());
    for (const name of fast) expect(full.has(name), `--fast names a step not in STEPS: ${name}`).toBe(true);
  });

  it('is what the pre-push hook calls, and the hook is not the full gate', () => {
    const hooks = readFileSync('tools/installHooks.mjs', 'utf8');
    expect(hooks).toContain('gate -- --fast');
    // A full gate in pre-push measured ~248s; a hook that slow gets bypassed.
    expect(hooks).not.toMatch(/npm run --silent gate \|\|/);
  });
});

describe('npm run gate covers the CI verify job', () => {
  it('parses both sides without silently returning nothing', () => {
    // A regex that stops matching must fail loudly, not compare two empty lists.
    expect(ciStepNames().length).toBeGreaterThan(20);
    expect(gateStepNames().length).toBeGreaterThan(20);
  });

  it('has a gate step for every CI step, except the three that cannot run locally', () => {
    const gateNames = new Set(gateStepNames());
    const missing = ciStepNames().filter(
      (name) => !gateNames.has(name) && !(name in LOCAL_IMPOSSIBLE),
    );
    expect(missing, `CI steps with no gate counterpart: ${missing.join(' | ')}`).toEqual([]);
  });

  it('invents no gate step that CI does not run', () => {
    const ciNames = new Set(ciStepNames());
    // LOCAL_ONLY runs earlier in CI inside another step, so it needs a local
    // name of its own. `npm test` in CI covers repoConsistency; the fast gate
    // runs only that file, so it gets a step with its own name.
    const LOCAL_ONLY = new Set(['README guard (the numbers must agree with the tree)']);
    const extra = gateStepNames().filter((name) => !ciNames.has(name) && !LOCAL_ONLY.has(name));
    expect(extra, `gate steps absent from CI: ${extra.join(' | ')}`).toEqual([]);
  });

  it('runs them in the same order', () => {
    const ciOrder = ciStepNames().filter((n) => !(n in LOCAL_IMPOSSIBLE));
    // Local-only steps appended after the CI sequence are expected; anything
    // interleaved would mean the local run reorders CI.
    const gateOrder = gateStepNames().filter(
      (n) => n !== 'README guard (the numbers must agree with the tree)'
    );
    expect(gateOrder).toEqual(ciOrder);
  });

  it('every gate command is a script or a tool that exists', () => {
    const cmds = [...gate.matchAll(/cmd: '([^']+)'/g)].map((m) => m[1]);
    expect(cmds.length).toBeGreaterThan(20);
    for (const cmd of cmds) {
      const npmRun = cmd.match(/^npm run ([a-z:0-9-]+)/);
      if (npmRun) {
        expect(pkg.scripts[npmRun[1]], `package.json has no script "${npmRun[1]}"`).toBeTruthy();
        continue;
      }
      const gitDiff = cmd.startsWith('git diff');
      if (gitDiff) continue;
      // node/python direct invocations: the file must exist.
      const file = cmd.split(/\s+/).find((token) => token.includes('/'));
      if (file) {
        expect(() => readFileSync(file, 'utf8').length, `missing: ${file}`).not.toThrow();
      }
    }
  });
});

describe('the artefact gate is read-only', () => {
  /**
   * The bug this guards against: `precommit --check` used to regenerate first
   * and compare afterwards, so it repaired the drift it was meant to report and
   * exited 0. Injected into README's readiness table, the wrong number was
   * silently replaced by the right one and CI stayed green — the gate was
   * decorative. It must observe, never repair.
   */
  const runCheck = (): { code: number; output: string } => {
    // لا نورّث NODE_V8_COVERAGE: مزوّد تغطية الأب يضعه لعماله، والحارس
    // الابن ومولّداته المتداخلة (Vitest داخل Vitest) ليسوا جزءًا من قياسه.
    const env = { ...process.env };
    delete env.NODE_V8_COVERAGE;
    try {
      const out = execFileSync('node', ['tools/precommit.mjs', '--check'], { stdio: 'pipe', env });
      return { code: 0, output: String(out) };
    } catch (error) {
      const e = error as { status?: number; stdout?: unknown; stderr?: unknown };
      return { code: e.status ?? 1, output: `${e.stdout ?? ''}${e.stderr ?? ''}` };
    }
  };

  // المهلة مرفوعة صراحة: الحارس الآن يشغّل أيضًا مولّدات تقارير الأدلة
  // (CVAB/Golden يشغّلان مجموعات Vitest فرعية) فتتجاوز الجولة الواحدة
  // مهلة الخمس ثوانٍ الافتراضية — قياسها الفعلي نحو 12 ثانية.
  it('exits 0 and leaves the tree untouched when the artefacts are current', () => {
    const before = readFileSync('README.md', 'utf8');
    // محاولة ثانية عند الانحراف فقط: هذا الفحص يقيس شجرة حيّة بينما عمال
    // متوازون — ومولّدات الحارس نفسهما بعمليات Vitest متداخلة — يعيدون كتابة
    // ملفات متتبَّعة بمحتوى مطابق ثم يستعيدونها. قياسٌ كلّي للشجرة (ككثافة
    // لوحة الاستقلال على مئات الملفات) قد يلتقطها في منتصف إعادة كتابة
    // عابرة فيبدو منحرفًا بينما الحالة بعد انتهاء الجولة نظيفة («الانحراف
    // الوهمي» الذي توثّقه رسالة الفشل أدناه أصلًا). الانحراف الحقيقي ثابت
    // فيفشل في المحاولتين بذات المخرجات؛ الوهمي يزول بعد ثوانٍ.
    let r = runCheck();
    if (r.code !== 0) {
      // تحذير صريح في السجلّ: إعادة المحاولة لا يجوز أن تُخفي سباق كتابة
      // حقيقيًا متكررًا — فإن ظهر هذا التحذير في CI مرارًا دلّ على كاتب
      // فعلي يُطارَد لا على عابر يُنسى. مخرجات المحاولة الأولى كاملة هنا.
      console.warn(`[gateCoverage] suspected phantom drift — first --check reported drift; retrying once:\n${r.output}`);
      r = runCheck();
    }
    // الرسالة تحمل مخرجات الحارس نفسه: عند فشل CI نرى أي مولّد انحرف أو
    // انكسر بدل رقم خروج صامت (annotations الـPR هي من كشفت الفشل أصلًا).
    // وحالة الشجرة لحظة الفشل: ملفات عابرة من عمال متوازية تظهر هنا
    // بالاسم بدل أن نبقى في التخمين (انحراف nexus/readiness الوهمي).
    let tree = '';
    try {
      tree = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' });
    } catch {
      tree = '(git status unavailable)';
    }
    expect(r.code, `precommit --check:\n${r.output}\n--- git status --porcelain ---\n${tree}`).toBe(0);
    expect(readFileSync('README.md', 'utf8')).toBe(before);
  }, 120_000);

  it('is wired to a package script so CI and the gate call the same thing', () => {
    expect(pkg.scripts['artefacts:check']).toBe('node tools/precommit.mjs --check');
  });

  it('restores a dirty tree byte-for-byte, including uncommitted hand edits', () => {
    // The failure this guards: snapshotting per-generator and restoring inline
    // meant an exception or a Ctrl-C mid-run left the writers' output on disk,
    // destroying whatever the author had not committed. The restore now runs
    // per drift, in `finally`, and from a signal handler.
    const paths = ['README.md', 'src/data/nexusMap.json', 'docs/STATE-DOSSIER-AR.md'];
    const before = new Map(paths.map((p) => [p, readFileSync(p)]));

    // A hand edit no generator would produce, appended past the end so the
    // readiness writer cannot simply overwrite the line it sits on.
    const drifted = Buffer.from(
      `${before.get('README.md')!.toString()}\n<!-- gate-restore-probe -->\n`,
      'utf8'
    );

    try {
      writeFileSync('README.md', drifted);
      expect(runCheck().code).toBe(1);
      // The gate must leave the tree exactly as it found it — which for README
      // means WITH the hand edit, not the pre-edit bytes. Asserting equality
      // with `before` here was a contradiction: it demanded that the probe both
      // survive and disappear. (Caught by this test failing.)
      expect(readFileSync('README.md').equals(drifted), 'README.md lost the hand edit').toBe(true);
      for (const p of paths.filter((p) => p !== 'README.md')) {
        expect(readFileSync(p).equals(before.get(p)!), `${p} changed`).toBe(true);
      }
    } finally {
      for (const [p, bytes] of before) writeFileSync(p, bytes);
    }
  }, 60_000);
});
