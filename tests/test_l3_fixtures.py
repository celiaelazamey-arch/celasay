#!/usr/bin/env python3
"""mirror test — نفس مجموعة L3 تُقاس على مرآة بايثون وعلى كود الإنتاج.

القيمة ليست في «اجتياز» الاختبار بل في **منع انحراف النسختين**: إن صحّح
أحدهم `intent.ts` ونسي `arabic_suite.py` (أو العكس)، يفشل هذا الملف بالاسم
والحالة. النسختان تحملان نفس المعجم حالياً، فالمتوقع أن تتطابق النتائج تماماً.

الرقم المثبَّت هنا ليس «دقة» بل نقطة مرجعية للانحدار: خط الأساس المقيس
2026-12-07 على 34 حالة هو 19 صحيح · 7 unknown · 8 نية خاطئة.
"""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

from arabic_suite import detect_intent  # noqa: E402

FIXTURE = ROOT / "tests" / "fixtures" / "intentFixturesL3.json"
BASELINE = ROOT / "tests" / "fixtures" / "intentFixturesL3Baseline.json"
AFTER = ROOT / "tests" / "fixtures" / "intentFixturesL3After.json"

# خط الأساس **قبل** تعديل الأولوية والنفي (2026-12-07). لا يُحدَّث إلا بقرار
# صريح بعد مراجعة أثر كل حالة — والاختبار أدناه يثبت أننا تحسّنّا عليه.
BASELINE_COUNTS = {"total": 34, "correct": 19, "unknown": 7, "wrong_intent": 8}

# بعد تعديل الأولوية + حارس النفي (الدفعة الأولى). أرقام مقيسة لا مُقدَّرة.
EXPECTED_AFTER = {"correct": 34, "unknown": 0, "wrong_intent": 0}


def load_cases() -> list[dict]:
    return json.loads(FIXTURE.read_text(encoding="utf-8"))["cases"]


def outcome(text: str, expected: str) -> str:
    got = detect_intent(text)["intent"]
    if got == expected:
        return "correct"
    return "unknown" if got == "unknown" else "wrong-intent"


class L3FixtureMirror(unittest.TestCase):
    def test_fixture_shape(self) -> None:
        cases = load_cases()
        self.assertEqual(len(cases), BASELINE_COUNTS["total"])
        ids = [c["id"] for c in cases]
        self.assertEqual(len(ids), len(set(ids)), "معرّفات مكرّرة تخلط القياس")
        for c in cases:
            self.assertIn("why", c, f"{c['id']} بلا تفسير — تصبح حالة مجهولة المصدر")
            self.assertIn("family", c)

    def test_improved_over_baseline_and_not_worse_in_any_direction(self) -> None:
        """المرآة بعد التعديل: صحيح أعلى، وخطأ أقل — لا مقايضة."""
        cases = load_cases()
        counts = {"correct": 0, "unknown": 0, "wrong-intent": 0}
        for c in cases:
            counts[outcome(c["text"], c["expected"])] += 1
        self.assertEqual(counts["correct"], EXPECTED_AFTER["correct"])
        self.assertEqual(counts["unknown"], EXPECTED_AFTER["unknown"])
        self.assertEqual(counts["wrong-intent"], EXPECTED_AFTER["wrong_intent"])
        # لا زيادة في الخطر الحقيقي مقابل أي مكسب
        self.assertLessEqual(counts["wrong-intent"], BASELINE_COUNTS["wrong_intent"])
        self.assertGreater(counts["correct"], BASELINE_COUNTS["correct"])

    def test_typescript_and_python_agree_on_every_case(self) -> None:
        """نسختان بلا مرجع مشترك تنحرفان بصمت: صف بصف، لا مجاميع."""
        recorded = json.loads(AFTER.read_text(encoding="utf-8"))
        self.assertEqual(recorded["total"], BASELINE_COUNTS["total"])
        for row in recorded["rows"]:
            py = outcome(row["text"], row["expected"])
            self.assertEqual(
                py,
                row["outcome"],
                f"{row['id']}: بايثون {py} ≠ TypeScript {row['outcome']} — النسختان انحرفتا",
            )

    def test_baseline_file_still_records_the_pre_change_measurement(self) -> None:
        """الملف المحفوظ أرشيف القياس الأول، لا صورة الحاضر.

        لو كُتب فوقه بعد التعديل، لصار «قبل» و«بعد» رقماً واحداً واختفى الدليل.
        """
        recorded = json.loads(BASELINE.read_text(encoding="utf-8"))
        self.assertEqual(recorded["correct"], BASELINE_COUNTS["correct"])
        self.assertEqual(recorded["wrongIntent"], BASELINE_COUNTS["wrong_intent"])

    def test_traps_are_all_correct_and_the_set_still_discriminates(self) -> None:
        """الفخاخ صارت صحيحة **بقصد**: أُغلقت T03 وG01.

        الشرط القديم («لا بد أن يفشل فخّ») كان يخلط بين «المجموعة تكشف عيباً»
        و«المجموعة تُثبت الحماية». الصحيح الآن: الفخاخ كلها صحيحة، والمجموعة
        تُثبت تمييزها بأن ترفض نصاً بلا نية.
        """
        traps = [c for c in load_cases() if c["family"].startswith("trap-") or c["family"] == "greeting-guard"]
        self.assertEqual(len(traps), 12)
        not_correct = [c["id"] for c in traps if outcome(c["text"], c["expected"]) != "correct"]
        self.assertEqual(not_correct, [])
        self.assertEqual(detect_intent("طقس اليوم جميل")["intent"], "unknown")


if __name__ == "__main__":
    unittest.main()
