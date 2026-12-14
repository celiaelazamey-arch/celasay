#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""حارس مسار «الأداة الصح في المكان الصح» — كل محور يُبرهَن بمختبره.

ما يثبته هذا الملف (وكل توكيد فيه قابل لإعادة الإنتاج بالأمر المذكور):
  1. المختبرات الستة تتصرّف كما يدّعي رأس كلٍّ منها: موجّه أداة بمصفوفة
     قدرات من النص وكاشف أداة غلط، مُدقِّق خصوصية برومبت بمثالَي النص،
     بطاقات نماذج أمينة للانقطاع مع مدقّق خطوات ساقطة، وسلاسل بيانات
     للعروض والتوليد بفحوص تغطية، وحساب توفير بوسوم أساسه.
  2. السجل الملتزَم هو ما تنتجه الأداة الآن من اللقطة، بايتًا ببايت.
  3. البصمة المثبَّتة تعني: أي تعديل يمرّ بلقطة مصدر مراجَعة.
  4. حدود الصدق مفروضة بالبنية: 6 فصول بترتيب الأجندة، فصلان فقط
     «نص مفرّغ»، ولا ختم زمنيًّا واحد — الحلقة لم تنشر فصولًا.
  5. التخريب يُكشف: ترقية فصل وصفي إلى «نص مفرّغ» أو اختراع طابع
     زمني أو كسر مرساة تُسقط البوابة.

تشغيل: python3 -m unittest discover -s tests -p 'test_right_tool_labs.py'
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

from tools.right_tool_engine import (  # noqa: E402
    LABS,
    REGISTER_PATH,
    anchor_status,
    build_register,
    canonical_bytes,
    parse_meta,
    split_sections,
    validate_register,
)
from tools.right_tool_labs import lab01_tool_choice as lab01  # noqa: E402
from tools.right_tool_labs import lab02_prompt_specificity as lab02  # noqa: E402
from tools.right_tool_labs import lab03_models_tradeoffs as lab03  # noqa: E402
from tools.right_tool_labs import lab04_presentations as lab04  # noqa: E402
from tools.right_tool_labs import lab05_media_pipeline as lab05  # noqa: E402
from tools.right_tool_labs import lab06_time_and_money as lab06  # noqa: E402

CAPTURE = ROOT / "docs/evidence/ahmed-mamdoh-right-tool-capture-2026-12-13.md"

# After editing, compare against the reviewed capture before updating this digest.
REGISTER_SHA256 = "4f44710bf199d17460bde909bd787912956e781b731bf882db30be3200e5101b"


def load_register() -> dict:
    return json.loads(REGISTER_PATH.read_text(encoding="utf-8"))


class ToolChoiceTests(unittest.TestCase):
    def test_free_camera_routes_to_gemini_from_the_transcript(self):
        verdict = lab01.route({"needs_camera": True, "free_only": True})
        self.assertEqual(verdict["tool"], "gemini")

    def test_google_context_routes_to_gemini(self):
        verdict = lab01.route({"needs_google_context": True})
        self.assertEqual(verdict["tool"], "gemini")

    def test_balanced_task_routes_to_chatgpt(self):
        verdict = lab01.route({"needs_balanced": True})
        self.assertEqual(verdict["tool"], "chatgpt")

    def test_unconstrained_task_stays_unrouted_with_reason(self):
        verdict = lab01.route({})
        self.assertIsNone(verdict["tool"])
        self.assertIn("حدّد المتطلب", verdict["reason"])

    def test_wrong_tool_is_flagged_before_wasted_time(self):
        self.assertIsNotNone(lab01.wrong_tool_check({"needs_camera": True, "free_only": True}, "chatgpt"))
        self.assertIsNone(lab01.wrong_tool_check({"needs_camera": True, "free_only": True}, "gemini"))

    def test_matrix_keeps_unattested_fields_none(self):
        self.assertIsNone(lab01.TOOLS["chatgpt"]["تكامل_google"])
        self.assertFalse(lab01.TOOLS["chatgpt"]["الكاميرا_في_المجاني"])
        self.assertTrue(lab01.TOOLS["gemini"]["الكاميرا_في_المجاني"])


class PromptSpecificityTests(unittest.TestCase):
    def test_transcript_generic_prompt_scores_one_third(self):
        result = lab02.score_prompt({"الموضوع_المحدد": "التسويق"})
        self.assertAlmostEqual(result["score"], 1 / 3)
        self.assertEqual(result["missing"], ["الجمهور", "الغرض_أو_الصيغة"])

    def test_transcript_specific_example_scores_full(self):
        prompt = {
            "الموضوع_المحدد": "تسويق اللوح الذي أستخدمه الآن",
            "الجمهور": "الجمهور المصري",
            "الغرض_أو_الصيغة": "فيديو لمهنة التدريس",
        }
        result = lab02.score_prompt(prompt)
        self.assertEqual(result["score"], 1.0)
        self.assertEqual(result["missing"], [])
        self.assertEqual(lab02.clarifications(prompt), [])

    def test_clarifications_ask_for_every_missing_slot(self):
        questions = lab02.clarifications({"الموضوع_المحدد": "التسويق"})
        self.assertEqual(len(questions), 2)
        self.assertTrue(any("الجمهور المصري" in q for q in questions))


class ModelsTradeoffsTests(unittest.TestCase):
    def test_five_named_models_with_honest_gaps(self):
        self.assertEqual(len(lab03.MODELS), 5)
        self.assertIn("Claude", lab03.MODELS["claude"]["الاسم"])
        self.assertIn("ذُكر بالاسم", lab03.MODELS["claude"]["الحالة"])
        self.assertNotIn("السعر_المنقول", lab03.MODELS["deepseek"])
        self.assertNotIn("السعر_المنقول", lab03.MODELS["grok"])

    def test_chatgpt_card_carries_the_transcript_facts(self):
        card = lab03.MODELS["chatgpt"]
        self.assertTrue(card["الخطر_الموصوف"].startswith("لا يقول لا"))
        self.assertIn("9.5", str(card["التقييم_المنقول"]))

    def test_over_summarize_drops_middle_steps_and_checker_catches_them(self):
        steps = ["أ", "ب", "ج", "د", "هـ", "و"]
        summary = lab03.over_summarize(steps)
        self.assertEqual(summary, ["أ", "و"])
        self.assertEqual(lab03.dropped_steps(steps, summary), ["ب", "ج", "د", "هـ"])
        self.assertEqual(lab03.dropped_steps(steps, steps), [])


class PresentationsTests(unittest.TestCase):
    def test_every_outline_section_gets_a_slide_in_order(self):
        outline = ["مشكلة", "قاعدة", "خلاصة"]
        slides = lab04.build_slides(outline)
        self.assertEqual([s["title"] for s in slides], outline)
        self.assertEqual([s["index"] for s in slides], [1, 2, 3])

    def test_coverage_catches_a_missing_slide(self):
        outline = ["أ", "ب", "ج"]
        full = lab04.coverage(outline, lab04.build_slides(outline))
        self.assertEqual(full["missing"], [])
        partial = lab04.coverage(outline, lab04.build_slides(outline)[:-1])
        self.assertEqual(partial["missing"], ["ج"])


class MediaPipelineTests(unittest.TestCase):
    def test_image_spec_requires_all_parameters(self):
        ok = lab05.image_spec({"الموضوع": "لوح", "الأسلوب": "واقعي", "المقاس": "16:9"})
        self.assertTrue(ok["ok"])
        bad = lab05.image_spec({"الموضوع": "لوح"})
        self.assertFalse(bad["ok"])
        self.assertEqual(bad["missing"], ["الأسلوب", "المقاس"])

    def test_image_spec_rejects_unsupported_aspect(self):
        bad = lab05.image_spec({"الموضوع": "لوح", "الأسلوب": "واقعي", "المقاس": "21:9"})
        self.assertFalse(bad["ok"])

    def test_course_assets_cover_every_module(self):
        modules = ["أساسيات", "مشروع ختامي"]
        self.assertEqual(lab05.assets_coverage(modules, lab05.course_assets(modules))["incomplete"], [])
        broken = lab05.assets_coverage(modules, lab05.course_assets(modules)[:-1])
        self.assertEqual(broken["incomplete"], ["مشروع ختامي"])


class TimeAndMoneyTests(unittest.TestCase):
    def test_saved_hours_uses_the_claimed_range_with_basis_tag(self):
        result = lab06.saved_hours(20)
        self.assertEqual(result["low"], 8.0)
        self.assertEqual(result["high"], 10.0)
        self.assertIn("كما نقلها المتحدث", result["basis"])

    def test_productivity_claim_is_labelled_personal(self):
        self.assertEqual(lab06.PRODUCTIVITY_CLAIM["multiplier"], 5)
        self.assertIn("الشخصية", lab06.PRODUCTIVITY_CLAIM["basis"])

    def test_earn_frame_zeroes_on_any_missing_factor(self):
        full = lab06.earn_frame(0.8, 0.9, 0.7)
        self.assertGreater(full["index"], 0)
        broken = lab06.earn_frame(0.8, 0.0, 0.7)
        self.assertEqual(broken["index"], 0.0)
        self.assertEqual(broken["zeroed_by"], ["ملاءمة_الأداة"])
        self.assertIn("لا ضمان ربح", broken["basis"])

    def test_mistake_check_rejects_wrong_tool_assignment(self):
        self.assertIsNotNone(lab06.mistake_check({"needs_camera": True, "free_only": True}, "chatgpt"))
        self.assertIsNone(lab06.mistake_check({"needs_google_context": True}, "gemini"))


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
        self.assertEqual(parse_meta(markdown)["videoUrl"], "https://www.youtube.com/watch?v=G9zMmtvPFpw")
        self.assertEqual(len([k for k in split_sections(markdown) if k.startswith("CHAPTER:")]), 6)

    def test_structural_invariants(self):
        register = load_register()
        self.assertEqual(validate_register(register), [])
        chapters = register["chapters"]
        self.assertEqual(len(chapters), 6)
        self.assertEqual([c["rank"] for c in chapters], list(range(1, 7)))
        self.assertTrue(all(c["timestampSeconds"] is None for c in chapters))
        self.assertTrue(all(c["timestampLabel"] is None for c in chapters))
        self.assertEqual(sum(1 for c in chapters if c["sourceLevel"] == "transcript"), 2)
        self.assertEqual(len(register["labs"]), 6)

    def test_every_lab_anchor_is_applied_in_the_live_tree(self):
        for lab_id, lab in LABS.items():
            with self.subTest(lab=lab_id):
                self.assertEqual(anchor_status(lab["path"], lab["marker"]), "مطبَّق")

    def test_tampering_is_rejected(self):
        register = load_register()

        promoted = copy.deepcopy(register)
        promoted["chapters"][2]["sourceLevel"] = "transcript"  # presentations becomes "transcript"
        self.assertNotEqual(validate_register(promoted), [])

        invented_stamp = copy.deepcopy(register)
        invented_stamp["chapters"][0]["timestampSeconds"] = 0
        invented_stamp["chapters"][0]["timestampLabel"] = "00:00"
        self.assertNotEqual(validate_register(invented_stamp), [])

        broken_anchor = copy.deepcopy(register)
        broken_anchor["chapters"][0]["lab"]["path"] = "tools/right_tool_labs/nope.py"
        self.assertNotEqual(validate_register(broken_anchor), [])


if __name__ == "__main__":
    unittest.main()
