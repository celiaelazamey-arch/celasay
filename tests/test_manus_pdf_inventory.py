#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
test_manus_pdf_inventory.py — اختبارات أداة جرد مستند «جولة Manus» (بايثون 3،
المكتبة القياسية فقط، بلا شبكة ولا ملفات خارج الشجرة).

القاعدة: كل حالة تبني PDF صغيراً داخل الذاكرة بخصائص تُختبر فعلاً — لا توكيد
على نص جاهز. الغرض إثبات أن الحدود المُعلَنة في الأداة صحيحة في الاتجاهين:
ما تدّعي قراءته تُقرؤه، وما ترفضه ترفضه.
"""

from __future__ import annotations

import sys
import tempfile
import unittest
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))

import manus_pdf_inventory as inv  # noqa: E402


def flate(raw: bytes) -> bytes:
    return zlib.compress(raw)


def build_pdf(pages: list[bytes], cmap: bytes | None = None) -> bytes:
    """
    PDF مصغّر واقعي: صفحة/صفحتان، خط واحد بخريطة ToUnicode، ودفق محتوى.
    تُرقَّم الكائنات بحيث **لا** تكون الصفحات أول الكائنات، لإجبار القارئ على
    تتبع /Kids بدل الافتراض.
    """
    objs: list[bytes] = []
    # 1 = كتالوج صوري، 2 = فهرس، ثم الخطوط، ثم موارد الخط، ثم صفحات.
    objs.append(b"<< /Type /Catalog >>")
    objs.append(b"<< /Type /Pages /Kids [" + b" ".join(
        f"{5 + i * 2} 0 R".encode() for i in range(len(pages))
    ) + b"] /Count %d >>" % len(pages))
    objs.append(b"<< /Type /Font /Subtype /TrueType /BaseFont /Test /ToUnicode 4 0 R >>")
    cmap_stream = flate(cmap or b"")
    objs.append(b"<< /Length %d /Filter /FlateDecode >>\nstream\n" % len(cmap_stream) + cmap_stream + b"\nendstream")
    for i, content in enumerate(pages):
        page_num = 5 + i * 2
        stream = flate(content)
        objs.append(
            b"<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 3 0 R >> >> "
            b"/Contents %d 0 R >>" % (page_num + 1)
        )
        objs.append(b"<< /Length %d /Filter /FlateDecode >>\nstream\n" % len(stream) + stream + b"\nendstream")
    out = bytearray(b"%PDF-1.7\n")
    for idx, body in enumerate(objs, start=1):
        out += b"%d 0 obj\n" % idx + body + b"\nendobj\n"
    out += b"trailer\n<< /Root 1 0 R >>\n%%EOF\n"
    return bytes(out)


def content_run(x: float, y: float, hex_codes: str) -> bytes:
    return f"BT {x} {y} Td /F1 12 Tf[<{hex_codes}>]TJ ET\n".encode()


CMAP_AR = b"""beginbfchar
<01> <0627>
<02> <0644>
<03> <0634>
<04> <0631>
<05> <064A>
<06> <0637>
<07> <0020>
endbfchar
"""


class TestPdfStructure(unittest.TestCase):
    def test_rejects_non_pdf(self) -> None:
        with self.assertRaises(inv.PdfParseError):
            inv.parse_pdf_objects(b"<html>not a pdf</html>")

    def test_pages_follow_the_kids_tree_not_object_order(self) -> None:
        pdf = build_pdf([content_run(10, 10, "0102"), content_run(20, 20, "03")], CMAP_AR)
        objects = inv.parse_pdf_objects(pdf)
        self.assertEqual(inv.pdf_pages(objects), [5, 7])

    def test_empty_kids_is_an_error(self) -> None:
        objects = {1: ("<</Type/Pages /Kids[] /Count 0>>", None)}
        with self.assertRaises(inv.PdfParseError):
            inv.pdf_pages(objects)

    def test_dict_reader_parses_refs_numbers_and_hex_titles(self) -> None:
        parsed = inv.parse_pdf_dict("<</Title<FEFF06340631>/Count 7/Kids[ 12 0 R 3 0 R ]>>")
        self.assertEqual(parsed["Count"], 7)
        self.assertEqual(parsed["Title"], "شر")
        self.assertEqual(parsed["Kids"], [("ref", 12), ("ref", 3)])


class TestUnicodeDecoding(unittest.TestCase):
    def test_bfchar_and_bfrange(self) -> None:
        cmap = inv._cmap_from_stream(
            b"beginbfchar\n<01> <0645>\n<02> <0631>\nendbfchar\n"
            b"beginbfrange\n<10> <12> <0627>\nendbfrange\n"
        )
        self.assertEqual(inv.decode_tj("0102", cmap), "مر")
        self.assertEqual(inv.decode_tj("101112", cmap), "ابة")

    def test_unknown_code_is_dropped_not_guessed(self) -> None:
        cmap = inv._cmap_from_stream(b"beginbfchar\n<01> <0627>\nendbfchar\n")
        self.assertEqual(inv.decode_tj("01FF", cmap), "ا")

    def test_runs_carry_position_and_size(self) -> None:
        pdf = build_pdf([content_run(640.5, 249.0, "0102")], CMAP_AR)
        objects = inv.parse_pdf_objects(pdf)
        runs = inv.page_runs(objects, 5)
        self.assertEqual(len(runs), 1)
        self.assertEqual(runs[0]["x"], 640.5)
        self.assertEqual(runs[0]["y"], 249.0)
        self.assertEqual(runs[0]["text"], "ال")


class TestMatchingAndScope(unittest.TestCase):
    def test_word_set_matches_visual_arabic_in_either_direction(self) -> None:
        # النص العربي هنا مخزّن بصرياً كما في ملفات التصميم.
        visual = "بياناجلا طيرشلا"
        words = inv.word_set(visual)
        # التشفير البصري في ملفات التصميم ليس عكساً حرفياً بالضبط (المزاوجة
        # الخطية تكرّر حرفاً داخل الكلمة). لذلك تُطبَّق القاعدتان 2 و3 معاً،
        # وهذا هو السقف المُعلَن: كلمة مطابقة، وبقية الكلمات بمجموعة حروفها.
        self.assertIn("الشريط", words)
        letters = inv.word_letter_sets(visual)
        self.assertIn(frozenset("الجانبي"), letters)
        hit = inv.find_quote([visual], ("الشريط الجانبي",))
        self.assertEqual(hit, (1, "الشريط الجانبي"))

    def test_word_set_does_not_match_a_near_miss(self) -> None:
        # «الشريط الأفقي» ليس «الشريط الجانبي»: يجب ألا تُقبل العبارة.
        self.assertIsNone(inv.find_quote(["الشريط الأفقي"], ("الشريط الجانبي",)))

    def test_find_quote_returns_none_honestly(self) -> None:
        self.assertIsNone(inv.find_quote(["نص لا علاقة له"], ("Plugins & Skills",)))

    def test_latin_is_not_reversed_by_the_index(self) -> None:
        self.assertEqual(inv.find_quote(["Cloud و Live"], ("Cloud",)), (1, "Cloud"))
        self.assertEqual(inv.find_quote(["Cloud و Live"], ("Live",)), (1, "Live"))
        words = inv.word_set("Cloud و Live")
        self.assertNotIn("duolc", words)

    def test_inventory_rows_carry_evidence(self) -> None:
        rows = inv.build_inventory(["New task Library Manus 2.0 Lite"])
        described = {r["id"]: r for r in rows if r["status"] == "described"}
        self.assertEqual(described["new-task"]["evidence"], "New task")
        self.assertEqual(described["new-task"]["found_page"], 1)
        self.assertNotIn("share", described)

    def test_required_missing_is_missing_not_not_named(self) -> None:
        rows = inv.build_inventory([""])
        statuses = {r["status"] for r in rows}
        self.assertEqual(statuses, {"missing", "not-named"})

    def test_scope_refuses_transcribed_os_strings(self) -> None:
        report = inv.audit_transfer_scope(["Quick settings Show tab search"], 0)
        self.assertEqual(report["verdict"], "refuse")
        groups = {hit["group"] for hit in report["blocking"]}
        self.assertEqual(groups, {"os_ui_strings", "browser_chrome_strings"})

    def test_scope_refuses_embedded_images(self) -> None:
        report = inv.audit_transfer_scope(["وصف عادي"], 2)
        self.assertEqual(report["verdict"], "refuse")
        self.assertEqual(report["blocking"][0]["group"], "embedded_images")

    def test_general_names_are_advisory_not_blocking(self) -> None:
        report = inv.audit_transfer_scope(["Manus 2.0 Lite و My Manus"], 0)
        self.assertEqual(report["verdict"], "allow")
        found = {note["token"] for note in report["advisories"] if note["found"] == "yes"}
        self.assertEqual(found, {"manus 2.0 lite", "my manus"})
        self.assertEqual(report["blocking"], [])


class TestAnalyzeEndToEnd(unittest.TestCase):
    def test_analyze_reports_pages_numbers_and_page_kind(self) -> None:
        pdf = build_pdf(
            [content_run(40, 40, "0102"), content_run(40, 40, "0304")], CMAP_AR
        )
        with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as handle:
            handle.write(pdf)
            path = handle.name
        try:
            report = inv.analyze(path)
        finally:
            Path(path).unlink()
        self.assertEqual(report["totals"]["pages"], 2)
        self.assertEqual([p["kind"] for p in report["pages"]], ["cover", "layout"])
        self.assertEqual(report["scope_audit"]["verdict"], "allow")

    def test_cli_fails_loudly_on_a_page_without_text(self) -> None:
        pdf = build_pdf([b""], CMAP_AR)
        with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as handle:
            handle.write(pdf)
            path = handle.name
        try:
            self.assertEqual(inv.main(["--pdf", path]), 3)
        finally:
            Path(path).unlink()

    def test_self_test_passes(self) -> None:
        self.assertEqual(inv.self_test(), 0)


if __name__ == "__main__":
    unittest.main()
