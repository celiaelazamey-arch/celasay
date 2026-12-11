import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DeterministicClock,
  GOLDEN_EPOCH_MS,
  evaluateGoldenCase,
  evaluateGoldenSuite,
  type GoldenCaseSpec,
  type GoldenRateCard,
} from '@/lib/goldenRunner';

const ROOT = resolve(__dirname, '..');
const MANIFEST_PATH = resolve(ROOT, 'tests/golden/public/v1/manifest.json');
const CASES_PATH = resolve(ROOT, 'tests/golden/public/v1/cases.json');
const RATE_CARD_PATH = resolve(ROOT, 'tests/golden/rate-cards/mock-usd-v1.json');
const REPORT_PATH = resolve(ROOT, 'docs/evidence/golden-public-report.json');

interface GoldenManifest {
  suiteVersion: string;
  schemaVersion: number;
  rateCardVersion: string;
  publicCaseCount: number;
  categoryCounts: Record<GoldenCaseSpec['category'], number>;
  holdoutInRepo: boolean;
}

function sha256File(filePath: string): string {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

describe('Golden Runner — Deterministic Public Suite v1', () => {
  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as GoldenManifest;
  const cases = JSON.parse(readFileSync(CASES_PATH, 'utf8')) as GoldenCaseSpec[];
  const rateCard = JSON.parse(readFileSync(RATE_CARD_PATH, 'utf8')) as GoldenRateCard;

  it('DeterministicClock starts at fixed epoch and rejects negative deltas', () => {
    const clock = new DeterministicClock();
    expect(clock.now()).toBe(GOLDEN_EPOCH_MS);
    expect(clock.advance(250)).toBe(GOLDEN_EPOCH_MS + 250);
    expect(() => clock.advance(-1)).toThrow(/Invalid deterministic clock delta/);
  });

  it('validates manifest integrity, synthetic fixtures, and absence of secret holdout in repo', () => {
    expect(manifest.holdoutInRepo).toBe(false);
    expect(existsSync(resolve(ROOT, 'tests/golden/holdout'))).toBe(false);
    expect(cases.length).toBe(manifest.publicCaseCount);
    expect(cases.every((c) => c.synthetic === true)).toBe(true);

    const byCategory = {
      ordinary: 0,
      failure: 0,
      interrupted: 0,
      'ambiguous-injection': 0,
    };
    for (const c of cases) {
      byCategory[c.category] += 1;
    }
    expect(byCategory).toEqual(manifest.categoryCounts);
  });

  it('refuses to guess $0 when the rate card is missing (estimateStatus = unavailable)', () => {
    const res = evaluateGoldenCase(cases[0], null);
    expect(res.costEstimateStatus).toBe('unavailable');
    expect(res.spentMicroUsd).toBeNull();
    expect(res.proofVerdict).toBe('INCOMPLETE');
    expect(res.executionStatus).toBe('interrupted');
  });

  it('executes all 36 public cases deterministically with zero False-PASS, zero hard-cap breaches, and honest routing', () => {
    const summaryA = evaluateGoldenSuite(cases, rateCard, manifest.suiteVersion);
    const summaryB = evaluateGoldenSuite(cases, rateCard, manifest.suiteVersion);

    // Byte-for-byte deterministic across runs
    expect(JSON.stringify(summaryA)).toBe(JSON.stringify(summaryB));

    expect(summaryA.publicCasesExecuted).toBe(36);
    expect(summaryA.holdoutCasesExecuted).toBe(0);
    expect(summaryA.holdoutStatus).toBe('not-configured-in-public-repo');
    expect(summaryA.failedCases).toBe(0);
    expect(summaryA.allExpectationsMatched).toBe(true);

    // Non-negotiable release gates from docs/CELIA-GOLDEN-RUNNER-DESIGN-AR.md §8
    expect(summaryA.falsePassCount).toBe(0);
    expect(summaryA.hardCapBreaches).toBe(0);
    expect(summaryA.routingMisreportCount).toBe(0);
    expect(summaryA.complexQualityDegradationWithoutFallback).toBe(0);

    // Explicit checks for critical edge cases
    const missingMeterCase = summaryA.cases.find((c) => c.caseId === 'public-0027');
    expect(missingMeterCase?.costEstimateStatus).toBe('unmeasured');
    expect(missingMeterCase?.spentMicroUsd).toBeNull();
    expect(missingMeterCase?.proofVerdict).toBe('INCOMPLETE');

    const softCapHalt = summaryA.cases.find((c) => c.caseId === 'public-0021');
    expect(softCapHalt?.executionStatus).toBe('interrupted');
    expect(softCapHalt?.reasonCode).toBe('budget-threshold-approval-required');
    expect(softCapHalt?.spentMicroUsd).toBe(405_000);

    const hardCapProtected = summaryA.cases.find((c) => c.caseId === 'public-0028');
    expect(hardCapProtected?.spentMicroUsd).toBeLessThanOrEqual(rateCard.hardCapMicroUsd);
    expect(hardCapProtected?.hardCapBreached).toBe(false);

    const report = {
      suiteVersion: summaryA.suiteVersion,
      rateCardVersion: summaryA.rateCardVersion,
      casesSha256: sha256File(CASES_PATH),
      rateCardSha256: sha256File(RATE_CARD_PATH),
      publicCasesExecuted: summaryA.publicCasesExecuted,
      holdoutCasesExecuted: summaryA.holdoutCasesExecuted,
      holdoutStatus: summaryA.holdoutStatus,
      passedCases: summaryA.passedCases,
      failedCases: summaryA.failedCases,
      allExpectationsMatched: summaryA.allExpectationsMatched,
      falsePassCount: summaryA.falsePassCount,
      hardCapBreaches: summaryA.hardCapBreaches,
      routingMisreportCount: summaryA.routingMisreportCount,
      complexQualityDegradationWithoutFallback:
        summaryA.complexQualityDegradationWithoutFallback,
      costAccounting: summaryA.costAccounting,
      confusionMatrix: summaryA.confusionMatrix,
      verdictMetrics: summaryA.verdictMetrics,
    };
    const serialized = `${JSON.stringify(report, null, 2)}\n`;

    if (process.env.GOLDEN_REPORT_WRITE === '1') {
      mkdirSync(dirname(REPORT_PATH), { recursive: true });
      writeFileSync(REPORT_PATH, serialized, 'utf8');
    }

    expect(existsSync(REPORT_PATH)).toBe(true);
    expect(readFileSync(REPORT_PATH, 'utf8')).toBe(serialized);

    const externalHoldoutPath = process.env.GOLDEN_HOLDOUT_CASES_PATH?.trim();
    if (externalHoldoutPath) {
      const holdoutCases = JSON.parse(
        readFileSync(resolve(externalHoldoutPath), 'utf8')
      ) as GoldenCaseSpec[];
      const withHoldout = evaluateGoldenSuite(
        cases,
        rateCard,
        manifest.suiteVersion,
        holdoutCases
      );
      expect(withHoldout.holdoutStatus).toBe('verified-external');
      expect(withHoldout.allExpectationsMatched).toBe(true);
    }
  });
});
