#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
surahquran_engine.py — «سحر بايثون» لفهرس surahquran.com، بلا أي اعتماديات
خارجية (المكتبة القياسية فقط — Python 3.10+).

ما يفعله فعلياً على المصدر نفسه (لا على بيانات مكتوبة يدوياً في المستودع):
  1. يقرأ لقطة ملتقطة من صفحات الموقع (ملف markdown حرفي في docs/evidence/)
     ويستخرج منها: جدول السور الـ114 (الاسم، نوع النزول كما نُشر، عدد الآيات،
     صفحة البداية)، وعينات صفوف من بابَي الروايات والتفسير لاستخراج أنماط
     الروابط، وقوائم الاتصال (الروايات الثماني، التفاسير، الصوت، الخدمات).
  2. يبني سجلاً مرجعياً واحداً src/data/surahquran.json — بيانات وروابط فقط:
     لا نصوص آيات ولا نصوص تفسير (النص محفوظ لأصحابه؛ هنا فهارس وإحالات).
  3. يشتق «آية اليوم» حتمياً من مجموع الآيات (بلا عشوائية وبلا نص آية): رقم
     تسلسلي = (أيام منذ الحقبة) mod مجموع الآيات + 1، يُمشى على جدول السور
     حتى يقع على (سورة، آية). الناتج مرجع ورابط قراءة فقط.

بوابات الصدق (كلها قابلة لإعادة التشغيل بلا شبكة):
  python3 tools/surahquran_engine.py --check
      يعيد بناء السجل من ملف اللقطة الملتزَم ويقارنه بايتًا ببايت بالسجل
      الملتزَم، ثم يفرض ثوابت البنية (114 سورة، مجموع 6236 آية، أرقام 1..114
      كاملة، صفحات لا تتناقص، وكل الرابط تحت https://surahquran.com).
  python3 tools/surahquran_engine.py --self-test
      اختبارات داخلية للمحللين وخوارزمية آية اليوم على قيم معلومة.

التحديث من الحيّ (يحتاج شبكة إلى surahquran.com — غير متاحة في بيئة البناء
الحالية، وهذا مُعلن لا مُخفي):
  python3 tools/surahquran_engine.py --update
      يجلب الصفحات الثلاث (فهرس حفص + عينة ورش + عينة ابن كثير)، يحلّلها،
      يكتب لقطة جديدة مؤرَّخة في docs/evidence/، ثم يعيد بناء السجل منها.
      إن غابت أي رابطة من تنقل الموقع المثبَّت يفشل الأمر ويطلب مراجعة
      المثبتات بدل افتراض أن كل شيء على ما يرام.

الصدق في العزو:
  - نوع النزول يُخزَّن كما نشره الموقع (revelationRaw) ونسخة معيارية
    (revelation). ثلاث اختلافات عن أغلب المراجع المقنّنة تبقى كما نُشرت ولا
    تُصحَّح صامتًا: النور (24) «مكية» في المصدر، والفلق والناس (113 و114)
    «مدنية» فيه — والتصحيح مذكور في التوثيق وحده.
  - أنماط روابط السور/التفسير لكل سورة موسومة: observed (صفوف مرصودة في
    اللقطة) أو derived (نفس القالب، لم يُعاد رصدها لكل كتاب).

(اختبارات unittest: tests/test_surahquran_engine.py)
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from datetime import date, datetime, timezone
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REGISTER_PATH = ROOT / "src" / "data" / "surahquran.json"
EVIDENCE_DIR = ROOT / "docs" / "evidence"
SITE = "https://surahquran.com"
TOTAL_AYAHS_EXPECTED = 6236
SURAHS_EXPECTED = 114

# ---------------------------------------------------------------------------
# المثبتات: هوية تنقل الموقع كما لُقطت 2026-12-13. --update يتحقق من بقائها
# في الصفحة الحيّة، و--check يفرض تطابقها مع قسم الكتالوجات في ملف اللقطة.
# ---------------------------------------------------------------------------

PINNED_CATALOGS: dict[str, list[tuple[str, str]]] = {
    "riwayat": [
        ("رواية حفص عن عاصم", f"{SITE}/fahras.html"),
        ("رواية شعبة عن عاصم", f"{SITE}/shouba/fahras.html"),
        ("رواية ورش عن نافع", f"{SITE}/warsh/fahras.html"),
        ("رواية قالون عن نافع", f"{SITE}/qaloon/fahras.html"),
        ("رواية السوسي عن أبي عمرو", f"{SITE}/alsosi/fahras.html"),
        ("رواية قنبل عن ابن كثير", f"{SITE}/qumbul/fahras.html"),
        ("رواية الدوري عن أبي عمر", f"{SITE}/aldoori/fahras.html"),
        ("رواية البزي عن ابن كثير", f"{SITE}/albazzi/fahras.html"),
    ],
    "audio": [
        ("القرآن الكريم mp3", f"{SITE}/Download-Quran-mp3.html"),
        ("قراء القرآن الكريم", f"{SITE}/qura.html"),
        ("تلاوات خاشعة", f"{SITE}/quran-khashie.html"),
        ("المصاحف الكاملة", f"{SITE}/quran-mp3-full.html"),
        ("اذاعة القرآن الكريم", f"{SITE}/Radio-Quran-Cairo.html"),
        ("سور القرآن الكريم mp3", f"{SITE}/download-surahs-quran-mp3.html"),
    ],
    "core": [
        ("سور القرآن", f"{SITE}/quran-search/quran.html"),
        ("أجزاء القرآن", f"{SITE}/quran-search/chapter.html"),
        ("أحزاب القرآن", f"{SITE}/Ahzab-alquran.html"),
        ("صفحات القرآن", f"{SITE}/pages.html"),
        ("القرآن الكريم pdf", f"{SITE}/quran-pdf.html"),
        ("أحكام التجويد", f"{SITE}/Tajweed/"),
        ("ترجمات القرآن الكريم", f"{SITE}/Surah-translation/Translating-meanings-Quran.html"),
        ("إعراب القرآن الكريم", f"{SITE}/irabu-alquran.html"),
        ("فضائل سور القرآن", f"{SITE}/virtues-quran.html"),
        ("تفسير سور القرآن", f"{SITE}/tafseer-alquran.html"),
        ("مواضيع الآيات", f"{SITE}/quran-search/quran_topic.html"),
        ("أسماء الله الحسنى", f"{SITE}/99-Names-of-Allah-with-Meaning.html"),
    ],
    "tafsir": [
        ("تفسير ابن كثير", f"{SITE}/tafsir-ibn-kathir/altafsir.html"),
        ("التفسير الميسر", f"{SITE}/page/altafsir.html"),
        ("تفسير الطبري", f"{SITE}/tafsir-tabari/altafsir.html"),
        ("تفسير القرطبي", f"{SITE}/tafsir-alqurtubi/altafsir.html"),
        ("المختصر في التفسير", f"{SITE}/tafsir-mokhtasar/altafsir.html"),
        ("تفسير السعدي", f"{SITE}/tafsir-assadi/altafsir.html"),
        ("تفسير الشوكاني", f"{SITE}/tafsir-shawkani/altafsir.html"),
        ("تفسير الشنقيطي", f"{SITE}/tafsir-shanqiti/altafsir.html"),
        ("تفسير سور القرآن", f"{SITE}/tafseer-alquran.html"),
        ("إعراب القرآن الكريم", f"{SITE}/quran-expressed/altafsir.html"),
    ],
    "services": [
        ("قراءة القرآن الكريم", f"{SITE}/quran-ar.html"),
        ("القرآن الكريم MP3", f"{SITE}/quran-mp3-ar.html"),
        ("القرآن الكريم PDF", f"{SITE}/quran-pdf-ar.html"),
        ("حفظ القرآن الكريم", f"{SITE}/hifz-ar.html"),
        ("اختبار القرآن الكريم", f"{SITE}/quran-quiz-ar.html"),
        ("آية اليوم", f"{SITE}/verse-of-the-day-ar.html"),
        ("المصحف التفاعلي", f"{SITE}/mushaf-page-1-ar.html"),
        ("الباحث القرآني", f"{SITE}/search-ar.html"),
        ("متشابهات القرآن الكريم", f"{SITE}/mutashabihat-ar.html"),
        ("مصحف القراءات العشر التفاعلي", f"{SITE}/mushaf-qeraat-index.html"),
        ("مصحف التجويد الملوَّن", f"{SITE}/mushaf-tajweed-index.html"),
        ("معجم الكلمات القرآنية", f"{SITE}/quran-word.php"),
        ("موسوعة أسماء المواليد", f"{SITE}/Arabic-names.html"),
    ],
}

CAPTURE_DATE_RE = re.compile(r"surahquran-capture-(\d{4}-\d{2}-\d{2})\.md$")
TABLE_ROW_RE = re.compile(
    r"^\|\s*(\d+)\s*\|\s*\[([^\]]+)\]\((https://surahquran\.com/[^)\s]+)\)"
    r"\s*\|\s*([^|]+?)\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*$",
    re.MULTILINE,
)
LINK_RE = re.compile(r"^-\s*\[([^\]]+)\]\((https://surahquran\.com/[^)\s]+)\)\s*$", re.MULTILINE)
TASHKEEL_RE = re.compile(r"[\u064B-\u0652\u0653-\u0655\u0670\u0640]")


# ---------------------------------------------------------------------------
# 1. محللو اللقطة (markdown) ومواصفة HTML للتحديث الحيّ
# ---------------------------------------------------------------------------


def strip_tashkeel(text: str) -> str:
    return TASHKEEL_RE.sub("", text)


def normalize_revelation(raw: str) -> str:
    """«مدنّية» → «مدنية»؛ والاسم المعياري مكية/مدنية فقط كما ينشره الجدول."""
    clean = strip_tashkeel(raw.strip())
    if clean.startswith("مك"):
        return "مكية"
    if clean.startswith("مدن"):
        return "مدنية"
    raise ValueError(f"unknown revelation type: {raw!r}")


def split_sections(markdown: str) -> dict[str, str]:
    """يفصل الملف إلى {اسم القسم: نصه} على أس «## »."""
    sections: dict[str, str] = {}
    current = ""
    buffer: list[str] = []
    for line in markdown.splitlines():
        if line.startswith("## "):
            if current:
                sections[current] = "\n".join(buffer)
            current = line[3:].strip()
            buffer = []
        else:
            buffer.append(line)
    if current:
        sections[current] = "\n".join(buffer)
    return sections


def parse_catalog(markdown: str) -> list[tuple[str, str]]:
    """سطور «- [العنوان](الرابط)» داخل قسم كتالوج."""
    return [(m.group(1), m.group(2)) for m in LINK_RE.finditer(markdown)]


def parse_table_rows(markdown: str) -> list[dict[str, object]]:
    """صفوف جدول الفهرس: رقم، اسم (مع رابطه)، نوع النزول، الآيات، الصفحة."""
    rows: list[dict[str, object]] = []
    for match in TABLE_ROW_RE.finditer(markdown):
        rows.append(
            {
                "number": int(match.group(1)),
                "name": match.group(2),
                "url": match.group(3),
                "revelationRaw": match.group(4),
                "ayahs": int(match.group(5)),
                "page": int(match.group(6)),
            }
        )
    return rows


class _FahrasTableParser(HTMLParser):
    """يستخرج صفوف أول جدول ذي خمس خلايا يبدأ برقم سورة، وروابط الصفحة كلها."""

    def __init__(self) -> None:
        super().__init__()
        self.rows: list[dict[str, object]] = []
        self.links: set[str] = set()
        self._cells: list[str] | None = None
        self._href: str | None = None
        self._cell: list[str] | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "tr":
            self._cells = []
            self._href = None
        elif tag in ("td", "th") and self._cells is not None:
            self._cell = []
        elif tag == "a":
            href = dict(attrs).get("href")
            if href:
                self.links.add(href)
                if self._cells is not None and self._href is None:
                    self._href = href

    def handle_endtag(self, tag: str) -> None:
        if tag in ("td", "th") and self._cells is not None and self._cell is not None:
            self._cells.append("".join(self._cell).strip())
            self._cell = None
        elif tag == "tr" and self._cells is not None:
            cells = self._cells
            self._cells = None
            if len(cells) == 5 and cells[0].isdigit():
                self.rows.append(
                    {
                        "number": int(cells[0]),
                        "name": cells[1],
                        "url": self._href or "",
                        "revelationRaw": cells[2],
                        "ayahs": int(cells[3]),
                        "page": int(cells[4]),
                    }
                )

    def handle_data(self, data: str) -> None:
        if self._cell is not None:
            self._cell.append(data)


def parse_fahras_html(html: str) -> tuple[list[dict[str, object]], set[str]]:
    parser = _FahrasTableParser()
    parser.feed(html)
    return parser.rows, parser.links


# ---------------------------------------------------------------------------
# 2. بناء السجل من اللقطة + المثبتات
# ---------------------------------------------------------------------------


def _catalog_entries(catalog_id: str) -> list[dict[str, str]]:
    entries = []
    for title, url in PINNED_CATALOGS[catalog_id]:
        entries.append({"id": _slug_id(url), "title": title, "url": url})
    return entries


def _slug_id(url: str) -> str:
    path = url[len(SITE) :].strip("/")
    if path.endswith(".html") or path.endswith(".php"):
        path = path.rsplit(".", 1)[0]
    if path.endswith("/altafsir"):
        path = path[: -len("/altafsir")]
    return path.replace("/", "-").lower() or "index"


def _riwayat_id(index_url: str) -> str:
    path = index_url[len(SITE) :].strip("/")
    if path.startswith("fahras"):
        return "hafs"
    return path.split("/")[0]


def _tafsir_kind(index_url: str) -> str:
    if not index_url.endswith("/altafsir.html"):
        return "hub"
    directory = index_url[len(SITE) :].strip("/").split("/")[0]
    return "irab" if directory == "quran-expressed" else "book"


def _pattern_for_rows(rows: list[dict[str, object]], kind: str, directory: str) -> tuple[str, str]:
    """يعيد (قالب النمط، الأساس: observed|derived) قياسًا على الصفوف المرصودة."""
    if kind == "riwayat":
        observed = f"{SITE}/{{n}}.html" if directory in ("", "fahras") else f"{SITE}/{directory}/{{n}}.html"
        matches = all(str(r["url"]) == observed.replace("{n}", str(r["number"])) for r in rows)
        if matches and rows:
            return observed, "observed"
        return f"{SITE}/{directory}/{{n}}.html" if directory else f"{SITE}/{{n}}.html", "derived"
    observed = f"{SITE}/{directory}/{{page}}.html"
    matches = all(str(r["url"]) == observed.replace("{page}", str(r["page"])) for r in rows)
    if matches and rows:
        return observed, "observed"
    return observed, "derived"


def build_register(capture_path: Path) -> dict[str, object]:
    markdown = capture_path.read_text(encoding="utf-8")
    sections = split_sections(markdown)
    required = ["CATALOG:riwayat", "CATALOG:audio", "CATALOG:core", "CATALOG:tafsir",
                "CATALOG:services", "TABLE:fahras", "TABLE:warsh-sample", "TABLE:ibn-kathir-sample"]
    for name in required:
        if name not in sections:
            raise ValueError(f"capture is missing section {name}")

    # الكتالوجات: من المثبتات، والقسم المقابل في اللقطة يجب أن يطابقها حرفيًا.
    for catalog_id, pinned in PINNED_CATALOGS.items():
        captured = parse_catalog(sections[f"CATALOG:{catalog_id}"])
        if captured != pinned:
            raise ValueError(
                f"capture catalog {catalog_id} drifted from the pinned navigation"
            )

    fahras_rows = parse_table_rows(sections["TABLE:fahras"])
    warsh_rows = parse_table_rows(sections["TABLE:warsh-sample"])
    ibn_rows = parse_table_rows(sections["TABLE:ibn-kathir-sample"])
    if len(fahras_rows) != SURAHS_EXPECTED:
        raise ValueError(f"expected {SURAHS_EXPECTED} surah rows, got {len(fahras_rows)}")
    if not warsh_rows or not ibn_rows:
        raise ValueError("pattern samples (warsh/ibn-kathir) are empty")

    hafs_pattern, hafs_basis = _pattern_for_rows(fahras_rows, "riwayat", "")
    warsh_dir = "warsh"
    warsh_pattern, warsh_basis = _pattern_for_rows(warsh_rows, "riwayat", warsh_dir)
    if hafs_basis != "observed" or warsh_basis != "observed":
        raise ValueError("fahras/warsh samples must match their observed link patterns")

    riwayat = []
    for title, index_url in PINNED_CATALOGS["riwayat"]:
        rid = _riwayat_id(index_url)
        if rid == "hafs":
            pattern, basis = hafs_pattern, "observed-2026-12-13"
        elif rid == warsh_dir:
            pattern, basis = warsh_pattern, "observed-2026-12-13"
        else:
            pattern, basis = f"{SITE}/{rid}/{{n}}.html", "derived-same-template"
        riwayat.append(
            {"id": rid, "title": title, "indexUrl": index_url,
             "surahUrlPattern": pattern, "patternBasis": basis}
        )

    tafsir = []
    for title, index_url in PINNED_CATALOGS["tafsir"]:
        kind = _tafsir_kind(index_url)
        entry: dict[str, object] = {"id": _slug_id(index_url), "title": title,
                                    "indexUrl": index_url, "kind": kind}
        if kind == "hub":
            entry["surahUrlPattern"] = None
            entry["patternBasis"] = "hub-index"
        else:
            directory = index_url[len(SITE) :].strip("/").split("/")[0]
            if directory == "tafsir-ibn-kathir":
                pattern, basis = _pattern_for_rows(ibn_rows, "tafsir", directory)
                if basis != "observed":
                    raise ValueError("ibn-kathir sample must match its observed link pattern")
                basis = "observed-2026-12-13"
            else:
                pattern, basis = f"{SITE}/{directory}/{{page}}.html", "derived-same-template"
            entry["surahUrlPattern"] = pattern
            entry["patternBasis"] = basis
        tafsir.append(entry)

    surahs = []
    for row in fahras_rows:
        raw = str(row["revelationRaw"])
        surahs.append(
            {
                "number": row["number"],
                "name": row["name"],
                "revelation": normalize_revelation(raw),
                "revelationRaw": raw,
                "ayahs": row["ayahs"],
                "page": row["page"],
                "url": row["url"],
            }
        )

    date_match = CAPTURE_DATE_RE.search(capture_path.name)
    if not date_match:
        raise ValueError("capture filename must carry its date: surahquran-capture-YYYY-MM-DD.md")
    capture_rel = capture_path.relative_to(ROOT).as_posix()
    total = sum(int(s["ayahs"]) for s in surahs)

    register: dict[str, object] = {
        "meta": {
            "site": SITE,
            "sourcePage": f"{SITE}/fahras.html",
            "capturedAt": date_match.group(1),
            "captureMethod": "markdown render of the live pages, transcribed verbatim (see capture header)",
            "captureEvidence": capture_rel,
            "generatedBy": f"python3 tools/surahquran_engine.py --from-md {capture_rel}",
            "updateCommand": "python3 tools/surahquran_engine.py --update",
            "checkCommand": "python3 tools/surahquran_engine.py --check",
            "scope": "بيانات مرجعية وروابط فقط — لا نصوص آيات ولا نصوص تفسير",
            "totalAyahs": total,
            "revelationNote": (
                "revelationRaw هو نوع النزول كما نشره المصدر حرفيًا، وrevelation نسخته المعيارية. "
                "ثلاث اختلافات عن أغلب المراجع المقنّنة: سورة النور (24) نُشرت «مكية» وهي مدنية "
                "بالاتفاق، وسورتا الفلق والناس (113 و114) نُشرتا «مدنية» وهما مكيتان بالاتفاق. "
                "نُبقي النشر ولا نُصححه صامتًا؛ التصحيح مذكور في docs/QURAN-SOURCES-AR.md."
            ),
        },
        "riwayat": riwayat,
        "surahs": surahs,
        "tafsir": tafsir,
        "audio": _catalog_entries("audio"),
        "core": _catalog_entries("core"),
        "services": _catalog_entries("services"),
    }
    return register


# ---------------------------------------------------------------------------
# 3. بوابة التحقق: ثوابت البنية قابلة للفشل، لا افتراضات صامتة
# ---------------------------------------------------------------------------


def validate_register(register: dict[str, object]) -> list[str]:
    errors: list[str] = []

    def check(condition: bool, message: str) -> None:
        if not condition:
            errors.append(message)

    meta = register.get("meta", {})
    check(isinstance(meta, dict) and bool(meta), "meta block missing")
    surahs = register.get("surahs")
    check(isinstance(surahs, list), "surahs must be a list")
    if not isinstance(surahs, list):
        return errors

    check(len(surahs) == SURAHS_EXPECTED, f"expected {SURAHS_EXPECTED} surahs, got {len(surahs)}")
    numbers = [s.get("number") for s in surahs if isinstance(s, dict)]
    check(numbers == list(range(1, SURAHS_EXPECTED + 1)), "surah numbers must be 1..114 in order")
    names = [s.get("name") for s in surahs if isinstance(s, dict)]
    check(all(n and str(n).strip() for n in names), "every surah needs a non-empty name")
    check(len(set(names)) == len(names), "surah names must be unique")

    total = 0
    pages: list[int] = []
    for surah in surahs:
        if not isinstance(surah, dict):
            errors.append("surah entry is not an object")
            continue
        total += int(surah.get("ayahs", 0))
        pages.append(int(surah.get("page", 0)))
        check(surah.get("revelation") in ("مكية", "مدنية"),
              f"surah {surah.get('number')}: revelation must be مكية/مدنية")
        raw = str(surah.get("revelationRaw", ""))
        try:
            check(normalize_revelation(raw) == surah.get("revelation"),
                  f"surah {surah.get('number')}: revelationRaw does not normalize to revelation")
        except ValueError:
            errors.append(f"surah {surah.get('number')}: unreadable revelationRaw {raw!r}")
        expected_url = f"{SITE}/{surah.get('number')}.html"
        check(surah.get("url") == expected_url,
              f"surah {surah.get('number')}: url must be {expected_url}")

    check(total == TOTAL_AYAHS_EXPECTED, f"ayah total must be {TOTAL_AYAHS_EXPECTED}, got {total}")
    check(isinstance(meta, dict) and meta.get("totalAyahs") == total,
          "meta.totalAyahs must equal the summed ayah count")
    check(pages == sorted(pages), "mushaf start pages must be nondecreasing")
    check(all(1 <= p <= 604 for p in pages), "pages must stay within 1..604")

    riwayat = register.get("riwayat")
    check(isinstance(riwayat, list) and len(riwayat) == 8, "exactly 8 riwayat expected")
    if isinstance(riwayat, list):
        ids = [r.get("id") for r in riwayat if isinstance(r, dict)]
        check(len(set(ids)) == len(ids), "riwayat ids must be unique")
        for r in riwayat:
            if isinstance(r, dict):
                check(str(r.get("indexUrl", "")).startswith(SITE + "/"), "riwayat indexUrl under site")
                check("{n}" in str(r.get("surahUrlPattern", "")), "riwayat pattern needs {n}")
                check(r.get("patternBasis", "").startswith(("observed", "derived")),
                      "riwayat patternBasis must be observed*|derived*")

    tafsir = register.get("tafsir")
    check(isinstance(tafsir, list) and len(tafsir) == 10, "10 tafsir entries expected (8 books + hub + irab)")
    if isinstance(tafsir, list):
        kinds = [t.get("kind") for t in tafsir if isinstance(t, dict)]
        check(kinds.count("book") == 8, "8 tafsir books expected")
        check(kinds.count("hub") == 1, "1 tafsir hub expected")
        check(kinds.count("irab") == 1, "1 irab entry expected")
        for t in tafsir:
            if isinstance(t, dict) and t.get("kind") != "hub":
                check("{page}" in str(t.get("surahUrlPattern", "")), "tafsir pattern needs {page}")

    for catalog_id, expected in (("audio", 6), ("core", 12), ("services", 13)):
        entries = register.get(catalog_id)
        check(isinstance(entries, list) and len(entries) == expected,
              f"{catalog_id}: expected {expected} entries")
        if isinstance(entries, list):
            for entry in entries:
                if isinstance(entry, dict):
                    check(str(entry.get("url", "")).startswith(SITE), f"{catalog_id}: url under site")
    return errors


def canonical_bytes(register: dict[str, object]) -> bytes:
    return (json.dumps(register, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def register_digest(register: dict[str, object]) -> str:
    return hashlib.sha256(canonical_bytes(register)).hexdigest()


# ---------------------------------------------------------------------------
# 4. آية اليوم: حتمية كاملة، مرجع لا نص
# ---------------------------------------------------------------------------


def verse_of_day(day: date, register: dict[str, object]) -> dict[str, object]:
    surahs = register["surahs"]  # type: ignore[index]
    total = sum(int(s["ayahs"]) for s in surahs)  # type: ignore[index]
    epoch_day = day.toordinal() - date(1970, 1, 1).toordinal()
    ordinal = (epoch_day % total) + 1
    walked = 0
    for surah in surahs:  # type: ignore[assignment]
        walked += int(surah["ayahs"])
        if ordinal <= walked:
            ayah = ordinal - (walked - int(surah["ayahs"]))
            return {
                "date": day.isoformat(),
                "epochDay": epoch_day,
                "ordinal": ordinal,
                "surah": {"number": surah["number"], "name": surah["name"]},
                "ayah": ayah,
                "ref": f"{surah['number']}:{ayah}",
                "url": surah["url"],
            }
    raise AssertionError("ordinal out of range — totals disagree")


# ---------------------------------------------------------------------------
# 5. التحديث الحيّ (شبكة) — مسار مُعلن غير مُختبَر في بيئة البناء
# ---------------------------------------------------------------------------


def render_capture(fahras_rows, warsh_rows, ibn_rows, day: date) -> str:
    def table(rows: list[dict[str, object]]) -> str:
        lines = ["| م | اسم السورة | نوعها | عدد آياتها | الصفحة |", "| --- | --- | --- | --- | --- |"]
        for r in rows:
            lines.append(
                f"| {r['number']} | [{r['name']}]({r['url']}) | {r['revelationRaw']} | {r['ayahs']} | {r['page']} |"
            )
        return "\n".join(lines)

    parts = [
        "<!--",
        f"surahquran capture — {day.isoformat()}",
        f"المصدر: {SITE}/fahras.html (+ عينتا warsh/fahras.html و tafsir-ibn-kathir/altafsir.html)",
        "طريقة الالتقاط: python3 tools/surahquran_engine.py --update (جلب حيّ وتحليل HTML).",
        "النقل حرفي لجداول الفهارس وقوائم الروابط فقط، بلا نصوص آيات ولا نصوص تفسير.",
        "-->",
        "",
        f"# لقطة surahquran.com — {day.isoformat()}",
        "",
    ]
    for catalog_id in ("riwayat", "audio", "core", "tafsir", "services"):
        parts.append(f"## CATALOG:{catalog_id}\n")
        for title, url in PINNED_CATALOGS[catalog_id]:
            parts.append(f"- [{title}]({url})")
        parts.append("")
    parts.append("## TABLE:fahras\n")
    parts.append(table(fahras_rows))
    parts.append("")
    parts.append("## TABLE:warsh-sample\n")
    parts.append(table(warsh_rows))
    parts.append("")
    parts.append("## TABLE:ibn-kathir-sample\n")
    parts.append(table(ibn_rows))
    parts.append("")
    return "\n".join(parts)


def fetch_update(day: date) -> Path:
    """يجلب الصفحات الحيّة ويكتب لقطة جديدة. يحتاج شبكة — يفشل برسالة صريحة."""
    from urllib.request import Request, urlopen  # داخل الدالة: لا استيراد شبكة في المسارات المحلية

    def fetch(url: str) -> str:
        request = Request(url, headers={"User-Agent": "celasay-surahquran-engine/1.0 (register refresh)"})
        with urlopen(request, timeout=30) as response:
            return response.read().decode("utf-8", errors="replace")

    pages = {
        "fahras": fetch(f"{SITE}/fahras.html"),
        "warsh": fetch(f"{SITE}/warsh/fahras.html"),
        "ibn": fetch(f"{SITE}/tafsir-ibn-kathir/altafsir.html"),
    }
    fahras_rows, links = parse_fahras_html(pages["fahras"])
    warsh_rows, warsh_links = parse_fahras_html(pages["warsh"])
    ibn_rows, ibn_links = parse_fahras_html(pages["ibn"])
    links |= warsh_links | ibn_links
    for catalog_id, pinned in PINNED_CATALOGS.items():
        missing = [url for _, url in pinned if url not in links and url.rstrip("/") not in links]
        if missing:
            raise ValueError(
                f"navigation changed — missing from live pages ({catalog_id}): {missing}. "
                "Review PINNED_CATALOGS before refreshing."
            )
    capture = EVIDENCE_DIR / f"surahquran-capture-{day.isoformat()}.md"
    capture.write_text(render_capture(fahras_rows, warsh_rows, ibn_rows, day), encoding="utf-8")
    return capture


# ---------------------------------------------------------------------------
# 6. الواجهة الطلبية (CLI)
# ---------------------------------------------------------------------------


def _load_register() -> dict[str, object]:
    if not REGISTER_PATH.exists():
        raise SystemExit(f"missing register: {REGISTER_PATH}")
    return json.loads(REGISTER_PATH.read_text(encoding="utf-8"))


def _capture_default() -> Path:
    register = _load_register()
    capture_rel = register.get("meta", {}).get("captureEvidence", "")
    path = ROOT / str(capture_rel)
    if not path.exists():
        raise SystemExit(f"capture evidence missing: {capture_rel}")
    return path


def cmd_check() -> int:
    register = _load_register()
    errors = validate_register(register)
    capture = _capture_default()
    rebuilt = build_register(capture)
    if canonical_bytes(rebuilt) != canonical_bytes(register):
        errors.append(
            f"register does not match what {capture.relative_to(ROOT).as_posix()} "
            "reproduces byte-for-byte — rerun --from-md or update the capture"
        )
    if errors:
        print("surahquran register: FAIL")
        for error in errors:
            print(f"  - {error}", file=sys.stderr)
        return 1
    meta = register["meta"]  # type: ignore[index]
    print("surahquran register: OK")
    print(f"  capture:  {meta['captureEvidence']} ({meta['capturedAt']})")
    print(f"  surahs:   {len(register['surahs'])} · ayahs: {meta['totalAyahs']}")  # type: ignore[arg-type]
    print(f"  catalogs: riwayat 8 · tafsir 10 · audio 6 · core 12 · services 13")
    print(f"  digest:   {register_digest(register)}")
    return 0


def cmd_from_md(capture: Path) -> int:
    register = build_register(capture)
    errors = validate_register(register)
    if errors:
        print("built register failed validation:", file=sys.stderr)
        for error in errors:
            print(f"  - {error}", file=sys.stderr)
        return 1
    REGISTER_PATH.write_bytes(canonical_bytes(register))
    print(f"wrote {REGISTER_PATH.relative_to(ROOT)}")
    print(f"digest: {register_digest(register)}")
    return 0


def cmd_update() -> int:
    day = datetime.now(timezone.utc).date()
    try:
        capture = fetch_update(day)
    except Exception as exc:  # الشبكة أو تغيّر التنقل — كلاهما فشل صريح
        print(f"update failed: {exc}", file=sys.stderr)
        print(
            "note: --update needs direct network access to surahquran.com; "
            "the offline gate is --check (see docs/QURAN-SOURCES-AR.md).",
            file=sys.stderr,
        )
        return 1
    print(f"captured {capture.relative_to(ROOT)}")
    return cmd_from_md(capture)


def cmd_summary(as_json: bool) -> int:
    register = _load_register()
    surahs = register["surahs"]  # type: ignore[index]
    makkah = sum(1 for s in surahs if s["revelation"] == "مكية")  # type: ignore[index]
    summary = {
        "surahs": len(surahs),  # type: ignore[arg-type]
        "ayahs": register["meta"]["totalAyahs"],  # type: ignore[index]
        "makkah": makkah,
        "madinah": len(surahs) - makkah,  # type: ignore[arg-type]
        "riwayat": len(register["riwayat"]),  # type: ignore[arg-type]
        "tafsirBooks": sum(1 for t in register["tafsir"] if t["kind"] == "book"),  # type: ignore[index]
        "capturedAt": register["meta"]["capturedAt"],  # type: ignore[index]
    }
    if as_json:
        print(json.dumps(summary, ensure_ascii=False))
    else:
        print(
            f"{summary['surahs']} سورة · {summary['ayahs']} آية · "
            f"مكية {summary['makkah']} · مدنية {summary['madinah']} · "
            f"{summary['riwayat']} روايات · {summary['tafsirBooks']} كتب تفسير · "
            f"لقطة {summary['capturedAt']}"
        )
    return 0


def cmd_verse_of_day(day: date, as_json: bool) -> int:
    result = verse_of_day(day, _load_register())
    if as_json:
        print(json.dumps(result, ensure_ascii=False))
    else:
        surah = result["surah"]  # type: ignore[index]
        print(f"آية {result['date']}: مرجع {result['ref']} — {surah['name']} آية {result['ayah']}")
        print(f"القراءة: {result['url']}")
    return 0


def cmd_self_test() -> int:
    snippet = (
        "| م | اسم السورة | نوعها | عدد آياتها | الصفحة |\n"
        "| --- | --- | --- | --- | --- |\n"
        "| 1 | [الفاتحة](https://surahquran.com/1.html) | مكية | 7 | 1 |\n"
        "| 2 | [البقرة](https://surahquran.com/2.html) | مدنية | 286 | 2 |\n"
    )
    rows = parse_table_rows(snippet)
    assert len(rows) == 2 and rows[0]["name"] == "الفاتحة" and rows[1]["ayahs"] == 286, rows
    assert normalize_revelation("مدنّية") == "مدنية"
    assert parse_catalog("- [آية اليوم](https://surahquran.com/verse-of-the-day-ar.html)") == [
        ("آية اليوم", f"{SITE}/verse-of-the-day-ar.html")
    ]
    html = (
        "<table><tr><td>1</td><td><a href='https://surahquran.com/1.html'>الفاتحة</a></td>"
        "<td>مكية</td><td>7</td><td>1</td></tr></table>"
    )
    html_rows, links = parse_fahras_html(html)
    assert html_rows and html_rows[0]["url"] == f"{SITE}/1.html" and links, (html_rows, links)
    if REGISTER_PATH.exists():
        register = _load_register()
        result = verse_of_day(date(2026, 12, 13), register)
        assert result["ref"] and result["url"].startswith(SITE), result
        assert validate_register(register) == [], validate_register(register)
    print("self-test: OK")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--update", action="store_true", help="refresh from the live site (needs network)")
    mode.add_argument("--from-md", metavar="FILE", help="build the register from a capture markdown file")
    mode.add_argument("--check", action="store_true", help="offline gate: reproduce + validate + digest")
    mode.add_argument("--digest", action="store_true", help="print the register digest")
    mode.add_argument("--summary", action="store_true", help="print register totals")
    mode.add_argument("--verse-of-day", action="store_true", help="deterministic verse reference for a date")
    mode.add_argument("--self-test", action="store_true", help="internal parser/algorithm checks")
    parser.add_argument("--date", help="ISO date for --verse-of-day (default: today, UTC)")
    parser.add_argument("--json", action="store_true", help="machine-readable output")
    args = parser.parse_args(argv)

    if args.update:
        return cmd_update()
    if args.from_md:
        capture = Path(args.from_md)
        if not capture.is_absolute():
            capture = ROOT / capture
        return cmd_from_md(capture)
    if args.check:
        return cmd_check()
    if args.digest:
        print(register_digest(_load_register()))
        return 0
    if args.summary:
        return cmd_summary(args.json)
    if args.verse_of_day:
        day = date.fromisoformat(args.date) if args.date else datetime.now(timezone.utc).date()
        return cmd_verse_of_day(day, args.json)
    if args.self_test:
        return cmd_self_test()
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
