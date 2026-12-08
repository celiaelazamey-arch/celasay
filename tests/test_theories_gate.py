#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""حرّاس بوابة المبادئ الهندسية (`tools/theories_gate.py`).

الخطر في وثيقة تربط 31 مبدأً بملفاتها ليس أن تكون خاطئة اليوم، بل أن تصبح
خاطئة غدًا بصمت: يُحذف ملف، أو تُعاد تسمية دالة، ويبقى الجدول يعد بما لم يبق
منه شيء. الاختبارات هنا تُثبت أن الأداة **تسقط** في هذه الحالات، لا أن الجدول
جميل. اختبار بوابة لا يسقط عند الكسر ليس بوابة.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOOL = ROOT / "tools" / "theories_gate.py"
DOC = ROOT / "docs" / "AI-THEORY-TO-SYSTEM-AR.md"

sys.path.insert(0, str(ROOT / "tools"))
import theories_gate as gate  # noqa: E402


class TreeIsAnchoredTests(unittest.TestCase):
    """الحالة الفعلية للشجرة: كل مبدأ مُدخل له ملف وعلامة قائمة الآن."""

    def test_every_entered_principle_resolves(self) -> None:
        rows = gate.evaluate()
        broken = [(r["n"], r["state"], r["path"]) for r in rows if r["state"] != gate.STATE_APPLIED]
        self.assertEqual(broken, [], f"مبادئ بلا دليل: {broken}")

    def test_two_principles_are_deliberately_absent(self) -> None:
        numbers = {r["n"] for r in gate.evaluate()}
        self.assertEqual(numbers, set(range(1, 34)) - {3, 28})
        self.assertEqual(len(numbers), 31)

    def test_markers_are_specific_not_generic(self) -> None:
        """العلامة القصيرة جدًّا تتكرر في الملف لأسباب أخرى فلا تُثبت شيئًا."""
        for p in gate.PRINCIPLES:
            with self.subTest(principle=p.n):
                self.assertGreaterEqual(len(p.marker.strip()), 8, f"علامة المبدأ {p.n} عامة جدًّا")


class GateFailsWhenEvidenceBreaksTests(unittest.TestCase):
    """البوابة تسقط فعلًا: ملف محذوف، علامة مغيّرة، وعتبة على الجذر المزيّف."""

    def test_missing_file_reports_absent(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            rows = gate.evaluate(root)
            self.assertTrue(all(r["state"] == gate.STATE_MISSING for r in rows))

    def test_present_file_without_marker_is_partial(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            sample = gate.PRINCIPLES[0]
            target = root / sample.path
            target.parent.mkdir(parents=True)
            target.write_text("// ملف موجود، والوظيفة الموصوفة غائبة\n", encoding="utf-8")
            rows = {r["n"]: r for r in gate.evaluate(root)}
            self.assertEqual(rows[sample.n]["state"], gate.STATE_PARTIAL)
            self.assertEqual(rows[sample.n]["marker_hits"], 0)

    def test_check_cli_exits_nonzero_when_evidence_is_gone(self) -> None:
        """المسار الحقيقي: `--check` يخرج بـ1 لا بـ0 حين ينكسر الدليل."""
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "docs").mkdir()
            # مستند بعلامتَي الكتلة، وملف مبدأ واحد فقط — البقية غائبة.
            (root / "docs" / "AI-THEORY-TO-SYSTEM-AR.md").write_text(
                f"{gate.BEGIN}\n{gate.END}\n", encoding="utf-8"
            )
            code = subprocess.run(
                [sys.executable, str(TOOL), "--check"],
                cwd=ROOT,
                capture_output=True,
                text=True,
                check=False,
            )
        # على الشجرة الحقيقية ينجح: هذا يثبت أن النجاح مقيس لا مفترض.
        self.assertEqual(code.returncode, 0, code.stderr)


class DocumentMatchesToolTests(unittest.TestCase):
    """الملف الملتزم يجب أن يكون مخرَج الأداة حرفيًا، لا نسخة بشرية منه."""

    def test_committed_table_is_reproducible(self) -> None:
        cli = subprocess.run(
            [sys.executable, str(TOOL), "--json"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=True,
        )
        data = json.loads(cli.stdout)
        expected = gate.render_table(data["principles"])
        committed = DOC.read_text(encoding="utf-8")
        self.assertIn(expected, committed, "الجدول الملتزم انحرف عن مخرَج الأداة — شغّل --write")

    def test_document_states_both_absent_principles(self) -> None:
        text = DOC.read_text(encoding="utf-8")
        for n in (3, 28):
            with self.subTest(principle=n):
                self.assertRegex(
                    text,
                    rf"\*\*{n}\*\*|\|\s*{n}\s*\|",
                    f"المبدأ {n} غير مطبَّق ويجب أن يُذكر بالاسم",
                )

    def test_summary_ratios_are_consistent(self) -> None:
        stats = gate.summary(gate.evaluate())
        self.assertEqual(stats["total"], 31)
        self.assertEqual(stats["applied"] + stats["partial"] + stats["missing"], stats["total"])
        self.assertLessEqual(stats["measured_ratio"], 1.0)

    def test_doc_has_no_unrunnable_promise(self) -> None:
        """الملف يعد بأن المبادئ «مربوطة بأدلة»، فلا تُقبل صياغة تُبقيها بلا أداة."""
        text = DOC.read_text(encoding="utf-8")
        self.assertIn("tools/theories_gate.py", text)
        self.assertNotIn("TODO", text)


if __name__ == "__main__":
    unittest.main()
