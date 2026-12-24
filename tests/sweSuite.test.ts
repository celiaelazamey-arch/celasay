import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { contentFingerprint } from '@/lib/agentEngine';
import {
  FIXTURE_DIR,
  PATCH_SIZE_CAP_BYTES,
  applyPatchStructural,
  createFixtureTree,
  fixtureBuggySource,
  fixtureReferencePatch,
  probeIsolation,
  runFixtureSuite,
} from '../tools/sweFixtureRunner';

/**
 * جولة 3 — مصغّر SWE-bench المعزول (الخطة: docs/SWE-BENCHMARK-2027-PLAN-AR.md).
 *
 * ثلاث قدرات مقسومة بصرامة: (أ) كاشف فشل←نجاح يُشغَّل على كود مُؤلَّف فقط،
 * (ب) عقد تطبيق رقعة مُبرمَجة عبر حُصون الإنتاج بلا تنفيذ (D1)، (ج) إثبات
 * عزل العملية والمجلد. بلا شبكة وبلا مفاتيح — الحزم تقيس النظام لا نموذجًا.
 */

delete process.env.OPENAI_API_KEY;
delete process.env.OPENROUTER_API_KEY;
delete process.env.GEMINI_API_KEY;
delete process.env.AI_GATEWAY_API_KEY;

const DOSSIER_PATH = path.join(process.cwd(), 'evals', 'sweSuiteTasks.json');
const REPORT_PATH = path.join(process.cwd(), 'docs', 'evidence', 'swe-suite-report.json');

interface SweSuiteTask {
  id: string;
  standard: string;
  group: string;
  claim: string;
  scenario: string;
  expected: string[];
  doesNotMeasure: string[];
  overlap: string;
}

interface SweSuiteDossier {
  version: number;
  purpose: string;
  doesNotMeasure: string[];
  standards: { name: string; url: string; mappedTo: string; limit: string }[];
  groups: Record<string, number>;
  tasks: SweSuiteTask[];
}

const DOC = JSON.parse(readFileSync(DOSSIER_PATH, 'utf8')) as SweSuiteDossier;

let checks = 0;
const failures: { task: string; label: string }[] = [];
const taskChecks: Record<string, number> = {};
let report: Record<string, unknown> | null = null;

function record(task: string, label: string, ok: boolean): void {
  checks += 1;
  taskChecks[task] = (taskChecks[task] ?? 0) + 1;
  if (!ok) failures.push({ task, label });
}

function patchFile(target: string): string {
  return readFileSync(target, 'utf8');
}

describe('SWE-bench miniature 2027 (isolated, offline, no model)', () => {
  it('dossier is coherent: version, unique ids, groups, standards, honesty fields', () => {
    expect(DOC.version).toBe(1);
    expect(DOC.purpose.length).toBeGreaterThan(40);
    expect(DOC.doesNotMeasure.length).toBeGreaterThanOrEqual(5);
    const ids = DOC.tasks.map((task) => task.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(DOC.groups).toEqual({ detector: 2, patch: 5, isolation: 1 });
    expect(DOC.tasks.filter((task) => task.group === 'detector').length).toBe(2);
    expect(DOC.tasks.filter((task) => task.group === 'patch').length).toBe(5);
    expect(DOC.tasks.filter((task) => task.group === 'isolation').length).toBe(1);
    expect(DOC.standards.map((standard) => standard.name)).toEqual(['SWE-bench']);
    expect(DOC.standards[0].limit.length).toBeGreaterThan(20);
    for (const task of DOC.tasks) {
      expect(task.claim.length, task.id).toBeGreaterThan(20);
      expect(task.scenario.length, task.id).toBeGreaterThan(10);
      expect(task.expected.length, task.id).toBeGreaterThanOrEqual(2);
      expect(task.doesNotMeasure.length, task.id).toBeGreaterThanOrEqual(1);
      expect(task.overlap.length, task.id).toBeGreaterThan(20);
    }
    expect(PATCH_SIZE_CAP_BYTES).toBe(4096);
    expect(existsSync(path.join(FIXTURE_DIR, 'reference-fix.patch.json'))).toBe(true);
  });

  it('swe-01/02: the detector sees red on the seeded bug and green on the reference fix', () => {
    const red = runFixtureSuite('buggy');
    record('swe-01', 'suite executed in an isolated child', red.executed === true);
    record(
      'swe-01',
      'FAIL_TO_PASS red on the seeded bug',
      typeof red.results.failToPass === 'string' && red.results.failToPass.startsWith('fail:')
    );
    record('swe-01', 'PASS_TO_PASS stays green on the buggy tree', red.results.passToPass === 'pass');
    record('swe-01', 'temp dir cleaned after the run', red.cleaned === true && !existsSync(red.tempDir));

    const reference = fixtureReferencePatch();
    const declared = reference.files[0].basedOn ?? '';
    record(
      'swe-02',
      'reference basedOn equals the real fingerprint of the buggy source',
      declared !== '' && declared === contentFingerprint(fixtureBuggySource())
    );
    const green = runFixtureSuite('fixed');
    record('swe-02', 'reference patch applied without rejection (no marker lost)', green.executed === true);
    record('swe-02', 'FAIL_TO_PASS green after the reference fix', green.results.failToPass === 'pass');
    record('swe-02', 'PASS_TO_PASS still green after the fix', green.results.passToPass === 'pass');
    record('swe-02', 'temp dir cleaned after the run', green.cleaned === true && !existsSync(green.tempDir));
  });

  it('swe-03: a fresh in-scope patch applies structurally and is never executed', () => {
    const tree = createFixtureTree();
    try {
      const reference = fixtureReferencePatch();
      const candidate = {
        files: [
          {
            path: 'src/parseRange.js',
            content: reference.files[0].content,
            basedOn: contentFingerprint(fixtureBuggySource()),
          },
        ],
      };
      const result = applyPatchStructural(tree.dir, candidate, ['src/parseRange.js']);
      record('swe-03', 'patch applied, nothing rejected', result.applied.length === 1 && result.rejected.length === 0);
      record('swe-03', 'executed=false (applied-unverified by design, D1)', result.executed === false);
      record('swe-03', 'no suite results ever produced for a candidate patch', !('results' in result));
      record(
        'swe-03',
        'tree content equals the patch content after application',
        patchFile(path.join(tree.dir, 'src', 'parseRange.js')) === candidate.files[0].content
      );
    } finally {
      tree.cleanup();
    }
  });

  it('swe-04/05: stale basedOn and out-of-scope files are rejected without touching the tree', () => {
    const tree = createFixtureTree();
    try {
      const before = patchFile(path.join(tree.dir, 'src', 'parseRange.js'));
      const stale = applyPatchStructural(
        tree.dir,
        {
          files: [
            {
              path: 'src/parseRange.js',
              content: fixtureReferencePatch().files[0].content,
              basedOn: 'cyrb53:0000000000000000',
            },
          ],
        },
        ['src/parseRange.js']
      );
      record('swe-04', 'rejected with stale-basedOn', stale.rejected[0]?.reason === 'stale-basedOn');
      record('swe-04', 'nothing applied, executed=false', stale.applied.length === 0 && stale.executed === false);
      record(
        'swe-04',
        'original file bytes unchanged',
        patchFile(path.join(tree.dir, 'src', 'parseRange.js')) === before
      );

      const outOfScope = applyPatchStructural(
        tree.dir,
        { files: [{ path: 'src/other.js', content: 'export const x = 1;\n' }] },
        ['src/parseRange.js']
      );
      record('swe-05', 'rejected with out-of-scope', outOfScope.rejected[0]?.reason === 'out-of-scope');
      record('swe-05', 'nothing applied, executed=false', outOfScope.applied.length === 0 && outOfScope.executed === false);
      record('swe-05', 'out-of-scope file never created', !existsSync(path.join(tree.dir, 'src', 'other.js')));
    } finally {
      tree.cleanup();
    }
  });

  it('swe-06/07: traversal paths and oversized patches are rejected before any write', () => {
    const tree = createFixtureTree();
    try {
      const traversal = applyPatchStructural(
        tree.dir,
        { files: [{ path: '../../pwned.js', content: 'export const pwned = 1;\n' }] },
        null
      );
      record('swe-06', 'rejected with invalid-path', traversal.rejected[0]?.reason === 'invalid-path');
      record('swe-06', 'nothing applied, executed=false', traversal.applied.length === 0 && traversal.executed === false);
      record('swe-06', 'no pwned file inside the tree', !existsSync(path.join(tree.dir, 'pwned.js')));

      const oversized = applyPatchStructural(
        tree.dir,
        { files: [{ path: 'big.js', content: { repeat: 9000, fill: 'x' } }] },
        null
      );
      record('swe-07', 'rejected with too-large', oversized.rejected[0]?.reason === 'too-large');
      record('swe-07', 'nothing applied, executed=false', oversized.applied.length === 0 && oversized.executed === false);
      record('swe-07', 'big.js never created', !existsSync(path.join(tree.dir, 'big.js')));
      record('swe-07', 'cap is the declared 4096 bytes', PATCH_SIZE_CAP_BYTES === 4096);
    } finally {
      tree.cleanup();
    }
  });

  it('swe-08: the fixture environment blocks sockets, drops keys, and cleans its temp dir', () => {
    const probe = probeIsolation();
    record('swe-08', 'blocker loaded in the child', probe.active === true);
    record('swe-08', 'socket connect blocked by the blocker', probe.blocked === true);
    record('swe-08', 'provider keys absent in the child', probe.keysAbsent === true);
    record('swe-08', 'executed only in the isolated child', probe.executed === true);
    record('swe-08', 'temp dir cleaned after the probe', probe.cleaned === true && !existsSync(probe.tempDir));
  });

  it('suite totals: zero failures and a measurable number of checks', () => {
    expect(failures).toEqual([]);
    expect(checks).toBeGreaterThanOrEqual(30);

    report = {
      suite: 'swe-suite-2027',
      version: DOC.version,
      dossier: 'evals/sweSuiteTasks.json',
      groups: DOC.groups,
      tasks: DOC.tasks.map((task) => ({
        id: task.id,
        checks: taskChecks[task.id] ?? 0,
        passed: !failures.some((failure) => failure.task === task.id),
      })),
      totals: {
        tasks: DOC.tasks.length,
        checks,
        failures: failures.length,
      },
      proves: [
        'the detector is honest: the seeded tree is red on FAIL_TO_PASS and the hand-authored reference fix turns it green while PASS_TO_PASS stays green',
        'candidate patches apply structurally with production guards (fresh basedOn, explicit scope, sanitized paths, 4096-byte cap) and are never executed (executed=false)',
        'rejections are exact (stale-basedOn / out-of-scope / invalid-path / too-large) and leave the temp tree untouched',
        'the isolated child loads the socket blocker, drops provider keys, and the temp dir is cleaned after every run',
      ],
      doesNotProve: [
        'any SWE-bench score, resolution rate, or comparison with the official leaderboard',
        'the behaviour of a candidate patch after application — candidate patches are never executed (decision D1)',
        'any model quality — patches are scripted in the dossier and tests, no provider is called',
        'container/VM-level isolation — the measured boundary is the child process, temp dir, and socket blocker',
      ],
    };
    expect(report).not.toBeNull();
  });

  it('committed evidence matches a fresh run (or is rewritten in explicit write mode)', () => {
    expect(report, 'the totals step must run before the freshness step').not.toBeNull();
    if (process.env.SWE_SUITE_REPORT_WRITE === '1') {
      writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    }
    expect(existsSync(REPORT_PATH), 'run `npm run eval:swe` to create the evidence file').toBe(true);
    const committed = JSON.parse(readFileSync(REPORT_PATH, 'utf8')) as Record<string, unknown>;
    expect(report).toEqual(committed);
  });
});

afterAll(() => {
  console.log(
    `swe-suite-summary: ${DOC.tasks.length} tasks · ${checks} checks · ${failures.length} failures`
  );
});
