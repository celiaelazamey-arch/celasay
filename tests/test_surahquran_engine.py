#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""حارس سجل surahquran — الرقم يُبنى من اللقطة الملتزَم، والانحراف يفشل.

ما يثبته هذا الملف (وكل توكيد فيه قابل لإعادة الإنتاج بالأمر المذكور):
  1. السجل الملتزَم هو ما تنتجه الأداة **الآن** من ملف اللقطة الملتزَم، بايتًا
     ببايت — فلا يتقادم بصمت.
  2. البصمة المثبَّتة تعني: أي تعديل على البيانات يجب أن يمرّ بلقطة مصدر
     مراجَعة، لا بتحرير JSON مباشرة.
  3. ثوابت البنية (114 سورة، 6236 آية، أرقام 1..114، صفحات لا تتناقص، روابط
     تحت الموقع) لا تُكسر حتى لو «نجح» إعادة البناء.
  4. آية اليوم حتمية: نفس التاريخ = نفس المرجع، والقيم الذهبية مثبَّتة.
  5. التخريب يُكشف: تغيير اسم سورة أو عدد آيات أو رابط يقلب البوابة.
"""

from __future__ import annotations

import copy
import hashlib
import json
import subprocess
import sys
import unittest
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from tools.surahquran_engine import (  # noqa: E402
    REGISTER_PATH,
    PINNED_CATALOGS,
    build_register,
    canonical_bytes,
    normalize_revelation,
    parse_catalog,
    parse_fahras_html,
    parse_table_rows,
    split_sections,
    validate_register,
    verse_of_day,
)

CAPTURE = ROOT / "docs" / "evidence" / "surahquran-capture-2026-12-13.md"
FIXTURE_HTML = ROOT / "tests" / "fixtures" / "surahquran-fahras-snippet.html"

# After editing, compare against the reviewed capture before updating this digest.
REGISTER_SHA256 = "9a40f7bb79ca49f50f77d16181b6964ba3be07008100885b028f481d4397a5af"

# (date, ref, ayah) — حتمية كاملة، محسوبة من مجموع 6236 آية عبر المشي على الجدول.
VERSE_GOLDENS = [
    ("1970-01-01", "1:1", 1),
    ("2026-01-01", "13:40", 40),
    ("2026-12-13", "17:64", 64),
    ("2026-12-14", "17:65", 65),
    ("2027-01-01", "17:83", 83),
]


def load_register() -> dict:
    return json.loads(REGISTER_PATH.read_text(encoding="utf-8"))


class SurahquranRegisterTests(unittest.TestCase):
    def test_pinned_register(self):
        raw = REGISTER_PATH.read_bytes()
        self.assertEqual(hashlib.sha256(raw).hexdigest(), REGISTER_SHA256)
        register = load_register()
        self.assertEqual(register["meta"]["captureEvidence"], CAPTURE.relative_to(ROOT).as_posix())
        self.assertTrue((ROOT / register["meta"]["captureEvidence"]).exists())
        self.assertEqual(register["meta"]["totalAyahs"], 6236)

    def test_reproduces_from_capture_byte_for_byte(self):
        rebuilt = build_register(CAPTURE)
        self.assertEqual(canonical_bytes(rebuilt), REGISTER_PATH.read_bytes())

    def test_structural_invariants(self):
        register = load_register()
        self.assertEqual(validate_register(register), [])
        surahs = register["surahs"]
        self.assertEqual(len(surahs), 114)
        self.assertEqual([s["number"] for s in surahs], list(range(1, 115)))
        self.assertEqual(sum(s["ayahs"] for s in surahs), 6236)
        pages = [s["page"] for s in surahs]
        self.assertEqual(pages, sorted(pages))
        for surah in surahs:
            self.assertTrue(surah["url"].startswith("https://surahquran.com/"))
        self.assertEqual(len(register["riwayat"]), 8)
        self.assertEqual(sum(1 for t in register["tafsir"] if t["kind"] == "book"), 8)

    def test_tampering_is_rejected(self):
        rebuild = canonical_bytes(build_register(CAPTURE))
        cases = [
            ("rename", lambda r: r["surahs"][0].update(name="مغيَّرة")),
            ("ayahs", lambda r: r["surahs"][2].update(ayahs=999)),
            ("url", lambda r: r["surahs"][5].update(url="https://evil.example/6.html")),
            ("revelation", lambda r: r["surahs"][10].update(revelation="مكية", revelationRaw="مدنية")),
            ("drop-catalog", lambda r: r.pop("services")),
        ]
        for label, mutate in cases:
            with self.subTest(tamper=label):
                broken = copy.deepcopy(load_register())
                mutate(broken)
                structural = validate_register(broken)
                reproduction_mismatch = canonical_bytes(broken) != rebuild
                self.assertTrue(structural or reproduction_mismatch, label)
        # تغيير الاسم لا تراه ثوابت البنية — بوابة إعادة الإنتاج من اللقطة هي
        # التي تكشفه، وبصمة الاختبار المثبَّتة هي الحارس الأخير.
        renamed = copy.deepcopy(load_register())
        renamed["surahs"][0]["name"] = "مغيَّرة"
        self.assertEqual(validate_register(renamed), [])
        self.assertNotEqual(canonical_bytes(renamed), rebuild)

    def test_capture_catalogs_match_pinned_navigation(self):
        sections = split_sections(CAPTURE.read_text(encoding="utf-8"))
        for catalog_id, pinned in PINNED_CATALOGS.items():
            with self.subTest(catalog=catalog_id):
                self.assertEqual(parse_catalog(sections[f"CATALOG:{catalog_id}"]), pinned)

    def test_revelation_normalization_keeps_source_text(self):
        self.assertEqual(normalize_revelation("مدنّية"), "مدنية")
        self.assertEqual(normalize_revelation("مكية"), "مكية")
        with self.assertRaises(ValueError):
            normalize_revelation("غير معروف")
        register = load_register()
        raws = {s["number"]: s["revelationRaw"] for s in register["surahs"]}
        self.assertEqual(raws[5], "مدنيّة")  # كما نُشر حرفيًا (شدة على الياء)
        self.assertEqual(register["surahs"][4]["revelation"], "مدنية")


class SurahquranParserTests(unittest.TestCase):
    def test_markdown_rows(self):
        rows = parse_table_rows(
            "| 1 | [الفاتحة](https://surahquran.com/1.html) | مكية | 7 | 1 |\n"
            "| 2 | [البقرة](https://surahquran.com/2.html) | مدنية | 286 | 2 |\n"
        )
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["name"], "الفاتحة")
        self.assertEqual(rows[1]["ayahs"], 286)

    def test_html_fixture_rows_and_links(self):
        html = FIXTURE_HTML.read_text(encoding="utf-8")
        rows, links = parse_fahras_html(html)
        self.assertEqual(len(rows), 3)
        self.assertEqual(rows[0]["url"], "https://surahquran.com/1.html")
        self.assertEqual(rows[2]["page"], 50)
        self.assertIn("https://surahquran.com/fahras.html", links)


class VerseOfDayTests(unittest.TestCase):
    def setUp(self):
        self.register = load_register()

    def test_golden_values(self):
        for day, ref, ayah in VERSE_GOLDENS:
            with self.subTest(date=day):
                result = verse_of_day(date.fromisoformat(day), self.register)
                self.assertEqual(result["ref"], ref)
                self.assertEqual(result["ayah"], ayah)
                self.assertEqual(result["url"], f"https://surahquran.com/{ref.split(':')[0]}.html")

    def test_deterministic_and_walks_one_ayah_per_day(self):
        first = verse_of_day(date(2026, 12, 13), self.register)
        again = verse_of_day(date(2026, 12, 13), self.register)
        self.assertEqual(first, again)
        tomorrow = verse_of_day(date(2026, 12, 14), self.register)
        self.assertEqual(tomorrow["ordinal"], first["ordinal"] + 1)

    def test_epoch_boundary_is_verse_one(self):
        result = verse_of_day(date(1970, 1, 1), self.register)
        self.assertEqual((result["surah"]["number"], result["ayah"]), (1, 1))


class EngineCliTests(unittest.TestCase):
    def test_check_gate_passes_on_the_committed_tree(self):
        completed = subprocess.run(
            [sys.executable, "tools/surahquran_engine.py", "--check"],
            cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(completed.returncode, 0, completed.stdout + completed.stderr)
        self.assertIn("surahquran register: OK", completed.stdout)

    def test_summary_and_verse_cli_json(self):
        completed = subprocess.run(
            [sys.executable, "tools/surahquran_engine.py", "--verse-of-day",
             "--date", "2026-12-13", "--json"],
            cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(completed.returncode, 0, completed.stderr)
        self.assertEqual(json.loads(completed.stdout)["ref"], "17:64")


if __name__ == "__main__":
    unittest.main()
