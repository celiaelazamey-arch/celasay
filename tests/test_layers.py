#!/usr/bin/env python3
"""Tests for tools/layers.py — يثبّت القياسات التي تُعرض للمستخدم.

هذه الاختبارات لا تقيس «جودة الذكاء» بل تمنع انحراف الأرقام المعروضة:
إن تغيّر تطبيع أو ترتيب أو ثابت ميزانية، يفشل الاختبار بدل أن يقدّم
التقرير رقماً قديماً بثقة.
"""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

import layers  # noqa: E402
from arabic_suite import detect_intent  # noqa: E402


class Layer1Tests(unittest.TestCase):
    def test_maximal_collapse_of_written_variants(self) -> None:
        report = layers.layer1_normalize()
        # الأرقام المقيسة: 14 صيغة كتابية تنهار إلى 5 مفاتيح بحث.
        self.assertEqual(report["variants"], 14)
        self.assertEqual(report["distinct_keys"], 5)
        self.assertTrue(report["idempotent"])

    def test_stem_merges_definite_article_and_plural(self) -> None:
        stems = {row["input"]: row["stem"] for row in layers.layer1_normalize()["stems"]}
        self.assertEqual(stems["المدرسة"], "مدرس")
        self.assertEqual(stems["المدرسين"], "مدرس")
        self.assertEqual(stems["وبالمدرسة"], "مدرس")
        self.assertEqual(stems["hello"], "hello")

    def test_documented_non_merge_is_not_regressed_silently(self) -> None:
        for row in layers.layer1_normalize()["deliberate_non_merge"]:
            self.assertFalse(row["merged"], row)


class Layer2Tests(unittest.TestCase):
    def test_rank_is_deterministic_and_stem_aware(self) -> None:
        report = layers.layer2_rank()
        self.assertTrue(report["deterministic"])
        self.assertEqual(report["probes"]["مدرسة"]["top"], "مدرسة النور")
        self.assertEqual(report["probes"]["SCHOOL"]["top"], "school bus")

    def test_empty_query_keeps_original_order(self) -> None:
        self.assertEqual(layers.layer2_rank()["probes"][""]["order"], [0, 1, 2, 3, 4])


class Layer3Tests(unittest.TestCase):
    def test_golden_set_is_fully_matched(self) -> None:
        report = layers.layer3_intent()
        self.assertEqual((report["golden_correct"], report["golden_total"]), (12, 12))

    def test_paraphrase_without_keyword_reports_unknown(self) -> None:
        # كان هذا الحدّ «إعادة الصياغة بلا كلمة مفتاحية تُبقى unknown».
        # بعد إضافة عبارتين مركبتين (`بتفتح فاضية` · `مش بيتحمل`) صار هذا
        # النص مصنَّفاً — والحدّ الصحيح هو أن **ما لا كلمة له فعلاً** يبقى unknown.
        by_text = {row["text"]: row["got"] for row in layers.layer3_intent()["paraphrases"]}
        self.assertEqual(by_text["الصفحة بتفتح فاضية"], "fix")
        self.assertEqual(detect_intent("طقس اليوم جميل")["intent"], "unknown")


class Layer4Tests(unittest.TestCase):
    def test_numbers_and_amounts_all_pass(self) -> None:
        self.assertTrue(layers.layer4_numbers()["all_ok"])

    def test_currency_guard_blocks_bare_number(self) -> None:
        guard = layers.layer4_numbers()["currency_guard"]
        self.assertIsNone(guard["with_guard"])
        self.assertEqual(guard["without_guard"], 5.0)


class Layer5Tests(unittest.TestCase):
    def test_budgets_are_derived_from_source_not_hardcoded(self) -> None:
        report = layers.layer5_budgets()
        c = report["constants"]
        self.assertEqual(c["LOOP_MAX_STEPS"], 5)
        self.assertEqual(c["MAX_TOOL_RESULT_CHARS"], 4_000)
        self.assertEqual(report["derived"]["tool_chars_per_turn"], 20_000)
        # 60,000 / 12,000 = 5 ملفات فقط تملأ السقف الكامل.
        self.assertEqual(report["derived"]["files_that_fit_at_per_file_cap"], 5)
        self.assertEqual(report["derived"]["loop_reserve_ms"], 15_000)

    def test_missing_source_fails_loudly(self) -> None:
        with self.assertRaises(SystemExit):
            layers.read_engine_constants(ROOT / "src" / "lib" / "__absent__.ts")


class FingerprintTests(unittest.TestCase):
    def test_it_uses_the_question_asked_in_the_review(self) -> None:
        fp = layers.fingerprint("اشرح لي طبقات الفهم لدى نماذج الذكاء الاصطناعي وحللها بالتفصيل")
        self.assertEqual(fp["L3_intent"], "explain")
        self.assertEqual(fp["L3_pack"], "msa")
        # لا رقم ولا مبلغ في السؤال — الطبقتان L4 لا تختلقان قيمة.
        self.assertIsNone(fp["L4_spoken_number"])
        self.assertIsNone(fp["L4_amount"])

    def test_json_mode_is_serializable(self) -> None:
        json.dumps(layers.run_all(), ensure_ascii=False)


if __name__ == "__main__":
    unittest.main()
