#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Guard for docs/QUANTUM-LATTICE-LAB-AR.md — the fifth and final guarded doc.

The numbers in this doc are not stored anywhere: they are printed by
tools/quantum_lattice_lab.py at run time. So the guard runs the tool and reads
its output, rather than comparing against a fixture that could itself drift.

Five defects were found when this guard was first written, all of the same
shape: the doc was correct when written and had been overtaken by later work.
  · lock 2 listed as "not solved here" -- it was opened by ECM afterwards
  · "ECM is unavailable, I will not claim to run it" -- it was then run
  · rho steps 1.1e10 / 0.04% -- the sqrt(min) correction made elsewhere
  · fingerprint section said "probable" where the answer was now proven
  · phase gates listed as unmeasured where the tool now measures them
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

DOC = ROOT / "docs" / "QUANTUM-LATTICE-LAB-AR.md"
LAB = ROOT / "tools" / "quantum_lattice_lab.py"
LOCKS = ROOT / "tools" / "rsa_locks" / "locks.json"


def run(*args: str) -> str:
    return subprocess.run(
        [sys.executable, str(LAB), *args],
        capture_output=True,
        text=True,
        check=True,
        cwd=ROOT,
    ).stdout


class ShorSectionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.doc = DOC.read_text(encoding="utf-8")
        cls.out = run("shor", "--n", "15")

    def test_every_published_bases_row_matches_the_tool(self) -> None:
        # الصيغة المنشورة: " a=2:  r=4 · العوامل (3, 5) · f(x): [2, 4, 8, 1]"
        published = re.findall(
            r"a=(\d+):\s+r=(\d+)\s+·\s+العوامل\s+(\([^)]*\)|None)\s+·\s+f\(x\):\s+\[([^\]]*)\]",
            self.doc,
        )
        self.assertGreaterEqual(len(published), 7, "صفوف شور في المستند")

        measured = {
            int(m[0]): (int(m[1]), m[2], m[3].replace(" ", ""))
            for m in re.findall(
                r"a=(\d+):\s+r=(\d+)\s+·\s+العوامل\s+(\([^)]*\)|None)\s+·\s+f\(x\):\s+\[([^\]]*)\]",
                self.out,
            )
        }
        self.assertEqual(len(measured), 7, "الأداة لم تطبع 7 أسس")

        for a, r, factors, fx in published:
            got = measured[int(a)]
            self.assertEqual(int(r), got[0], f"r عند a={a}")
            self.assertEqual(factors.replace(" ", ""), got[1].replace(" ", ""), f"العوامل عند a={a}")
            self.assertEqual(fx.replace(" ", ""), got[2], f"f(x) عند a={a}")

    def test_a14_failure_is_published_as_a_failure(self) -> None:
        # أهم سطر في المستند: دورية صحيحة بلا عوامل. لو حُذف لصار المستند
        # عرضًا لا قياسًا.
        self.assertIn("a=14", self.doc)
        row = next(l for l in self.doc.split("\n") if "a=14:" in l)
        self.assertIn("None", row)
        self.assertIn("لم تُنتج عاملًا", self.doc)
        self.assertIn("a=14: r=2 · العوامل None", self.out)

    def test_qft_amplitude_claim_matches_one_over_sqrt_n(self) -> None:
        # "1/√16 = 1/4" — يُتحقق حسابيًا لا بالثقة.
        self.assertIn("1/√16 = 1/4", self.doc)
        import math

        self.assertAlmostEqual(1 / math.sqrt(16), 0.25)


class LweSectionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.doc = DOC.read_text(encoding="utf-8")
        cls.out = run("lwe", "--dim", "2", "--q", "17")

    def test_parameters_line_matches_the_tool(self) -> None:
        self.assertIn("dim=2 · q=17 · ضوضاء ±1 · حدّ 1 · 120 محاولة", self.doc)
        self.assertIn("dim=2 · q=17 · ضوضاء ±1 · حدّ 1 · 120 محاولة", self.out)

    def test_candidate_table_matches_measured_means(self) -> None:
        measured = re.findall(r"^\s*(\d)\s+([\d.]+)\s+100%\s*$", self.out, re.M)
        self.assertEqual(len(measured), 6, "صفوف جدول المرشحين")

        block = self.doc.split("معادلات | متوسط المرشحين | s الحقيقي ضمنهم")[1]
        block = block.split("```")[0]
        published = re.findall(r"^\s*(\d)\s*\|\s*([\d.]+)\s*\|\s*100%\s*\|?\s*$", block, re.M)
        self.assertEqual(len(published), 6, "صفوف جدول المرشحين في المستند")

        for (eq_a, val_a), (eq_b, val_b) in zip(published, measured):
            self.assertEqual(eq_a, eq_b)
            self.assertAlmostEqual(float(val_a), float(val_b), places=2, msg=f"معادلات={eq_a}")

    def test_the_conclusion_is_the_measured_one(self) -> None:
        # الأداة تقول «يُكسر»؛ المستند يجب أن يقولها لا أن يتجنّبها.
        self.assertIn("يُكسر", self.out)
        self.assertIn("مكسور", self.doc)
        self.assertIn("bound=3", self.doc, "التصحيح الذاتي المسجّل مفقود")


class ContrastTests(unittest.TestCase):
    def test_contrast_line_matches_the_tool(self) -> None:
        out = run("contrast")
        doc = DOC.read_text(encoding="utf-8")
        line = next(l for l in out.split("\n") if "نفس s، ثلاثة تشفيرات" in l)
        self.assertIn(line.strip(), doc)
        self.assertIn("1977^17 mod 8633 = 3369", out)
        self.assertIn("RSA (حتمي): 1977^17 mod 8633 = 3369 ومرة أخرى = 3369", doc)


class LockStatusTests(unittest.TestCase):
    """هذه الحالات أُضيفت بعد أن وجد الحارس أن المستند تجاوزه الواقع."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.doc = DOC.read_text(encoding="utf-8")
        cls.locks = {x["id"]: x for x in json.loads(LOCKS.read_text(encoding="utf-8"))["locks"]}

    def test_lock2_is_not_described_as_unsolved(self) -> None:
        self.assertEqual(self.locks["lock2"]["status"], "SOLVED_AND_VERIFIED")
        self.assertNotIn("غير محلول هنا", self.doc)
        row = next(l for l in self.doc.split("\n") if l.startswith("| الثاني |"))
        self.assertIn("محلول ومتحقَّق", row)
        self.assertIn("131", row)  # البتات لا تتغيّر بتغيّر الحالة

    def test_ecm_is_not_described_as_unavailable(self) -> None:
        # كان: «ECM غير متوفّرة في هذه البيئة، ولن أدّعي تشغيلها» — ثم شُغّلت.
        self.assertNotIn("ولن أدّعي\nتشغيلها", self.doc)
        self.assertIn("7.28", self.doc)
        self.assertIn("الضربتين", self.doc)
        self.assertAlmostEqual(self.locks["lock2"]["solve_seconds"], 7.28)

    def test_rho_step_count_uses_the_smaller_factor(self) -> None:
        import math

        p, q = self.locks["lock2"]["p"], self.locks["lock2"]["q"]
        self.assertEqual(math.isqrt(min(p, q)), 5200880678)
        self.assertIn("5.2×10⁹", self.doc)
        self.assertIn("0.081%", self.doc)
        # الرقم القديم مسموح في فقرة التصحيح فقط.
        body = re.sub(r"^> .*$", "", self.doc, flags=re.M)
        self.assertNotIn("1.1×10¹⁰", body, "الرقم القديم عاد كنص حاكم")
        self.assertNotIn("**0.04%**", body)

    def test_fingerprint_claims_match_what_the_tool_computes(self) -> None:
        """كل بصمة منشورة تُحسب هنا من نفس البيانات.

        المستند سرد أربعة أشكال بلا تسمية؛ الحارس يسمّيها ويتحقق من كل واحدة،
        فلا يمكن أن يُبدَّل رقمٌ بصمت.
        """
        import hashlib

        for lid, block in self.locks.items():
            if lid not in ("lock2", "lock3"):
                continue
            c = block["c"]
            forms = {
                "str(c)": str(c).encode(),
                'str(c)+"\\n"': (str(c) + "\n").encode(),
                "min_be(c)": c.to_bytes((c.bit_length() + 7) // 8, "big"),
                "min_be(c)+8": c.to_bytes((c.bit_length() + 7) // 8 + 8, "big"),
            }
            claimed = block["claimed_sha256"]
            for name, raw in forms.items():
                digest = hashlib.sha256(raw).hexdigest()
                self.assertNotEqual(digest, claimed, f"{lid}: {name} يجب ألا يطابق المعلنة")
            # الشكل المنشور في جدول المستند يطابق حسابه
            if lid == "lock2":
                self.assertIn(hashlib.sha256((str(c) + "\n").encode()).hexdigest()[:8], self.doc)
                self.assertIn(hashlib.sha256(c.to_bytes((c.bit_length() + 7) // 8, "big")).hexdigest()[:8], self.doc)

    def test_plaintext_fingerprint_is_proven_only_for_lock2(self) -> None:
        # المستند يقول «قاطع للثاني، استنتاج للثالث» — وهذا هو الحدّ الصادق.
        self.assertTrue(self.locks["lock2"]["sha256_matches_plaintext"])
        self.assertIn("قاطعًا للقفل الثاني", self.doc)
        self.assertIn("يبقى استنتاجًا", self.doc)
        self.assertEqual(self.locks["lock3"]["status"], "EXTERNAL_BENCHMARK")


class InventoryTests(unittest.TestCase):
    """الجرد يقول «5 محروسة، صفر مرشّح» — والعدد نفسه رقم حاكم.

    لو أُضيف حارس سادس ونسي الجرد، صارت الوثيقة تكذب بصمت. ولو حُذف حارس
    وبقي العدد، صار الجرد يَعِد بحماية غير موجودة.
    """

    # الملفات التي توجد لها حراسة فعلية، بأسمائها في الاختبارات.
    GUARDS = {
        "L3-EXPANDED-BASELINE-AR.md": "tests/intentBaselineL3.test.ts",
        "RSA-LOCK-LAB-AR.md": "tests/test_rsa_lab.py",
        "SEMANTIC-CACHE-THRESHOLD-AR.md": "tests/semanticThresholdDocGuard.test.ts",
        "STATUS-REPORT-AR.md": "tests/test_status_report_guard.py",
        "QUANTUM-LATTICE-LAB-AR.md": "tests/test_quantum_doc_guard.py",
        "VERIFICATION-REPORT-2026-12-12-AR.md": "tests/test_verification_report_guard.py",
    }

    def test_every_doc_listed_has_a_real_guard_file(self) -> None:
        for doc, guard in self.GUARDS.items():
            self.assertTrue((ROOT / "docs" / doc).exists(), f"مستند مفقود: {doc}")
            self.assertTrue((ROOT / guard).exists(), f"حارس مفقود: {guard}")
            # الحارس يجب أن يقرأ مستنده فعلًا، لا أن يوجد باسمه فقط.
            src = (ROOT / guard).read_text(encoding="utf-8")
            self.assertIn(doc.split(".")[0], src, f"{guard} لا يذكر {doc}")

    def test_inventory_states_the_count_it_actually_has(self) -> None:
        inventory = (ROOT / "docs" / "DOC-GUARD-INVENTORY-AR.md").read_text(encoding="utf-8")
        self.assertIn(f"المحروس آليًا ({len(self.GUARDS)})", inventory)
        self.assertIn("(0 متبقٍّ)", inventory)
        for doc in self.GUARDS:
            self.assertIn(doc, inventory, f"الجرد لا يذكر {doc}")

    def test_lock2_repro_is_covered_by_the_rsa_guard(self) -> None:
        # lock2-repro.md ليس له ملف حارس مستقل: حارس RSA يقرأه ضمنيًا.
        src = (ROOT / "tests" / "test_rsa_lab.py").read_text(encoding="utf-8")
        self.assertIn("lock2-repro.md", src)


if __name__ == "__main__":
    unittest.main()
