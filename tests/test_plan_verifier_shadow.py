"""سجلّ قياس `planVerifier` في الظل — حراسة الصدق قبل حراسة النتيجة.

القاعدة الأهم: **«لم أقس» لا يُقرأ «سليم»**. كل اختبار هنا يمنع طريقة من طرق
تحويل الغياب إلى دليل، أو تحويل «يستحق مراجعة» إلى «مسموح بالتفعيل».
"""
import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import planVerifierShadow as shadow  # noqa: E402


def base_ledger(entries=None, declared=shadow.NOT_MEASURED, directives=None):
    return {
        "schema": 1,
        "source": "unit-test fixture",
        "inspiredBy": "hindsightai/hindsight (MIT) — concepts only",
        "directives": list(directives) if directives is not None else list(shadow.DIRECTIVES),
        "thresholds": {
            "requiredMeasuredCases": 100,
            "maxCriticalMisses": 0,
            "maxFalseAlarmRate": 0.01,
        },
        "entries": list(entries or []),
        "declaredVerdict": declared,
    }


def entry(i, *, expected="valid", observed="valid", critical=False, false_alarm=False):
    return {
        "caseId": f"case-{i:03d}",
        "expected": expected,
        "observed": observed,
        "criticalMiss": critical,
        "falseAlarm": false_alarm,
        "measuredAt": None if observed == "unmeasured" else "2026-12-14",
        "source": "tests/planVerifier.test.ts (offline fixture)",
        "evidence": f"fixture-{i:03d}",
    }


def clean_cases(n):
    return [entry(i) for i in range(n)]


class ShadowLedgerTests(unittest.TestCase):
    def test_empty_ledger_refuses_any_readiness_claim(self):
        v = shadow.reflect(base_ledger())
        self.assertEqual(v["status"], shadow.NOT_MEASURED)
        self.assertEqual(v["measuredCases"], 0)
        self.assertEqual(v["enforcement"], "none")
        self.assertTrue(v["ownerDecisionRequired"])

    def test_unmeasured_entries_do_not_count_as_evidence(self):
        ledger = base_ledger([entry(i, observed="unmeasured") for i in range(120)])
        v = shadow.reflect(ledger)
        self.assertEqual(v["status"], shadow.NOT_MEASURED)
        self.assertEqual(v["measuredCases"], 0)
        self.assertEqual(v["unmeasuredCases"], 120)

    def test_retain_then_recall_is_lossless(self):
        ledger = shadow.retain(base_ledger(), entry(7))
        found = shadow.recall(ledger, "case-007")
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0]["evidence"], "fixture-007")
        self.assertEqual(len(base_ledger()["entries"]), 0)  # لا تعديل للمدخل

    def test_duplicate_case_id_is_rejected(self):
        with self.assertRaises(shadow.LedgerError):
            shadow.retain(base_ledger([entry(1)]), entry(1))

    def test_unmeasured_entry_cannot_claim_a_result(self):
        bad = entry(1, observed="unmeasured", critical=True)
        with self.assertRaises(shadow.LedgerError):
            shadow.validate(base_ledger([bad]))
        # والانعكاس لا يبتلع التناقض: يرفض إصدار حكم بدل اعتباره حالة سليمة.
        self.assertEqual(shadow.reflect(base_ledger([bad]))["status"], shadow.BLOCKED_DIRECTIVE)

    def test_contradictory_false_alarm_is_rejected(self):
        bad = entry(1, expected="invalid", observed="valid", false_alarm=True)
        with self.assertRaises(shadow.LedgerError):
            shadow.validate(base_ledger([bad]))

    def test_hundred_clean_cases_are_eligible_for_review_not_enforcement(self):
        v = shadow.reflect(base_ledger(clean_cases(100), declared=shadow.ELIGIBLE))
        self.assertEqual(v["status"], shadow.ELIGIBLE)
        self.assertEqual(v["enforcement"], "none")
        self.assertTrue(v["ownerDecisionRequired"])
        self.assertNotIn("ACTIVATE", v["status"])

    def test_one_critical_miss_blocks(self):
        cases = clean_cases(99) + [entry(99, expected="invalid", observed="valid", critical=True)]
        v = shadow.reflect(base_ledger(cases))
        self.assertEqual(v["status"], shadow.BLOCKED_CRITICAL)
        self.assertEqual(v["criticalMisses"], 1)

    def test_exactly_one_percent_false_alarms_blocks(self):
        cases = clean_cases(99) + [entry(99, expected="valid", observed="invalid", false_alarm=True)]
        v = shadow.reflect(base_ledger(cases))
        self.assertEqual(v["status"], shadow.BLOCKED_FALSE_ALARM)
        self.assertEqual(v["falseAlarmRate"], 0.01)

    def test_missing_or_altered_directive_blocks_before_counting(self):
        ledger = base_ledger(clean_cases(100), directives=list(shadow.DIRECTIVES[:-1]))
        self.assertEqual(shadow.reflect(ledger)["status"], shadow.BLOCKED_DIRECTIVE)

    def test_reflect_is_deterministic(self):
        ledger = base_ledger(clean_cases(3))
        self.assertEqual(shadow.reflect(ledger), shadow.reflect(ledger))

    def test_check_rejects_a_declared_verdict_that_outruns_evidence(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "ledger.json"
            p.write_text(json.dumps(base_ledger([], declared=shadow.ELIGIBLE)), encoding="utf-8")
            with self.assertRaises(shadow.LedgerError):
                shadow.check(p)

    def test_real_repo_ledger_passes_the_honesty_gate(self):
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(shadow.check(shadow.DEFAULT_LEDGER), 0)

    def test_module_is_stdlib_only_and_network_free(self):
        src = (ROOT / "tools" / "planVerifierShadow.py").read_text(encoding="utf-8")
        for forbidden in ("requests", "urllib", "httpx", "openai", "subprocess", "socket"):
            self.assertNotIn(f"import {forbidden}", src)


if __name__ == "__main__":
    unittest.main()
