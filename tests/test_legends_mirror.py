#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""حارس مرآة العظماء — الادعاء كما نُشر، والدرس كما يُختبَر.

ما يثبته هذا الملف (وكل توكيد فيه قابل لإعادة الإنتاج بالأمر المذكور):
  1. السجل الملتزَم هو ما تنتجه الأداة **الآن** من لقطة المقال الملتزَمة،
     بايتًا ببايت — فلا يتقادم بصمت.
  2. البصمة المثبَّتة تعني: أي تعديل يمرّ بلقطة مصدر مراجَعة لا بتحرير JSON.
  3. كل درس مربوط بملف حقيقي **وعلامة نصّية فيه فعلاً** — الانزلاق إلى
     «جزئي» أو «غائب» يفشل البوابة (كما في theories_gate).
  4. الادعاءات المثيرة للنظر تبقى كما نُشرت (نسبة C، وأول OOP) — إثبات أن
     التصحيح يعيش في التوثيق ولا يُدمج في البيانات صامتة.
  5. التخريب يُكشف: تغيير مرساة أو ادعاء أو ترتيب يقلب البوابة.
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

from tools.legends_mirror import (  # noqa: E402
    LESSONS,
    REGISTER_PATH,
    anchor_status,
    build_register,
    canonical_bytes,
    parse_legend,
    split_sections,
    validate_register,
)

CAPTURE = ROOT / "docs" / "evidence" / "codingmirror-legends-capture-2026-12-13.md"

# After editing, compare against the reviewed capture before updating this digest.
REGISTER_SHA256 = "2d383cb5d849bd2bfc5db19139bc29426bea144202e2059c76daba62c4a7a94e"


def load_register() -> dict:
    return json.loads(REGISTER_PATH.read_text(encoding="utf-8"))


class LegendsRegisterTests(unittest.TestCase):
    def test_pinned_register(self):
        raw = REGISTER_PATH.read_bytes()
        self.assertEqual(hashlib.sha256(raw).hexdigest(), REGISTER_SHA256)
        register = load_register()
        self.assertEqual(register["meta"]["captureEvidence"], CAPTURE.relative_to(ROOT).as_posix())
        self.assertTrue((ROOT / register["meta"]["captureEvidence"]).exists())

    def test_reproduces_from_capture_byte_for_byte(self):
        self.assertEqual(canonical_bytes(build_register(CAPTURE)), REGISTER_PATH.read_bytes())

    def test_structural_invariants(self):
        register = load_register()
        self.assertEqual(validate_register(register), [])
        legends = register["legends"]
        self.assertEqual(len(legends), 12)
        self.assertEqual([item["rank"] for item in legends], list(range(1, 13)))
        self.assertEqual(len({item["id"] for item in legends}), 12)
        for item in legends:
            self.assertTrue(item["publishedClaims"])
            self.assertTrue(item["lesson"]["principle"].strip())

    def test_every_lesson_anchor_is_applied_in_the_live_tree(self):
        for legend_id, lesson in LESSONS.items():
            with self.subTest(legend=legend_id):
                self.assertEqual(anchor_status(lesson["path"], lesson["marker"]), "مطبَّق")

    def test_tampering_is_rejected(self):
        rebuild = canonical_bytes(build_register(CAPTURE))
        cases = [
            ("anchor-path", lambda r: r["legends"][0]["lesson"]["anchor"].update(path="missing/x.py")),
            ("anchor-marker", lambda r: r["legends"][3]["lesson"]["anchor"].update(marker="علامة غير موجودة")),
            ("claim", lambda r: r["legends"][1]["publishedClaims"].clear()),
            ("rank", lambda r: r["legends"][2].update(rank=99)),
            ("name", lambda r: r["legends"][4].update(nameAr="مغيَّر")),
        ]
        for label, mutate in cases:
            with self.subTest(tamper=label):
                broken = copy.deepcopy(load_register())
                mutate(broken)
                structural = validate_register(broken)
                reproduction_mismatch = canonical_bytes(broken) != rebuild
                self.assertTrue(structural or reproduction_mismatch, label)

    def test_published_claims_stay_as_published(self):
        claims = " ".join(
            " ".join(item["publishedClaims"]) for item in load_register()["legends"]
        )
        self.assertIn("90% من التطبيقات في العالم مكتوبة بلغة C", claims)
        self.assertIn("أول لغة تعمل بنظام Object Oriented programming", claims)
        self.assertIn("مخترع نظام تشغيل الويندوز", claims)


class LegendsParserTests(unittest.TestCase):
    def test_split_and_parse(self):
        sections = split_sections(CAPTURE.read_text(encoding="utf-8"))
        legend_sections = [k for k in sections if k.startswith("LEGEND:")]
        self.assertEqual(len(legend_sections), 12)
        item = parse_legend(sections["LEGEND:guido-van-rossum"], "guido-van-rossum")
        self.assertEqual(item["nameAr"], "خيدو فان روسوم")
        self.assertEqual(item["nameEn"], "Guido van Rossum")
        self.assertEqual(item["rank"], 9)
        self.assertEqual(len(item["publishedClaims"]), 3)

    def test_anchor_status_three_states(self):
        self.assertEqual(anchor_status("AGENTS.md", "must never switch branches"), "مطبَّق")
        self.assertEqual(anchor_status("AGENTS.md", "علامة غير موجودة إطلاقًا"), "جزئي")
        self.assertEqual(anchor_status("missing/nowhere.py", "x"), "غائب")


class LegendsCliTests(unittest.TestCase):
    def test_check_gate_passes_on_the_committed_tree(self):
        completed = subprocess.run(
            [sys.executable, "tools/legends_mirror.py", "--check"],
            cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(completed.returncode, 0, completed.stdout + completed.stderr)
        self.assertIn("legends mirror: OK", completed.stdout)

    def test_lessons_cli_json(self):
        completed = subprocess.run(
            [sys.executable, "tools/legends_mirror.py", "--lessons", "--json"],
            cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(completed.returncode, 0, completed.stderr)
        rows = json.loads(completed.stdout)
        self.assertEqual(len(rows), 12)
        self.assertTrue(all(row["status"] == "مطبَّق" for row in rows))


if __name__ == "__main__":
    unittest.main()
