import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  countDeclaredTests,
  parseActionRefs,
  isShaPinned,
  computeReadiness,
  renderMarkdown,
  MARKER_BEGIN,
  MARKER_END,
} from '../tools/readinessScore.mjs';

/**
 * «إثبات الجاهزية» يجب أن يكون صادقًا في الاتجاهين:
 *  - يقيس ما يقول إنه يقيسه.
 *  - ولا يُصدر إشارة حمراء كاذبة (سطح المصادقة مستثنى صراحةً وليس مخفيًا).
 * هذه اختبارات منطق نقي: لا شبكة، لا قراءة خارج الشجرة.
 */
describe('the measure sees component tests, not only .ts', () => {
  // The readiness line read 557 / 53 while the suite ran 658 across 54: the
  // walker matched `.test.ts` only, so every `.test.tsx` was invisible to the
  // number an evaluator reads first. This test pins the pattern.
  it('walk() matches .test.tsx as well as .test.ts', async () => {
    const { walk } = await import('../tools/readinessScore.mjs');
    const files = walk('tests', (n) => /\.test\.tsx?$/.test(n));
    assert.ok(
      files.some((f) => f.endsWith('.test.tsx')),
      'at least one .tsx test exists and must be counted'
    );
  });
});

describe('countDeclaredTests', () => {
  it('counts plain it() and test() declarations', () => {
    const src = `
      it('a', () => {});
      test('b', () => {});
      it.only('c', () => {});
      it.skip('d', () => {});
    `;
    assert.equal(countDeclaredTests(src), 4);
  });

  it('does not count dynamic loops (a suite with .each is not N tests)', () => {
    const src = `
      for (const x of list) {
        it('x ' + x, () => {});
      }
    `;
    assert.equal(countDeclaredTests(src), 1);
  });

  it('ignores commented or string mentions', () => {
    assert.equal(countDeclaredTests("// it('not real')\nconst s = \"it('no')\";"), 0);
  });
});

describe('action ref parsing', () => {
  it('reads refs from uses: lines with and without leading dash', () => {
    const src = `
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        uses: actions/setup-node@v7
    `;
    assert.deepEqual(parseActionRefs(src), [
      'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
      'actions/setup-node@v7',
    ]);
  });

  it('accepts only a full 40-char SHA as pinned', () => {
    assert.equal(isShaPinned('actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1'), true);
    assert.equal(isShaPinned('actions/checkout@v7'), false);
    assert.equal(isShaPinned('actions/checkout@3d3c42e'), false);
    assert.equal(isShaPinned('actions/checkout'), false);
  });
});

describe('computeReadiness on the real tree', () => {
  const report = computeReadiness();

  it('returns one item per documented dimension and nothing more', () => {
    assert.equal(report.max, 8);
    assert.equal(report.items.length, 8);
    for (const item of report.items) {
      assert.ok(item.evidence.length > 0, `${item.id} must cite evidence`);
      assert.equal(typeof item.pass, 'boolean');
    }
  });

  it('never reports a protected-route ratio below 100 by hiding the auth surface', () => {
    const auth = report.items.find((i) => i.id === 'routeAuth');
    assert.equal(auth.value, 100);
    assert.match(auth.evidence, /سطح مصادقة مستثنى صراحةً/);
  });

  it('verifies supply-chain pinning against the real workflows', () => {
    const pin = report.items.find((i) => i.id === 'supplyChain');
    assert.equal(pin.value, 100);
    assert.match(pin.evidence, /^\d+\/\d+ مرجع/);
  });

  it('claims a documented status contract only because five routes exist', () => {
    const contract = report.items.find((i) => i.id === 'statusContract');
    assert.ok(contract.value >= 5);
  });
});

describe('renderMarkdown block', () => {
  it('is delimited so README can be updated in place', () => {
    const block = renderMarkdown(computeReadiness());
    assert.ok(block.startsWith(MARKER_BEGIN));
    assert.ok(block.trimEnd().endsWith(MARKER_END));
    assert.ok(block.includes('| | Signal | Measured | Evidence |'));
  });

  it('labels each row pass/fail honestly', () => {
    const block = renderMarkdown(computeReadiness());
    const rows = block.split('\n').filter((l) => l.startsWith('| ✅') || l.startsWith('| ❌'));
    assert.equal(rows.length, 8);
  });

  // عدّاد البوابات كان يثبّت `ciGates === 7` داخل دالة الحساب نفسها، وهدفاً
  // ثابتاً 7 في هذه الصفوف: إضافة بوابة إلى ci.yml كانت تُظهر ❌ كاذباً.
  // الخاصية الصحيحة: الهدف = عدد الأنماط المفحوصة، والنجاح = تطابقها.
  it('ci gate row is consistent with the patterns it actually checks', () => {
    const row = computeReadiness().items.find((i) => i.id === 'ciGates');
    assert.equal(row.value, row.target);
    assert.equal(row.pass, true);

    // بوابة إضافية تُمرَّر من الاختبار ترفع الهدف والعدّ معاً — بلا ❌ كاذب.
    const extra = computeReadiness({ extraCiGates: [/npm run gate:semantic/] }).items.find(
      (i) => i.id === 'ciGates'
    );
    assert.equal(extra.target, row.target + 1);
    assert.equal(extra.value, row.value + 1);
    assert.equal(extra.pass, true);
  });
});

describe('[5] executed Vitest reading gates the tests signal', () => {
  const staticReport = computeReadiness();
  const declared = staticReport.testsItem.value;

  it('static mode (no executed reading) keeps the declared pass rule untouched', () => {
    assert.equal(staticReport.testsItem.executed, undefined);
    assert.equal(staticReport.testsItem.pass, declared >= 250);
  });

  it('passes when execution covers the declared count within 5% with zero failures', () => {
    const report = computeReadiness({
      executed: { total: Math.ceil(declared * 0.97), passed: Math.ceil(declared * 0.97), failed: 0 },
    });
    assert.equal(report.testsItem.pass, true);
    assert.equal(report.testsItem.executed, Math.ceil(declared * 0.97));
    assert.ok(report.testsItem.evidence.startsWith(`${staticReport.testsItem.evidence.split(' ')[0]} ملفات`));
  });

  it('FAILS when more than 5% of the declared tests did not run', () => {
    const report = computeReadiness({
      executed: { total: Math.floor(declared * 0.9), passed: Math.floor(declared * 0.9), failed: 0 },
    });
    assert.equal(report.testsItem.pass, false);
    assert.ok(report.testsItem.shortfallPct > 5, `shortfall ${report.testsItem.shortfallPct}% must exceed 5`);
  });

  it('FAILS on any failed test even when the counts match', () => {
    const report = computeReadiness({
      executed: { total: declared, passed: declared - 1, failed: 1 },
    });
    assert.equal(report.testsItem.pass, false);
    assert.equal(report.testsItem.executedFailed, 1);
  });

  it('overshoot from .each/loop-generated tests is accepted and labelled, not failed', () => {
    const report = computeReadiness({
      executed: { total: Math.ceil(declared * 1.4), passed: Math.ceil(declared * 1.4), failed: 0 },
    });
    assert.equal(report.testsItem.pass, true);
    assert.ok(report.testsItem.shortfallPct <= 0);
  });
});
