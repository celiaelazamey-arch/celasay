#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""اختبارات مقياس اكتمال النظام — البوابة نفسها لا بد أن تكون مفحوصة.

أربعة ادعاءات، بلا شبكة وبلا اعتماديات خارج المعيارية:

1. الحساب: مجموع الأوزان = 100، والنسبة الموزونة تُعاد حسابها من
   الأبعاد كما هو مكتوب في الدليل — فلا يختلف المطبوع عن المحسوب.
2. القراءة: محلّل مخرجات `npm run gate` يميّز النجاح من التوقف عند خطوة
   معيّنة، ويكسر عدّاد Vitest مهما كان الفاصل (| أو ،).
3. الصمت: علامة TODO لا تُعدّ النطاقات البرمجية ('todo' في كانبان)
   علامة إهمال — وإلا صار الفحص نفسه مصدر ضجيج.
4. الشجرة الحية: مسارات API كلها محمية، وعقود الموصلات مكتملة —
   يُقرأ من الملفات الآن لا من رقم محفوظ.
"""

from __future__ import annotations

import importlib.util
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOOL = ROOT / "tools" / "system_completion_audit.py"
REPORT = ROOT / "docs" / "evidence" / "system-completion-report.json"


def load_meter():
    spec = importlib.util.spec_from_file_location("system_completion_audit", TOOL)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules["system_completion_audit"] = module
    spec.loader.exec_module(module)
    return module


class MeterCalculationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.meter = load_meter()

    def test_weights_sum_to_100(self) -> None:
        self.assertEqual(self.meter.WEIGHT_TOTAL, 100)
        self.assertEqual(len(self.meter.DIMENSIONS), 13)

    def test_score_is_recomputable_from_rows(self) -> None:
        rows = [
            {"id": "a", "name": "أ", "weight": 10, "ratio": 1.0, "achieved": 10.0},
            {"id": "b", "name": "ب", "weight": 10, "ratio": 0.5, "achieved": 5.0},
            {"id": "c", "name": "ج", "weight": 10, "ratio": None, "achieved": None},
        ]
        total, achieved, weight, measured = self.meter.score(rows)
        # البُعد غير المقاس (c) يُستثنى من المقام ولا يُحتسب صامتاً.
        self.assertEqual(measured, 2)
        self.assertEqual(weight, 20)
        self.assertAlmostEqual(total, 75.0)
        self.assertAlmostEqual(achieved, 15.0)

    def test_committed_report_agrees_with_its_own_dimensions(self) -> None:
        if not REPORT.is_file():
            self.skipTest("لا يوجد تقرير مكتوب بعد")
        data = json.loads(REPORT.read_text(encoding="utf-8"))
        dims = data["dimensions"]
        self.assertEqual(len(dims), data["dimensions_total"])
        self.assertEqual(len(dims), data["dimensions_measured"])
        self.assertEqual(sum(d["weight"] for d in dims), data["weight_total"])
        self.assertGreaterEqual(data["score_percent"], 0.0)
        self.assertLessEqual(data["score_percent"], 100.0)
        recomputed = 100.0 * sum(d["achieved"] for d in dims) / sum(d["weight"] for d in dims)
        self.assertAlmostEqual(recomputed, data["score_percent"], places=2)


class GateParserTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.meter = load_meter()

    SUCCESS_OUTPUT = """
[1/28] Dependency audit (High/Critical gate)
[2/28] Lint (ESLint 10 flat config)
[3/28] Typecheck
[4/28] Unit + PGlite atomic RPC tests
 Test Files  171 passed (171)
      Tests  2610 passed (2610)
gate: 28/28 steps passed in 240s
"""

    FAILURE_OUTPUT = """
[1/28] Dependency audit (High/Critical gate)
[2/28] Lint (ESLint 10 flat config)
[3/28] Typecheck
[4/28] Unit + PGlite atomic RPC tests
 Test Files  1 failed | 170 passed (171)
      Tests  1 failed | 2609 passed (2610)
GATE FAILED at step 4/28 after 95s
"""

    def test_success_parses_all_steps_and_counters(self) -> None:
        gate = self.meter.parse_gate(self.SUCCESS_OUTPUT)
        self.assertTrue(gate["exit_ok"])
        self.assertEqual(gate["steps_passed"], 28)
        self.assertEqual(gate["steps_total"], 28)
        self.assertEqual(gate["tests_passed"], 2610)
        self.assertEqual(gate["tests_total"], 2610)
        self.assertEqual(gate["step_state"]("Typecheck"), "passed")
        self.assertEqual(gate["step_state"]("Unit + PGlite"), "passed")

    def test_failure_names_the_stopping_step_not_the_whole_run(self) -> None:
        gate = self.meter.parse_gate(self.FAILURE_OUTPUT)
        self.assertFalse(gate["exit_ok"])
        self.assertEqual(gate["steps_passed"], 3)
        # ما سبق الخطوة الفاشلة نجح؛ ما بعدها لم يُشغَّل أصلاً.
        self.assertEqual(gate["step_state"]("Typecheck"), "passed")
        self.assertEqual(gate["step_state"]("Unit + PGlite"), "failed")
        self.assertIsNone(gate["step_state"]("Coverage thresholds"))
        # عدّاد الفاشل بفاصل | لا يُقرأ كـ0.
        self.assertEqual(gate["tests_passed"], 2609)
        self.assertEqual(gate["tests_total"], 2610)

    def test_vitest_counter_tolerates_comma_separator(self) -> None:
        passed, total = self.meter._vitest_counts(
            " Test Files  2 failed, 169 passed (171)", "Test Files")
        self.assertEqual((passed, total), (169, 171))


class TreeTruthTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.meter = load_meter()

    def test_api_routes_are_guarded_or_explicitly_exempt(self) -> None:
        result = self.meter.scan_api_protection()
        self.assertEqual(result["open"], [], "مسار API بلا حماية ولا استثناء مُعلن")
        self.assertEqual(result["ratio"], 1.0)
        self.assertGreaterEqual(result["total"], 34)

    def test_connector_status_contracts_are_complete(self) -> None:
        result = self.meter.scan_connectors()
        self.assertEqual(result["connectors"],
                         sorted(result["with_status_contract"]),
                         "موصل بلا عقد status موحّد")
        self.assertEqual(result["ratio"], 1.0)
        self.assertEqual(len(result["connectors"]), 5)

    def test_todo_heuristic_ignores_domain_strings(self) -> None:
        real = self.meter.REAL_TODO
        domain = [
            "{ id: 'todo', label: 'قائمة الانتظار (Backlog)' }",
            "state: { name: 'Todo' }",
            "q.includes('todo') ||",
            r"/\b(?:tbd|todo|unknown)\b/i",
        ]
        for line in domain:
            self.assertIsNone(real.search(line), line)
        self.assertTrue(real.search("// TODO: إعادة تقييم هذا المسار"))
        self.assertTrue(real.search("# FIXME: حدّ الأداء القديم"))


if __name__ == "__main__":
    unittest.main()
