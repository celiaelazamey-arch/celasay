#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""حارس مسار «خريطة الطريق إلى AI Engineer» — كل فصل يُبرهَن بمختبره.

ما يثبته هذا الملف (وكل توكيد فيه قابل لإعادة الإنتاج بالأمر المذكور):
  1. المختبرات الستة تتصرّف كما يدّعي رأس كلٍّ منها: قدرات ستٌّ
     بخرائط تخصص موثقة الأساس، موجّه وعمق محسوبان، قرار مسار بثلاث
     حالات، رياضيات ثلاث بأرقام نظرية، SQL حقيقي ونموذج يتعلم،
     وخريطة تُقاس بقاعدة جاهزية معلنة.
  2. السجل الملتزَم هو ما تنتجه الأداة الآن من اللقطة، بايتًا ببايت.
  3. البصمة المثبَّتة تعني: أي تعديل يمرّ بلقطة مصدر مراجَعة.
  4. حدود الصدق مفروضة بالبنية: 12 فصلًا بفواصل صاعدة، 5 فقط «نص مفرّغ».
  5. التخريب يُكشف: ترقية فصل لاحق إلى «نص مفرّغ» أو كسر مرساة تُسقط البوابة.

تشغيل: python3 -m unittest discover -s tests -p 'test_ai_roadmap_labs.py'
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

from tools.ai_roadmap_engine import (  # noqa: E402
    LABS,
    REGISTER_PATH,
    anchor_status,
    build_register,
    canonical_bytes,
    parse_meta,
    split_sections,
    validate_register,
)
from tools.ai_roadmap_labs import lab01_ai_abilities as lab01  # noqa: E402
from tools.ai_roadmap_labs import lab02_specializations_depth as lab02  # noqa: E402
from tools.ai_roadmap_labs import lab03_user_vs_engineer as lab03  # noqa: E402
from tools.ai_roadmap_labs import lab04_math_toolkit as lab04  # noqa: E402
from tools.ai_roadmap_labs import lab05_data_sql_ml as lab05  # noqa: E402
from tools.ai_roadmap_labs import lab06_roadmap_portfolio as lab06  # noqa: E402

CAPTURE = ROOT / "docs/evidence/it-dose-ai-roadmap-capture-2026-12-13.md"

# After editing, compare against the reviewed capture before updating this digest.
REGISTER_SHA256 = "922d8b38e274633d9cfc3e51ee4b84b9bb56b429a33cc8917750b95ee53a2151"


def load_register() -> dict:
    return json.loads(REGISTER_PATH.read_text(encoding="utf-8"))


class AiAbilitiesTests(unittest.TestCase):
    def test_six_abilities_from_the_transcript(self):
        self.assertEqual(len(lab01.ABILITIES), 6)
        self.assertIn("الرؤية وفهم ما أمامك", lab01.ABILITIES)

    def test_specialty_mapping_is_basis_tagged(self):
        vision = lab01.SPECIALTY_FOR["الرؤية وفهم ما أمامك"]
        self.assertEqual(vision["specialty"], "Computer Vision")
        self.assertIn("نص مفرّغ", vision["basis_ar"])
        hearing = lab01.SPECIALTY_FOR["السمع وتمييز الأصوات"]
        self.assertIn("مستنتج", hearing["basis_ar"])

    def test_definition_check_distinguishes_operational_from_marketing(self):
        good = lab01.definition_check("يجعل الحاسوب يفكر بما يشبه البشر في مهام محددة")
        bad = lab01.definition_check("عقل خارق يفهم كل شيء ويدرك ذاته")
        self.assertTrue(good["mentions_imitation"])
        self.assertFalse(bad["mentions_imitation"])


class SpecializationsDepthTests(unittest.TestCase):
    def test_router_covers_the_six_named_specialties(self):
        self.assertEqual(len(lab02.ROUTER), 6)
        self.assertEqual(lab02.route("يفهم اللغة ويكتب ويرد"), "NLP")
        self.assertIsNone(lab02.route("قدرة غير مذكورة"))

    def test_depth_label_boundary_is_declared(self):
        self.assertIn("شبكة", lab02.depth_label(1))
        self.assertIn("أعمق", lab02.depth_label(2))
        with self.assertRaises(ValueError):
            lab02.depth_label(-1)

    def test_forward_pass_probabilities_and_trace_grow_with_depth(self):
        sample = [0.9, 0.2]
        shallow = lab02.forward(sample, lab02.ONE_HIDDEN, lab02.OUTPUT)
        deep = lab02.forward(sample, lab02.THREE_HIDDEN, lab02.OUTPUT)
        self.assertAlmostEqual(sum(shallow["probabilities"]), 1.0, places=9)
        self.assertAlmostEqual(sum(deep["probabilities"]), 1.0, places=9)
        self.assertEqual(len(shallow["trace"]), 2)
        self.assertEqual(len(deep["trace"]), 4)
        self.assertNotEqual(shallow["probabilities"], deep["probabilities"])


class UserVsEngineerTests(unittest.TestCase):
    def test_builder_gets_the_full_roadmap_in_order(self):
        verdict = lab03.route({"build_models": True, "use_tools": True})
        self.assertEqual(verdict["track"], "AI Engineer")
        self.assertIn("الرياضيات", verdict["next_steps"][0])
        self.assertIn("Portfolio", verdict["next_steps"][-1])

    def test_user_only_gets_the_declared_inference_steps(self):
        verdict = lab03.route({"build_models": False, "use_tools": True})
        self.assertEqual(verdict["track"], "AI User")
        self.assertTrue(any("استنتاج" in step for step in verdict["next_steps"]))

    def test_no_answer_stays_undecided_with_the_question(self):
        verdict = lab03.route({"build_models": None, "use_tools": None})
        self.assertEqual(verdict["track"], "غير محسوم")
        self.assertEqual(verdict["next_steps"], [])
        self.assertIn("بناءه", verdict["reason_ar"])


class MathToolkitTests(unittest.TestCase):
    def test_linear_algebra(self):
        self.assertEqual(lab04.dot([1, 2, 3], [4, 5, 6]), 32)
        self.assertEqual(lab04.matvec([[1, 2], [3, 4]], [5, 6]), [17, 39])
        self.assertEqual(lab04.neuron_sum([2, -1], [3, 4], 0.5), 2.5)
        with self.assertRaises(ValueError):
            lab04.dot([1, 2], [1])

    def test_calculus_matches_theory(self):
        self.assertAlmostEqual(lab04.numeric_derivative(lambda x: x * x, 2.0), 4.0, delta=0.01)
        self.assertAlmostEqual(lab04.gradient_descent_quadratic(), 3.0, delta=0.05)

    def test_probability(self):
        self.assertEqual(lab04.expected_value({200.0: 0.9, -50.0: 0.1}), 175.0)
        self.assertAlmostEqual(lab04.bayes(0.5, 0.9, 0.5), 0.9)
        with self.assertRaises(ValueError):
            lab04.bayes(0.5, 0.9, 0.0)


class DataSqlMlTests(unittest.TestCase):
    def setUp(self):
        self.conn = lab05.build_db()

    def test_sql_answers_are_real_query_results(self):
        count = self.conn.execute("SELECT COUNT(*) FROM learners").fetchone()[0]
        self.assertEqual(count, 8)
        self.assertEqual(lab05.average_python_hours(self.conn), 22.5)
        self.assertEqual(lab05.ready_learners(self.conn), 4)
        self.assertEqual(lab05.group_counts(self.conn), {0: 4, 1: 4})

    def test_perceptron_learns_the_pass_pattern(self):
        model = lab05.train_perceptron()
        self.assertEqual(model["train_size"], 8)
        self.assertEqual(model["accuracy"], 1.0)


class RoadmapPortfolioTests(unittest.TestCase):
    def test_progress_follows_roadmap_order(self):
        empty = lab06.progress([])
        self.assertEqual(empty["next_step"], "الرياضيات")
        only_python = lab06.progress(["Python"])
        self.assertEqual(only_python["next_step"], "الرياضيات")
        full = lab06.progress(lab06.ROADMAP_STEPS)
        self.assertIsNone(full["next_step"])
        self.assertEqual(full["remaining"], [])

    def test_unknown_step_is_rejected(self):
        with self.assertRaises(ValueError):
            lab06.progress(["خطوة وهمية"])

    def test_readiness_rule_needs_all_steps_and_two_projects(self):
        self.assertFalse(lab06.portfolio_ready(lab06.ROADMAP_STEPS, 1)["ready"])
        self.assertEqual(lab06.portfolio_ready(lab06.ROADMAP_STEPS, 1)["projects_needed"], 1)
        self.assertTrue(lab06.portfolio_ready(lab06.ROADMAP_STEPS, 2)["ready"])
        partial = lab06.portfolio_ready(["الرياضيات"], 5)
        self.assertFalse(partial["ready"])
        self.assertIn("Python", partial["missing_steps"])

    def test_project_count_must_be_a_non_negative_integer(self):
        for invalid in (-1, 1.5, True):
            with self.subTest(projects=invalid):
                with self.assertRaises(ValueError):
                    lab06.portfolio_ready([], invalid)

    def test_personal_cli_report_and_json_output(self):
        result = subprocess.run(
            [sys.executable, "tools/ai_roadmap_labs/lab06_roadmap_portfolio.py",
             "--completed", "الرياضيات", "--completed", "Python", "--projects", "1", "--json"],
            cwd=ROOT, capture_output=True, text=True, timeout=30,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual(report["progress"]["done_count"], 2)
        self.assertEqual(report["progress"]["next_step"], "تحليل البيانات وSQL")
        self.assertEqual(report["portfolio"]["projects_needed"], 1)
        self.assertFalse(report["portfolio"]["ready"])
        self.assertIn("ليست معيار توظيف", report["readiness_rule"])

    def test_personal_cli_rejects_negative_project_counts(self):
        result = subprocess.run(
            [sys.executable, "tools/ai_roadmap_labs/lab06_roadmap_portfolio.py", "--projects", "-1"],
            cwd=ROOT, capture_output=True, text=True, timeout=30,
        )
        self.assertEqual(result.returncode, 2)
        self.assertIn("غير سالب", result.stderr)

    def test_replacement_frame_declares_its_basis(self):
        frame = lab06.replacement_frame()
        self.assertIn("غير مُستَرجَع", frame["basis_ar"])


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
        self.assertEqual(parse_meta(markdown)["videoUrl"], "https://www.youtube.com/watch?v=MhvuC5xC5fA")
        self.assertEqual(len([k for k in split_sections(markdown) if k.startswith("CHAPTER:")]), 12)

    def test_structural_invariants(self):
        register = load_register()
        self.assertEqual(validate_register(register), [])
        chapters = register["chapters"]
        self.assertEqual(len(chapters), 12)
        self.assertEqual([c["rank"] for c in chapters], list(range(1, 13)))
        self.assertEqual(
            [c["timestampSeconds"] for c in chapters],
            [0, 93, 157, 212, 251, 311, 367, 420, 499, 596, 637, 697],
        )
        self.assertEqual(sum(1 for c in chapters if c["sourceLevel"] == "transcript"), 5)
        self.assertEqual(len(register["labs"]), 6)

    def test_every_lab_anchor_is_applied_in_the_live_tree(self):
        for lab_id, lab in LABS.items():
            with self.subTest(lab=lab_id):
                self.assertEqual(anchor_status(lab["path"], lab["marker"]), "مطبَّق")

    def test_tampering_is_rejected(self):
        register = load_register()

        promoted = copy.deepcopy(register)
        promoted["chapters"][5]["sourceLevel"] = "transcript"  # 05:11 becomes "transcript"
        self.assertNotEqual(validate_register(promoted), [])

        broken_anchor = copy.deepcopy(register)
        broken_anchor["chapters"][0]["lab"]["path"] = "tools/ai_roadmap_labs/nope.py"
        self.assertNotEqual(validate_register(broken_anchor), [])

        duplicate_stamp = copy.deepcopy(register)
        duplicate_stamp["chapters"][7]["timestampSeconds"] = duplicate_stamp["chapters"][6]["timestampSeconds"]
        self.assertNotEqual(validate_register(duplicate_stamp), [])


if __name__ == "__main__":
    unittest.main()
