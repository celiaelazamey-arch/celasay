#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""حارس مسار «رحلة الزيرو» — كل فصل يُبرهَن بمختبره.

ما يثبته هذا الملف (وكل توكيد فيه قابل لإعادة الإنتاج بالأمر المذكور):
  1. المختبرات الستة تتصرّف كما يدّعي رأس كلٍّ منها: دفتر بدايات من
     النص بأرقامه الوحيدة، بحث بتداخل صرفي وعجز معلن، أتمتة بنقطة
     تعادل وفوترة استهلاك، كشف وسيط سطحي وتصنيف فايب/نو كود، دفتر
     تكلفة خفية يقلب الأرخص، وبوابة نشر تُقاس بعدد الإصدارات.
  2. السجل الملتزَم هو ما تنتجه الأداة الآن من اللقطة، بايتًا ببايت.
  3. البصمة المثبَّتة تعني: أي تعديل يمرّ بلقطة مصدر مراجَعة.
  4. حدود الصدق مفروضة بالبنية: 20 فصلًا بفواصل رسمية صاعدة، 3 فقط
     «نص مفرّغ».
  5. التخريب يُكشف: ترقية فصل وصفي إلى «نص مفرّغ» أو كسر طابع زمني
     أو مرساة تُسقط البوابة.

تشغيل: python3 -m unittest discover -s tests -p 'test_elzero_journey_labs.py'
"""

from __future__ import annotations

import copy
import hashlib
import json
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from tools.elzero_journey_engine import (  # noqa: E402
    LABS,
    REGISTER_PATH,
    anchor_status,
    build_register,
    canonical_bytes,
    parse_meta,
    split_sections,
    validate_register,
)
from tools.elzero_journey_labs import lab01_beginnings as lab01  # noqa: E402
from tools.elzero_journey_labs import lab02_search_skill as lab02  # noqa: E402
from tools.elzero_journey_labs import lab03_automation as lab03  # noqa: E402
from tools.elzero_journey_labs import lab04_ai_future as lab04  # noqa: E402
from tools.elzero_journey_labs import lab05_hidden_costs as lab05  # noqa: E402
from tools.elzero_journey_labs import lab06_content as lab06  # noqa: E402

CAPTURE = ROOT / "docs/evidence/elzero-journey-capture-2026-12-13.md"

# After editing, compare against the reviewed capture before updating this digest.
REGISTER_SHA256 = "85e9a7e13c622fe4cba915b247f64b295ffd76a27672ba58c02b8d3c09e279f9"


def load_register() -> dict:
    return json.loads(REGISTER_PATH.read_text(encoding="utf-8"))


class BeginningsTests(unittest.TestCase):
    def test_ledger_matches_transcript_numbers(self):
        self.assertEqual(len(lab01.free_proofs()), 2)
        paid = lab01.paid_entries()
        self.assertEqual(len(paid), 1)
        self.assertEqual(paid[0]["الإيراد"], 2.0)
        self.assertEqual(lab01.total_measured_income(), 2.0)

    def test_forum_entry_declares_unmeasured_loss(self):
        forum = [e for e in lab01.ENTRIES if "منتدى" in str(e["المشروع"])][0]
        self.assertIsNone(forum["الإيراد"])
        self.assertIn("خسارة", str(forum["الدافع"]))


class SearchSkillTests(unittest.TestCase):
    def test_ranked_hit_for_forum_slowness(self):
        result = lab02.solve("المنتدى بطيء جدًّا")
        self.assertTrue(result["solved"])
        self.assertIn("vBulletin", str(result["problem"]))

    def test_arabic_morphology_matches_by_containment(self):
        result = lab02.solve("كيف أدفع للسيرفر من الخارج")
        self.assertTrue(result["solved"])
        self.assertTrue(str(result["problem"]).startswith("دفع تكاليف"))

    def test_no_match_declares_incacity(self):
        result = lab02.solve("مشكلة طقس الغد في القاهرة")
        self.assertFalse(result["solved"])
        self.assertIn("لا نتيجة", result["reason"])


class AutomationTests(unittest.TestCase):
    STEPS = [20, 15, 25, 10, 30]

    def test_manual_vs_automated_costs(self):
        self.assertEqual(lab03.manual_cost(self.STEPS, 10), 1000)
        self.assertEqual(lab03.automated_cost(240, 10, 10), 340)

    def test_break_even_is_computed(self):
        self.assertEqual(lab03.break_even_runs(self.STEPS, 240, 10), 3)
        self.assertIsNone(lab03.break_even_runs([5], 1000, 10))

    def test_usage_bill_sums_consumption(self):
        self.assertEqual(lab03.usage_bill({"أ": 120.0, "ب": 80.0, "ج": 45.0}, 2.0), 490.0)


class AiFutureTests(unittest.TestCase):
    def test_superficial_middleman_is_flagged(self):
        profile = lab04.programmer_profile(False, False, False)
        self.assertEqual(len(profile["missing"]), 3)
        self.assertIn("وسيط سطحي", profile["verdict"])

    def test_supervisor_profile_passes_all_checks(self):
        profile = lab04.programmer_profile(True, True, True)
        self.assertEqual(profile["missing"], [])

    def test_vibe_vs_nocode_classification(self):
        self.assertTrue(lab04.classify_tool(True, True, False).startswith("Vibe"))
        self.assertTrue(lab04.classify_tool(False, False, True).startswith("No-Code"))
        self.assertTrue(lab04.classify_tool(True, False, False).startswith("هجين"))


class HiddenCostsTests(unittest.TestCase):
    def test_true_cost_includes_hidden_rework_and_learning(self):
        result = lab05.true_cost(10, 5, 8, 2, 10)
        self.assertEqual(result["total"], 115.0)
        self.assertEqual(result["hidden"], 100.0)
        self.assertAlmostEqual(result["hidden_share"], 100 / 115)

    def test_cheapest_true_can_differ_from_cheapest_sticker(self):
        cheap_sticker = {"الاسم": "رخيص الاشتراك", "اشتراك": 10.0, "استهلاك": 5.0, "إصلاح_ساعات": 8.0, "تعلم_ساعات": 2.0, "قيمة_الساعة": 10.0}
        dear_sticker = {"الاسم": "غالي الاشتراك", "اشتراك": 25.0, "استهلاك": 5.0, "إصلاح_ساعات": 1.0, "تعلم_ساعات": 1.0, "قيمة_الساعة": 10.0}
        self.assertEqual(lab05.cheapest_true([cheap_sticker, dear_sticker]), "غالي الاشتراك")


class ContentTests(unittest.TestCase):
    def test_perfectionist_threshold_suppresses_publishing(self):
        self.assertEqual(len(lab06.publishes(0.95)), 1)
        self.assertEqual(len(lab06.publishes(0.85)), 5)
        self.assertEqual(len(lab06.publishes(0.70)), 10)

    def test_extreme_thresholds_bound_the_model(self):
        self.assertEqual(lab06.publishes(0.99), [])
        self.assertEqual(len(lab06.publishes(0.0)), len(lab06.ACHIEVABLE_QUALITY))
        self.assertEqual(lab06.cadence_report((0.7,))[0.7], 10)


class LabCliTests(unittest.TestCase):
    def test_every_lab_runs_as_a_script(self):
        for lab in LABS.values():
            with self.subTest(lab=lab["path"]):
                result = subprocess.run(
                    [sys.executable, lab["path"]],
                    cwd=ROOT, capture_output=True, text=True, timeout=120,
                )
                self.assertEqual(result.returncode, 0, result.stderr)


class RegisterGateTests(unittest.TestCase):
    def test_pinned_register(self):
        raw = REGISTER_PATH.read_bytes()
        self.assertEqual(hashlib.sha256(raw).hexdigest(), REGISTER_SHA256)
        register = load_register()
        self.assertEqual(register["meta"]["captureEvidence"], CAPTURE.relative_to(ROOT).as_posix())
        self.assertTrue(CAPTURE.exists())

    def test_reproduces_from_capture_byte_for_byte(self):
        self.assertEqual(canonical_bytes(build_register(CAPTURE)), REGISTER_PATH.read_bytes())

    def test_capture_meta_and_sections(self):
        markdown = CAPTURE.read_text(encoding="utf-8")
        self.assertEqual(parse_meta(markdown)["videoUrl"], "https://www.youtube.com/watch?v=pQCXOVvSVNk")
        self.assertEqual(len([k for k in split_sections(markdown) if k.startswith("CHAPTER:")]), 20)

    def test_structural_invariants(self):
        register = load_register()
        self.assertEqual(validate_register(register), [])
        chapters = register["chapters"]
        self.assertEqual(len(chapters), 20)
        self.assertEqual([c["rank"] for c in chapters], list(range(1, 21)))
        self.assertEqual(
            [c["timestampSeconds"] for c in chapters],
            [0, 97, 291, 655, 1075, 1345, 1923, 2706, 3161, 3626, 4440, 4979, 5259, 5596, 6525, 6800, 7420, 9024, 9459, 10160],
        )
        self.assertEqual(sum(1 for c in chapters if c["sourceLevel"] == "transcript"), 3)
        self.assertEqual(len(register["labs"]), 6)

    def test_every_lab_anchor_is_applied_in_the_live_tree(self):
        for lab_id, lab in LABS.items():
            with self.subTest(lab=lab_id):
                self.assertEqual(anchor_status(lab["path"], lab["marker"]), "مطبَّق")

    def test_tampering_is_rejected(self):
        register = load_register()

        promoted = copy.deepcopy(register)
        promoted["chapters"][4]["sourceLevel"] = "transcript"  # souq-clone becomes "transcript"
        self.assertNotEqual(validate_register(promoted), [])

        duplicate_stamp = copy.deepcopy(register)
        duplicate_stamp["chapters"][7]["timestampSeconds"] = duplicate_stamp["chapters"][6]["timestampSeconds"]
        self.assertNotEqual(validate_register(duplicate_stamp), [])

        broken_anchor = copy.deepcopy(register)
        broken_anchor["chapters"][0]["lab"]["path"] = "tools/elzero_journey_labs/nope.py"
        self.assertNotEqual(validate_register(broken_anchor), [])


if __name__ == "__main__":
    unittest.main()
