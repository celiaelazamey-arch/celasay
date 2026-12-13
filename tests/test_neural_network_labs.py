#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""حارس مسار «داخل الشبكة العصبية» — كل فصل يُبرهَن بمختبره، والانحراف يُكشف.

ما يثبته هذا الملف (وكل توكيد فيه قابل لإعادة الإنتاج بالأمر المذكور):
  1. المختبرات الستة تتصرّف كما يدّعي رأس كلٍّ منها: ضيق يرفض خارج نطاقه،
     مصنّف رؤية يمتنع على الحد، تمرير أمامي يقلب القرار بسمة واحدة،
     ثلاث إشارات تعلم تعمل كلٌّ بطريقتها، تلاؤم مفرط يخسر الاختبار،
     ومنحنى تعلم يصعد ويستقر والتكرار لا يضيف معلومة.
  2. السجل الملتزَم هو ما تنتجه الأداة الآن من اللقطة، بايتًا ببايت.
  3. البصمة المثبَّتة تعني: أي تعديل يمرّ بلقطة مصدر مراجَعة.
  4. حدود الصدق مفروضة بالبنية: 9 فصول بفواصل صاعدة، 3 فقط «نص مفرّغ».
  5. التخريب يُكشف: ترقية فصل لاحق إلى «نص مفرّغ» أو كسر مرساة أو طابع
     زمني مكرر تُسقط البوابة.

تشغيل: python3 -m unittest discover -s tests -p 'test_neural_network_labs.py'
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

from tools.neural_network_engine import (  # noqa: E402
    LABS,
    REGISTER_PATH,
    anchor_status,
    build_register,
    canonical_bytes,
    parse_meta,
    split_sections,
    validate_register,
)
from tools.neural_network_labs import lab01_scope_types as lab01  # noqa: E402
from tools.neural_network_labs import lab02_seeing_classifier as lab02  # noqa: E402
from tools.neural_network_labs import lab03_forward_pass as lab03  # noqa: E402
from tools.neural_network_labs import lab04_learning_types as lab04  # noqa: E402
from tools.neural_network_labs import lab05_overfitting as lab05  # noqa: E402
from tools.neural_network_labs import lab06_data_curve as lab06  # noqa: E402

CAPTURE = ROOT / "docs/evidence/gandour-neural-network-capture-2026-12-13.md"

# After editing, compare against the reviewed capture before updating this digest.
REGISTER_SHA256 = "7ba6b86f3b6cfa90cff484c9f099e7b3b230b845ac1da090f74a42f9c2fffc8f"


def load_register() -> dict:
    return json.loads(REGISTER_PATH.read_text(encoding="utf-8"))


class ScopeTypesTests(unittest.TestCase):
    def test_narrow_translates_only_inside_its_scope(self):
        self.assertEqual(lab01.narrow_translate("translate hello"), "مرحبا")
        refusal = lab01.narrow_translate("play chess please")
        self.assertIn("خارج نطاق", refusal)

    def test_narrow_admits_unknown_words_in_scope(self):
        self.assertEqual(lab01.narrow_translate("translate machine learning"), "كلمة خارج قاموسي الضيق")

    def test_general_answers_across_domains_and_admits_low_confidence(self):
        self.assertEqual(lab01.general_assistant("write python code")["domain"], "code")
        self.assertEqual(lab01.general_assistant("أعطني أسرع طريق")["domain"], "navigation")
        unknown = lab01.general_assistant("ما معنى الوعي؟")
        self.assertEqual(unknown["confidence"], "low")

    def test_super_intelligence_is_declared_hypothetical(self):
        described = lab01.describe_super()
        self.assertFalse(described["exists_as_deployed_system"])
        self.assertIn("فرضية", described["status"])


class SeeingClassifierTests(unittest.TestCase):
    def test_clear_cases_decide(self):
        self.assertEqual(lab02.classify((0.10, 0.85))[0], "pedestrian")
        self.assertEqual(lab02.classify((0.85, 0.25))[0], "cyclist")
        self.assertEqual(lab02.classify((0.50, 0.50))[0], "person_with_bike")

    def test_probabilities_sum_to_one(self):
        probs = lab02.probabilities((0.35, 0.75))
        self.assertAlmostEqual(sum(probs.values()), 1.0, places=9)

    def test_boundary_case_abstains_instead_of_guessing(self):
        decision, probs = lab02.classify((0.35, 0.75))
        self.assertIsNone(decision)
        self.assertLess(max(probs.values()), lab02.DEFAULT_THRESHOLD)

    def test_confusion_report_on_labeled_set(self):
        matrix, accuracy = lab02.confusion_report()
        self.assertEqual(accuracy, 1.0)
        self.assertEqual(matrix["pedestrian"]["pedestrian"], 3)
        self.assertEqual(matrix["cyclist"][None], 0)

    def test_decision_flips_across_boundary(self):
        left, right = lab02.boundary_flip_demo()
        self.assertEqual(left, "pedestrian")
        self.assertEqual(right, "person_with_bike")


class ForwardPassTests(unittest.TestCase):
    def test_cases_decide_as_labeled(self):
        expected = {
            "pedestrian-like": "pedestrian",
            "cyclist-like": "cyclist",
            "person-with-bike": "person_with_bike",
        }
        for name, inputs in lab03.CASES.items():
            with self.subTest(case=name):
                result = lab03.forward_pass(inputs)
                self.assertEqual(result["decision"], expected[name])

    def test_probabilities_sum_to_one_and_hidden_shape(self):
        result = lab03.forward_pass(lab03.CASES["cyclist-like"])
        self.assertAlmostEqual(sum(result["probabilities"]), 1.0, places=9)
        self.assertEqual(len(result["hidden"]), 3)
        self.assertGreater(max(result["probabilities"]), 0.5)

    def test_bad_input_width_rejected(self):
        with self.assertRaises(ValueError):
            lab03.forward_pass((0.5, 0.5))


class LearningTypesTests(unittest.TestCase):
    def test_supervised_reaches_perfect_accuracy(self):
        result = lab04.train_supervised()
        self.assertEqual(result["accuracy"], 1.0)

    def test_unsupervised_discovers_two_clusters_without_labels(self):
        centers, assignment = lab04.kmeans(lab04.CLUSTER_POINTS)
        self.assertEqual(assignment, [0, 0, 0, 0, 1, 1, 1, 1])
        for center, expected in zip(centers, [(0.1, 0.1), (3.0, 3.0)]):
            self.assertAlmostEqual(center[0], expected[0], delta=0.3)
            self.assertAlmostEqual(center[1], expected[1], delta=0.3)

    def test_reinforcement_bandit_settles_on_best_arm(self):
        result = lab04.Bandit(seed=3).run(pulls=300)
        self.assertEqual(result["greedy_arm"], 1)  # true reward 0.8 arm
        self.assertEqual(sum(result["pulls"]), 300)
        self.assertGreater(result["pulls"][1], result["pulls"][0])
        self.assertGreater(result["q_values"][1], result["q_values"][2])


class OverfittingTests(unittest.TestCase):
    def test_higher_degree_fits_train_better_and_test_worse(self):
        rows = {row["degree"]: row for row in lab05.compare_degrees()}
        self.assertLess(rows[9]["train_rmse"], rows[3]["train_rmse"])
        self.assertLess(rows[3]["train_rmse"], rows[1]["train_rmse"])
        self.assertGreater(rows[9]["test_rmse"], rows[3]["test_rmse"])
        self.assertLess(rows[3]["test_rmse"], rows[1]["test_rmse"])


class DataCurveTests(unittest.TestCase):
    def test_accuracy_rises_then_plateaus(self):
        rows = lab06.learning_curve()
        self.assertGreater(rows[-1]["accuracy"], rows[0]["accuracy"])
        self.assertAlmostEqual(rows[2]["accuracy"], rows[-1]["accuracy"], delta=0.02)

    def test_repetition_adds_no_information(self):
        trap = lab06.repetition_trap()
        self.assertEqual(trap["repeated_size"], 1000)
        self.assertLess(trap["repeated_accuracy"], trap["unique_accuracy"])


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
        self.assertEqual(parse_meta(markdown)["videoUrl"], "https://www.youtube.com/watch?v=kDPCrNFg3g4")
        self.assertEqual(len([k for k in split_sections(markdown) if k.startswith("CHAPTER:")]), 9)

    def test_structural_invariants(self):
        register = load_register()
        self.assertEqual(validate_register(register), [])
        chapters = register["chapters"]
        self.assertEqual(len(chapters), 9)
        self.assertEqual([c["rank"] for c in chapters], list(range(1, 10)))
        self.assertEqual(
            [c["timestampSeconds"] for c in chapters],
            [0, 170, 223, 526, 766, 858, 1044, 1109, 1197],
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
        promoted["chapters"][3]["sourceLevel"] = "transcript"  # 08:46 becomes "transcript"
        self.assertNotEqual(validate_register(promoted), [])

        broken_anchor = copy.deepcopy(register)
        broken_anchor["chapters"][0]["lab"]["path"] = "tools/neural_network_labs/nope.py"
        self.assertNotEqual(validate_register(broken_anchor), [])

        duplicate_stamp = copy.deepcopy(register)
        duplicate_stamp["chapters"][1]["timestampSeconds"] = duplicate_stamp["chapters"][0]["timestampSeconds"]
        self.assertNotEqual(validate_register(duplicate_stamp), [])


if __name__ == "__main__":
    unittest.main()
