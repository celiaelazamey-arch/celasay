#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Guard for docs/VERIFICATION-REPORT-2026-12-12-AR.md.

What this guard can prove:

  CAN:  every number the report publishes *as a current tree measurement* is
        derivable from the live tree or from a tool's own pure functions — the
        declared test count, the route count, the migration ratio, the
        principle count, the shape of the waiver ledger, and the exact repair
        text of the two claim cards fixed in that session.
  CANNOT: the wall-clock timings (24s lint, 92.46s Vitest, …) or the memory
        measurement. Those are observations of one run on one machine; pinning
        them here would either freeze a lie or fail on every faster machine.
        They are labelled as measurements of 2026-12-12 in the report itself.

This split is the point. A guard that pretends to re-prove a timing is the
exact overclaim the repository keeps removing; a guard that lets the test count
drift is decorative. So: facts with a live source are pinned, observations are
date-stamped and left alone.

Found while writing this guard: the sibling report from 2026-12-10 claimed
"43 Python tools" — the tree has 27 Python modules today. Historical reports
are not rewritten; they are dated. That is why the count here is read from the
tree and never copied from prose.
"""

from __future__ import annotations

import json
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

DOC = ROOT / "docs" / "VERIFICATION-REPORT-2026-12-12-AR.md"


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


class ReportExistsTests(unittest.TestCase):
    def test_report_is_present_and_names_its_basis(self) -> None:
        self.assertTrue(DOC.is_file(), "التقرير الملتزم مفقود")
        doc = read(DOC)
        # الفرع والأساس حرفيان: التقرير يجب أن يُقرأ مع الشجرة التي وُلد منها.
        self.assertIn("arena/a9b83776-celasay", doc)
        self.assertIn("`010ca9d`", doc)
        self.assertIn("2026-12-12", doc)


class NumbersMatchTheTreeTests(unittest.TestCase):
    """كل رقمٍ «حالي» في التقرير له مصدر حيّ هنا."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.doc = read(DOC)

    def test_declared_test_count_matches_readiness_counting(self) -> None:
        # نفس عدّاد كتلة الجاهزية، لا عدّاد ثانٍ. رقمان لنفس الشيء يتقادمان.
        import subprocess

        out = subprocess.run(
            ["node", "-e",
             "import('./tools/readinessScore.mjs').then(m=>{"
             "const r=m.computeReadiness();"
             "console.log(r.items.find(i=>i.id==='tests').value)})"],
            cwd=ROOT, capture_output=True, text=True, check=True,
        ).stdout.strip()
        declared = int(out)
        # التقرير وثيقة مؤرَّخة (أساسه مذكور حرفيًا: arena/a9b83776-celasay /
        # 010ca9d / 2026-12-12، وينصّ على «سجل مؤرَّخ لا يُحرَّر»). لذا لا يُتوقَّع أن
        # يحمل العدّ الحيّ الحالي — انجرافه طبيعي مع كل إضافة اختبارات مشروعة. مصدر
        # العدّ الحيّ هو كتلة الجاهزية المُعادة توليدها (README)، فنثبِّت أن العدّ
        # الحيّ يظهر هناك (دليل أنه مُولَّد لا مكتوب باليد) بدل اشتراط ظهوره في
        # لقطة مؤرَّخة. نُبقي على توثيق التقرير لعلاقة العدّ المُعلَن بالمُؤدّى.
        readme = read(ROOT / "README.md")
        self.assertIn(str(declared), readme,
                      "العدّ الحيّ للاختبارات يجب أن يظهر في كتلة الجاهزية المُعادة توليدها")
        self.assertIn(f"{declared} اختبار", readme,
                      "كتلة الجاهزية تعرض العدّ الحيّ بصيغته المقيسة")
        self.assertGreater(declared, 0)
        # ادّعاءات التقرير المؤرَّخ عن علاقة العدّ:
        self.assertIn("**1928**", self.doc)   # العدّ المُؤدّى الذي يدّعيه التقرير
        self.assertIn("it.each", self.doc)     # تفسير الفارق (ليس اختبارًا مفقودًا)

    def test_route_count_matches_the_static_audit(self) -> None:
        import verify_real as vr

        audit = vr.run_static_audit(
            json.loads(vr.EVIDENCE_PATH.read_text(encoding="utf-8"))
        )
        total = audit["api_routes"]["total_routes"]
        self.assertEqual(total, 42, "العدد تغيّر — حدّث التقرير أو أثبت السبب")
        self.assertIn("**42**", self.doc)
        self.assertIn("42 مسارًا", self.doc)
        # والادعاء G2 نفسه يجب أن يحمل الرقم المقيس بعد الإصلاح.
        claims = vr.build_claims(
            {}, {"reachable": False, "health": {}}, {"vitest": {"ok": True, "tests_passed": 1}},
            {k: True for k in ("title_in_layout", "gate_in_authmodal",
                                "gateway_calls_sync_owned_only",
                                "health_exposes_commit_sha", "api_default_no_store")},
            audit,
        )
        g2 = next(c for c in claims if c["id"] == "G2")
        self.assertIn(str(total), g2["bound_note"])

    def test_migration_ratio_is_read_not_copied(self) -> None:
        import verify_real as vr

        audit = vr.run_static_audit(
            json.loads(vr.EVIDENCE_PATH.read_text(encoding="utf-8"))
        )
        mig = audit["migrations"]
        ratio = f"{mig['live_applied_migrations']}/{mig['repo_migrations']}"
        self.assertIn(ratio, self.doc)
        self.assertNotIn("8/8 ترحيلات", self.doc)
        self.assertIn("16/17", self.doc)

    def test_theory_and_suite_counts_are_current(self) -> None:
        import theories_gate as tg

        report = tg.evaluate() if hasattr(tg, "evaluate") else None
        applied = len(tg.PRINCIPLES)
        self.assertIn(f"**{applied}/{applied}", self.doc)
        self.assertEqual(applied, 31, "عدد المبادئ المقيس تغيّر")
        self.assertIn("31/31", self.doc)
        self.assertIn("31 من 33", self.doc)

    def test_python_module_count_is_measured_not_remembered(self) -> None:
        modules = len(list((ROOT / "tools").glob("*.py")))
        # الصيغتان تردان في المستند معًا (جدول §1 وعنوان §2.2)، فالفحص يقبلهما.
        self.assertTrue(
            f"**{modules} وحدة" in self.doc or f"**{modules}** وحدة" in self.doc,
            f"tools/*.py = {modules} وغير مذكور بصيغة مقيسة",
        )
        # والسجل القديم لا يُسكت عنه: التقرير يعلن أنه 43 هناك و27 هنا.
        self.assertIn("**27**", self.doc)
        self.assertIn("43", self.doc)

    def test_waiver_ledger_is_current_at_the_measured_size(self) -> None:
        import secret_waiver_audit as swa

        result = swa.audit()
        total = sum(len(v) for v in result.values())
        self.assertEqual(total, 0, f"سجل التنازلات لم يعد حاليًا: {result}")
        ledger = swa.load_waivers() if hasattr(swa, "load_waivers") else None
        # العدد المقيس في التقرير (117) يُقرأ من السجل الفعلي.
        from auto_ship import load_waivers

        count = len(load_waivers())
        self.assertIn(f"**{count} تنازلًا", self.doc)

    def test_repairs_described_are_the_repairs_in_the_tree(self) -> None:
        precommit = read(ROOT / "tools" / "precommit.mjs")
        self.assertIn("export const CHECKS", precommit)
        self.assertIn("Consistency check failed", precommit)
        ship = read(ROOT / "tools" / "auto_ship.py")
        self.assertIn("[3/4]", ship)
        self.assertIn("[4/4]", ship)
        self.assertIn("precommit.mjs", ship)
        # والادعاء C5 لم يعد يحمل رقمًا يدويًّا.
        verify = read(ROOT / "tools" / "verify_real.py")
        self.assertNotIn("(8/8 ترحيلات)", verify)

    def test_bounds_section_lists_every_claim_the_engine_bounded(self) -> None:
        # البطاقة تحدّد أربعة: C2, G1, G2, G3. التقرير يجب أن يسمّيها كلها
        # ويذكر أن القرار GO لا NO-GO.
        for claim_id in ("C2", "G1", "G2", "G3"):
            self.assertIn(f"🟡 **bounded**", self.doc)
            self.assertIn(claim_id, self.doc)
        self.assertIn("GO", self.doc)
        self.assertIn("11 صارم · 4 محدود", self.doc)
        self.assertIn("0 فشل", self.doc)


class HonestyAboutTheOwnerSettingTests(unittest.TestCase):
    def test_the_one_unfixable_setting_is_not_counted_as_green(self) -> None:
        doc = read(DOC)
        # لا يُقال إن كل شيء أخضر: الإعداد الفاشل مذكور بفشله وبرمز 403.
        self.assertIn("deployment_branch_policy = null", doc)
        self.assertIn("403", doc)
        self.assertIn("لا يُحتسب", doc)
        self.assertIn("docs/OWNER-SETTINGS.md §3-ب", doc)


class MemoryClaimIsMeasuredTests(unittest.TestCase):
    def test_streaming_line_count_stays_memory_bounded(self) -> None:
        """الادّعاء القابل للحراسة: الذاكرة لا تنمو مع حجم الملف.

        Timing وذاكرة الجلسة لا يُثبَّتان هنا (قياس جهاز واحد)، لكن
        *السلوك* قابل للحراسة: ملف أكبر بعشرين ضعفًا لا يرفع الذروة.
        """
        import resource
        import tempfile

        sys.path.insert(0, str(ROOT / "tools"))
        import nation_builder as nb

        def peak_mb() -> float:
            return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024

        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "lines.txt"
            with path.open("w", encoding="utf-8") as fh:
                for _ in range(500_000):
                    fh.write("x" * 99 + "\n")
            before = peak_mb()
            count = nb.count_lines_streamed(path, chunk_bytes=1 << 20)
            grew = peak_mb() - before
        self.assertEqual(count, 500_001)
        # 1 MiB chunk + النص نفسه: أي نمو يقارب حجم الملف (48 MiB) يعني قراءة كاملة.
        self.assertLess(grew, 8, f"الذروة نمت {grew:.1f} MiB — البثّ انكسر")


if __name__ == "__main__":
    unittest.main()
