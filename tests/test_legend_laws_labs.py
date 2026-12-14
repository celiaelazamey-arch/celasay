#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""حارس مسار «قوانين أساطير البرمجة الأربعة» — كل فصل يُبرهَن بمختبره.

ما يثبته هذا الملف (وكل توكيد فيه قابل لإعادة الإنتاج بالأمر المذكور):
  1. المختبرات الستة تتصرّف كما يدّعي رأس كلٍّ منها: أصوات متصارعة
     بتصادم معلن واحد، سجل 37 متسق، بوابة ≥3 تقبل الأربعة وترفض
     المختلق، قوانين تُفحص كودًا مع إعلان غير القابل، تدقيق توقيتات
     صحيح واقتباس بلا سياق مرفوض، ونافذة تنسى والسجل يتذكر.
  2. السجل الملتزَم هو ما تنتجه الأداة الآن من اللقطة، بايتًا ببايت.
  3. البصمة المثبَّتة تعني: أي تعديل يمرّ بلقطة مصدر مراجَعة.
  4. حدود الصدق مفروضة بالبنية: 9 فصول بفواصل صاعدة، 2 فقط «نص مفرّغ».
  5. التخريب يُكشف: ترقية فصل لاحق إلى «نص مفرّغ» أو كسر مرساة تُسقط البوابة.

تشغيل: python3 -m unittest discover -s tests -p 'test_legend_laws_labs.py'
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

from tools.legend_laws_engine import (  # noqa: E402
    LABS,
    REGISTER_PATH,
    anchor_status,
    build_register,
    canonical_bytes,
    parse_meta,
    split_sections,
    validate_register,
)
from tools.legend_laws_labs import lab01_three_voices as lab01  # noqa: E402
from tools.legend_laws_labs import lab02_corpus_registry as lab02  # noqa: E402
from tools.legend_laws_labs import lab03_consensus_gate as lab03  # noqa: E402
from tools.legend_laws_labs import lab04_four_laws_codecheck as lab04  # noqa: E402
from tools.legend_laws_labs import lab05_forensic_audit as lab05  # noqa: E402
from tools.legend_laws_labs import lab06_agent_forgets as lab06  # noqa: E402

CAPTURE = ROOT / "docs/evidence/legend-laws-capture-2026-12-13.md"

# After editing, compare against the reviewed capture before updating this digest.
REGISTER_SHA256 = "015e7e574704bd0e66a0b48afc9a8ff3ace4bdbda942e3c94289e97a92532917"


def load_register() -> dict:
    return json.loads(REGISTER_PATH.read_text(encoding="utf-8"))


class ThreeVoicesTests(unittest.TestCase):
    def test_table_holds_the_three_opening_voices(self):
        table = lab01.stance_table()
        self.assertEqual(len(table), 3)
        self.assertEqual({row["legend"] for row in table}, {"Boris Cherny", "DHH", "Linus Torvalds"})

    def test_only_declared_positions_clash_on_writing(self):
        # Linus غير معلن على محور الكتابة في اللقطة فلا يدخل التصادم.
        self.assertEqual(lab01.writing_disagreements(), [("Boris Cherny", "DHH")])

    def test_dhh_motto_and_linus_production_layer_are_recorded(self):
        by_legend = {row["legend"]: row for row in lab01.stance_table()}
        self.assertIn("بأصابعك", str(by_legend["DHH"]["motto_ar"]))
        self.assertIn("إنتاج", str(by_legend["Linus Torvalds"]["production_ar"]))

    def test_layers_mark_undeclared_positions_instead_of_inventing(self):
        layers = lab01.question_layers()
        generation = " ".join(layers["التوليد (من يكتب الكود؟)"])
        self.assertIn("غير معلن", generation)


class CorpusRegistryTests(unittest.TestCase):
    def test_registry_recomputes_the_announced_totals(self):
        self.assertEqual(lab02.total_videos(), 37)
        self.assertEqual(lab02.legend_entries(), 23)
        self.assertTrue(all(count >= 1 for count in lab02.REGISTRY.values()))

    def test_hours_claim_is_internally_consistent(self):
        self.assertAlmostEqual(lab02.average_hours(), 2.149, delta=0.01)
        self.assertGreater(lab02.watch_days(), 3.0)

    def test_consistency_report_holds_everywhere(self):
        report = lab02.consistency_report()
        self.assertEqual(len(report), 4)
        self.assertTrue(all(row["holds"] for row in report))


class ConsensusGateTests(unittest.TestCase):
    def test_four_laws_pass_and_fabricated_fifth_is_refused(self):
        report = lab03.gate_report()
        self.assertEqual(len(report["accepted"]), 4)
        self.assertEqual(len(report["refused"]), 1)
        self.assertIn("< 3", report["refused"][0]["reasons"][0])

    def test_boundary_exactly_three_legends_passes_two_fails(self):
        three = {"law_ar": "x", "support": [("A", "01:00"), ("B", "02:00"), ("C", "03:00")]}
        two = {"law_ar": "y", "support": [("A", "01:00"), ("B", "02:00")]}
        self.assertTrue(lab03.evaluate_law(three)["accepted"])
        self.assertFalse(lab03.evaluate_law(two)["accepted"])

    def test_untimed_support_is_refused(self):
        candidate = {
            "law_ar": "z",
            "support": [("A", "01:00"), ("B", ""), ("C", "03:00")],
        }
        verdict = lab03.evaluate_law(candidate)
        self.assertFalse(verdict["accepted"])
        self.assertTrue(any("بلا طابع زمني" in reason for reason in verdict["reasons"]))

    def test_empty_support_is_refused(self):
        self.assertFalse(lab03.evaluate_law({"law_ar": "w", "support": []})["accepted"])


class FourLawsCodecheckTests(unittest.TestCase):
    def test_good_sample_passes_the_three_machine_laws(self):
        result = lab04.assess(lab04.GOOD_CODE, lab04.GOOD_TESTS)
        self.assertTrue(result["البساطة"])
        self.assertTrue(result["الاختبار والتحقق"])
        self.assertTrue(result["الكود المقروء للبشر"])

    def test_bad_sample_fails_all_three(self):
        result = lab04.assess(lab04.BAD_CODE, lab04.BAD_TESTS)
        self.assertFalse(result["البساطة"])
        self.assertFalse(result["الاختبار والتحقق"])
        self.assertFalse(result["الكود المقروء للبشر"])

    def test_building_law_is_declared_machine_uncheckable(self):
        law2 = lab04.law2_building()
        self.assertFalse(law2["checkable"])
        self.assertIn("ممارسة", str(law2["reason_ar"]))

    def test_failing_tests_fail_the_testing_law(self):
        self.assertFalse(lab04.law3_tested(lab04.GOOD_CODE, "assert grade_for(95) == 'F'"))


class ForensicAuditTests(unittest.TestCase):
    def test_timestamp_formatting(self):
        self.assertEqual(lab05.format_timestamp(59), "0:59")
        self.assertEqual(lab05.format_timestamp(1011), "16:51")
        self.assertEqual(lab05.format_timestamp(3600), "1:00:00")
        with self.assertRaises(ValueError):
            lab05.format_timestamp(-1)

    def test_intro_clip_timestamps_match_the_description(self):
        rows = lab05.audit_intro_clips()
        self.assertEqual(len(rows), 4)
        self.assertTrue(all(row["holds"] for row in rows))

    def test_experience_numbers_recompute(self):
        rows = lab05.audit_experience_numbers()
        self.assertTrue(all(row["holds"] for row in rows))

    def test_quote_without_context_is_refused(self):
        verdict = lab05.verdict_for_quote(lab05.SAMPLE_QUOTE_AR, None)
        self.assertFalse(verdict["accepted"])
        self.assertIn("بلا سياق", str(verdict["reason_ar"]))

    def test_same_quote_reads_oppositely_in_two_contexts(self):
        readings = {
            lab05.verdict_for_quote(lab05.SAMPLE_QUOTE_AR, ctx)["reading_ar"]
            for ctx in lab05.CONTEXT_READINGS
        }
        self.assertEqual(len(readings), 2)

    def test_disclosure_audit(self):
        self.assertTrue(lab05.disclosure_audit()["complete"])
        self.assertFalse(lab05.disclosure_audit(["عنصر واحد"])["complete"])


class AgentForgetsTests(unittest.TestCase):
    def test_window_forgets_early_items_and_ledger_recovers(self):
        result = lab06.run_experiment()
        self.assertEqual(result["corpus_size"], 37)
        self.assertEqual(result["evicted"], 29)
        self.assertIsNone(result["window_remembers_0"])
        self.assertIn("أصوات متصارعة", str(result["ledger_remembers_0"]))
        self.assertIsNotNone(result["window_remembers_last"])
        self.assertEqual(result["ledger_size"], 37)

    def test_small_corpus_fits_the_window(self):
        agent = lab06.WindowAgent(window_size=8)
        for item in lab06.build_corpus(3):
            agent.ingest(item)
        self.assertIsNotNone(agent.recall(0))
        self.assertEqual(agent.evicted(3), 0)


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
        self.assertEqual(parse_meta(markdown)["videoUrl"], "https://www.youtube.com/watch?v=CTA4WwMf2I0")
        self.assertEqual(len([k for k in split_sections(markdown) if k.startswith("CHAPTER:")]), 9)

    def test_structural_invariants(self):
        register = load_register()
        self.assertEqual(validate_register(register), [])
        chapters = register["chapters"]
        self.assertEqual(len(chapters), 9)
        self.assertEqual([c["rank"] for c in chapters], list(range(1, 10)))
        self.assertEqual(
            [c["timestampSeconds"] for c in chapters],
            [0, 170, 402, 544, 775, 841, 1004, 1128, 1261],
        )
        self.assertEqual(sum(1 for c in chapters if c["sourceLevel"] == "transcript"), 2)
        self.assertEqual(len(register["labs"]), 6)

    def test_every_lab_anchor_is_applied_in_the_live_tree(self):
        for lab_id, lab in LABS.items():
            with self.subTest(lab=lab_id):
                self.assertEqual(anchor_status(lab["path"], lab["marker"]), "مطبَّق")

    def test_tampering_is_rejected(self):
        register = load_register()

        promoted = copy.deepcopy(register)
        promoted["chapters"][2]["sourceLevel"] = "transcript"  # 06:42 becomes "transcript"
        self.assertNotEqual(validate_register(promoted), [])

        broken_anchor = copy.deepcopy(register)
        broken_anchor["chapters"][0]["lab"]["path"] = "tools/legend_laws_labs/nope.py"
        self.assertNotEqual(validate_register(broken_anchor), [])

        duplicate_stamp = copy.deepcopy(register)
        duplicate_stamp["chapters"][4]["timestampSeconds"] = duplicate_stamp["chapters"][3]["timestampSeconds"]
        self.assertNotEqual(validate_register(duplicate_stamp), [])


if __name__ == "__main__":
    unittest.main()
