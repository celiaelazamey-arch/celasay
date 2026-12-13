#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
legends_mirror.py — «سحر بايثون» لمرآة العظماء: ما يأخذه نظام celasay من مقال
«أعظم المبرمجين في العالم» (codingmirror.com)، بلا أي اعتماديات خارجية.

ما يفعله فعلياً (لا على بيانات مكتوبة يدوياً في المستودع):
  1. يقرأ لقطة ملتقطة من المقال (ملف markdown حرفي في docs/evidence/) ويستخرج
     منها أسماء المبرمجين الاثني عشر وترتيبهم وجمل الادعاءات كما نُشرت.
  2. يبني سجلاً src/data/legendsMirror.json يجمع طبقتين معلنَتَين لا مخلوطتين:
       - «كما نشره المقال»: ادعاءات المصدر حرفيًا، لا تُصحَّح ولا تُعزَّى إلى
         غيره (النص مسؤولية أصحابه، والتاريخ 2021 يُقرأ بعينه).
       - «تطبيقنا الهندسي»: درس مُستخرَج من عمل كل عظيم، مربوط بملف حقيقي في
         هذه الشجرة **وعلامة نصّية موجودة فيه** — الدرس لا يُصدَّق، يُختبَر.
  3. بوابة --check تعيد بناء السجل من اللقطة بايتًا ببايت، ثم تفرض ثوابت
     البنية (12 عظيمًا، ترتيب 1..12، ادعاءات غير فارغة)، ثم تفحص أن كل درس
     مربوط بمسار موجود وعلامة فيه فعلاً — فغياب أحدهما يُسقط البوابة كما في
     theories_gate (مطبَّق / جزئي / غائب).

التحديث من الحيّ (يحتاج شبكة إلى codingmirror.com — غير متاحة في بيئة البناء
الحالية، وهذا مُعلن لا مُخفي):
  python3 tools/legends_mirror.py --update

الصدق في العزو:
  - الادعاءات تُخزَّن كما نُشرت بما فيها ما هو محل نظر تحريري (مثل «90% من
    التطبيقات مكتوبة بلغة C» و«أول لغة OOP»)؛ ملاحظات التوثيق تعيش في
    docs/LEGENDS-MIRROR-AR.md ولا تُدمج في الادعاءات صامتة.
  - الدروس تطبيقات اجتهادية مستلهمة من أعمال العظماء، وليست أقوالًا عنهم ولا
    حقائق موثقة عن حياتهم.

(اختبارات unittest: tests/test_legends_mirror.py)
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REGISTER_PATH = ROOT / "src" / "data" / "legendsMirror.json"
EVIDENCE_DIR = ROOT / "docs" / "evidence"
SOURCE_URL = "https://codingmirror.com/article/top-programmer-in-the-world"
SOURCE_TITLE = "أعظم المبرمجين في العالم"
SOURCE_PUBLISHED = "2021-08-17"
LEGENDS_EXPECTED = 12

CAPTURE_DATE_RE = re.compile(r"codingmirror-legends-capture-(\d{4}-\d{2}-\d{2})\.md$")
SECTION_RE = re.compile(r"^## LEGEND:([a-z0-9-]+)\s*$", re.MULTILINE)
FIELD_RE = re.compile(r"^- (الاسم|الترتيب|ادعاء):\s*(.+)$", re.MULTILINE)

# ---------------------------------------------------------------------------
# الدروس: عملنا الهندسي نحن — مربوط بملف حقيقي وعلامة نصّية فيه. البوابة
# تفحص العلامة على الشجرة الحيّة، فلا يبقى ادعاء بلا مرساة (كما في theories_gate).
# ---------------------------------------------------------------------------

LESSONS: dict[str, dict[str, str]] = {
    "dennis-ritchie": {
        "principle": "الأساس البسيط العميق يبقى",
        "application": "أثر C وUNIX في أدوات المستودع: كل أدوات الجودة بايثون على المكتبة القياسية وحدها، بلا اعتماديات تتعفن.",
        "path": "tools/manus_pdf_inventory.py",
        "marker": "المكتبة القياسية فقط",
    },
    "linus-torvalds": {
        "principle": "التعاون المنضبط لا يحتمل الفوضى",
        "application": "أثر Linux وGit في قانون الشحن: لا تحويل فروع ولا دفع لغير الفرع الحالي، والبوابات لا تُتجاوز.",
        "path": "AGENTS.md",
        "marker": "must never switch branches",
    },
    "bjarne-stroustrup": {
        "principle": "العقود الصارمة تمنع الفوضى",
        "application": "أثر تضمين الأنواع في C++: strict في TypeScript لكل شيفرة الواجهة، والعقد يُكتب لا يُفترض.",
        "path": "tsconfig.json",
        "marker": "\"strict\": true",
    },
    "james-gosling": {
        "principle": "العقود المعلنة تحمي التكامل",
        "application": "أثر عقود المنصات في Java: كل قدرة في README تحمل ملف دليل وأمرًا قابلًا للتشغيل — عقد لا شعار.",
        "path": "tools/capabilityTable.mjs",
        "marker": "The capability contract",
    },
    "tim-berners-lee": {
        "principle": "الشبكة تُصنع بإحالات موثوقة",
        "application": "أثر الويب في جسور المصادر: الفهارس والروابط والإحالات لا نسخ المحتوى — وكل رابط يعود لأصله.",
        "path": "docs/QURAN-SOURCES-AR.md",
        "marker": "فهارس وإحالات",
    },
    "donald-knuth": {
        "principle": "قِس قبل أن تدّعي",
        "application": "أثر تحليل الخوارزميات: عتبات التغطية سقف تحسين (ratchet) بلا هامش — الرقم المقيس وحده يتحرك.",
        "path": "vitest.config.mts",
        "marker": "سقف التحسين (ratchet)",
    },
    "ken-thompson": {
        "principle": "أدوات صغيرة تُركَّب بترتيب صريح",
        "application": "أثر أنابيب Unix: مولّدات الألواح قبل مستهلكيها في سلسلة التحقق، والترتيب جزء من الصحة.",
        "path": "tools/precommit.mjs",
        "marker": "Producers run before consumers",
    },
    "brian-kernighan": {
        "principle": "الوضوح قبل الذكاء",
        "application": "أثر أسلوب K&R في التوثيق: اختصار بلا حشو، وكل جملة تحمل معلومة.",
        "path": "docs/DOC-STYLE.md",
        "marker": "كل جملة تحمل معلومة",
    },
    "guido-van-rossum": {
        "principle": "لغة واحدة واضحة لكل أدوات الجودة",
        "application": "أثر Python في مستودع كله: بوابات التحقق والأدوات والسحر البرمجي كلها بايثون قياسي يُقرأ ويُعاد تشغيله.",
        "path": "tools/surahquran_engine.py",
        "marker": "«سحر بايثون»",
    },
    "ada-lovelace": {
        "principle": "الخوارزمية قبل الآلة",
        "application": "أثر أول خوارزمية مكتوبة: «آية اليوم» حتمية بالكامل — نفس المدخلات نفس المخرجات، وتُختبَر بقيم ذهبية.",
        "path": "src/lib/surahquran.ts",
        "marker": "حتمية كاملة",
    },
    "niklaus-wirth": {
        "principle": "الخوارزميات وهياكل البيانات تسبق الشيفرة",
        "application": "أثر «خوارزميات + هياكل بيانات = برامج»: السجل المرجعي مبني هيكليًا بثوابت، والخوارزميات تمشي عليه لا عليهما معًا.",
        "path": "src/data/surahquran.json",
        "marker": "\"totalAyahs\": 6236",
    },
    "bill-gates": {
        "principle": "المنتج يحتاج تجربة صادقة",
        "application": "أثر صناعة البرمجيات كمنتج: صفحة الأدلة تعرض الرقم بملفه والغياب معلنًا — لا رقم بلا ملف.",
        "path": "src/app/system/page.tsx",
        "marker": "لا رقم بلا ملف",
    },
}


# ---------------------------------------------------------------------------
# 1. محلل اللقطة
# ---------------------------------------------------------------------------


def split_sections(markdown: str) -> dict[str, str]:
    sections: dict[str, str] = {}
    current = ""
    buffer: list[str] = []
    for line in markdown.splitlines():
        if line.startswith("## LEGEND:"):
            if current:
                sections[current] = "\n".join(buffer)
            current = line[3:].strip()
            buffer = []
        elif line.startswith("## ") and current:
            sections[current] = "\n".join(buffer)
            current = ""
            buffer = []
        else:
            buffer.append(line)
    if current:
        sections[current] = "\n".join(buffer)
    return sections


def parse_legend(section_text: str, legend_id: str) -> dict[str, object]:
    name = None
    rank = None
    claims: list[str] = []
    for match in FIELD_RE.finditer(section_text):
        field, value = match.group(1), match.group(2).strip()
        if field == "الاسم":
            name = value
        elif field == "الترتيب":
            rank = int(value)
        else:
            claims.append(value)
    if not name or rank is None or not claims:
        raise ValueError(f"legend {legend_id}: name/rank/claims incomplete")
    name_ar, _, name_en = name.partition(" (")
    return {
        "id": legend_id,
        "rank": rank,
        "nameAr": name_ar.strip(),
        "nameEn": name_en.rstrip(")").strip(),
        "publishedClaims": claims,
        "sourceUrl": SOURCE_URL,
    }


# ---------------------------------------------------------------------------
# 2. بناء السجل
# ---------------------------------------------------------------------------


def build_register(capture_path: Path) -> dict[str, object]:
    markdown = capture_path.read_text(encoding="utf-8")
    sections = split_sections(markdown)
    legends: list[dict[str, object]] = []
    for key, text in sections.items():
        if not key.startswith("LEGEND:"):
            continue
        legend_id = key[len("LEGEND:"):]
        entry = parse_legend(text, legend_id)
        lesson = LESSONS.get(legend_id)
        if lesson is None:
            raise ValueError(f"legend {legend_id} has no engineered lesson")
        entry["lesson"] = {
            "principle": lesson["principle"],
            "application": lesson["application"],
            "anchor": {"path": lesson["path"], "marker": lesson["marker"]},
        }
        legends.append(entry)
    legends.sort(key=lambda item: item["rank"])

    date_match = CAPTURE_DATE_RE.search(capture_path.name)
    if not date_match:
        raise ValueError("capture filename must carry its date: codingmirror-legends-capture-YYYY-MM-DD.md")
    capture_rel = capture_path.relative_to(ROOT).as_posix()
    return {
        "meta": {
            "source": SOURCE_URL,
            "sourceTitle": SOURCE_TITLE,
            "sourcePublished": SOURCE_PUBLISHED,
            "capturedAt": date_match.group(1),
            "captureEvidence": capture_rel,
            "generatedBy": f"python3 tools/legends_mirror.py --from-md {capture_rel}",
            "updateCommand": "python3 tools/legends_mirror.py --update",
            "checkCommand": "python3 tools/legends_mirror.py --check",
            "scope": "ادعاءات المقال كما نُشرت + تطبيقات هندسية اجتهادية مربوطة بملفات هذه الشجرة — لا سير موثقة ولا حقائق مُتحققة",
            "correctionsNote": "ملاحظات التحرير على ادعاءات المقال (نسبة C، وأول OOP، وصياغات متأخرة) في docs/LEGENDS-MIRROR-AR.md — لا تُدمج في الادعاءات صامتة.",
        },
        "legends": legends,
    }


# ---------------------------------------------------------------------------
# 3. بوابة التحقق: بنية + مرساة كل درس على الشجرة الحيّة
# ---------------------------------------------------------------------------


def anchor_status(path_str: str, marker: str) -> str:
    """مطبَّق / جزئي / غائب — نفس معاني theories_gate."""
    target = ROOT / path_str
    if not target.exists():
        return "غائب"
    if marker in target.read_text(encoding="utf-8"):
        return "مطبَّق"
    return "جزئي"


def validate_register(register: dict[str, object]) -> list[str]:
    errors: list[str] = []

    def check(condition: bool, message: str) -> None:
        if not condition:
            errors.append(message)

    meta = register.get("meta", {})
    check(isinstance(meta, dict) and bool(meta), "meta block missing")
    legends = register.get("legends")
    check(isinstance(legends, list), "legends must be a list")
    if not isinstance(legends, list):
        return errors

    check(len(legends) == LEGENDS_EXPECTED, f"expected {LEGENDS_EXPECTED} legends, got {len(legends)}")
    ids = [item.get("id") for item in legends if isinstance(item, dict)]
    check(len(set(ids)) == len(ids), "legend ids must be unique")
    ranks = [item.get("rank") for item in legends if isinstance(item, dict)]
    check(sorted(ranks) == list(range(1, LEGENDS_EXPECTED + 1)), "ranks must be 1..12 without gaps")

    for item in legends:
        if not isinstance(item, dict):
            errors.append("legend entry is not an object")
            continue
        lid = item.get("id")
        check(bool(str(item.get("nameAr", "")).strip()), f"{lid}: nameAr missing")
        check(bool(str(item.get("nameEn", "")).strip()), f"{lid}: nameEn missing")
        check(item.get("sourceUrl") == SOURCE_URL, f"{lid}: sourceUrl must be the article URL")
        claims = item.get("publishedClaims")
        check(isinstance(claims, list) and claims and all(str(c).strip() for c in claims),
              f"{lid}: publishedClaims must be non-empty")
        lesson = item.get("lesson")
        if not isinstance(lesson, dict):
            errors.append(f"{lid}: lesson missing")
            continue
        check(bool(str(lesson.get("principle", "")).strip()), f"{lid}: principle missing")
        check(bool(str(lesson.get("application", "")).strip()), f"{lid}: application missing")
        anchor = lesson.get("anchor")
        if not isinstance(anchor, dict):
            errors.append(f"{lid}: anchor missing")
            continue
        status = anchor_status(str(anchor.get("path", "")), str(anchor.get("marker", "")))
        check(status == "مطبَّق",
              f"{lid}: anchor {anchor.get('path')} is {status} (marker {anchor.get('marker')!r})")
    return errors


def canonical_bytes(register: dict[str, object]) -> bytes:
    return (json.dumps(register, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def register_digest(register: dict[str, object]) -> str:
    return hashlib.sha256(canonical_bytes(register)).hexdigest()


# ---------------------------------------------------------------------------
# 4. التحديث الحيّ (شبكة) — مسار مُعلن غير مُختبَر في بيئة البناء
# ---------------------------------------------------------------------------


def render_capture(legends: list[dict[str, object]], day: date) -> str:
    parts = [
        "<!--",
        f"codingmirror legends capture — {day.isoformat()}",
        f"المصدر: {SOURCE_URL}",
        "طريقة الالتقاط: python3 tools/legends_mirror.py --update (جلب حيّ وتحليل HTML).",
        "النقل: الأسماء والترتيب وجمل الادعاءات كما وردت — الصور والوسوم لا تُنقل.",
        "-->",
        "",
        f"# لقطة codingmirror — {SOURCE_TITLE} — {day.isoformat()}",
        "",
        "## META",
        "",
        f"- العنوان كما نُشر: {SOURCE_TITLE}",
        f"- تاريخ النشر كما نُشر: {SOURCE_PUBLISHED}",
        f"- الرابط: {SOURCE_URL}",
        "",
    ]
    for item in legends:
        parts.append(f"## LEGEND:{item['id']}")
        parts.append("")
        parts.append(f"- الاسم: {item['nameAr']} ({item['nameEn']})")
        parts.append(f"- الترتيب: {item['rank']}")
        for claim in item["publishedClaims"]:
            parts.append(f"- ادعاء: {claim}")
        parts.append("")
    return "\n".join(parts)


def parse_article_html(html: str) -> list[dict[str, object]]:
    """يحلّل صيغة مقال codingmirror: فقرات بعناوين «**N. Name - عربي**».

    هذا المحلل مبني على صيغة المقال كما لُقطت 2026-12-13؛ تغيّر القالب يجعل
    الجلب يفشل برسالة صريحة لا يُنتج بيانات مشوهة.
    """
    from html.parser import HTMLParser

    class _Text(HTMLParser):
        def __init__(self) -> None:
            super().__init__()
            self.parts: list[str] = []

        def handle_data(self, data: str) -> None:
            self.parts.append(data)

    parser = _Text()
    parser.feed(html)
    text = "".join(parser.parts)
    heading = re.compile(r"(\d+)\.\s*([A-Za-z][A-Za-z.\- ]+?)\s*-\s*([^\n]+)")
    legends: list[dict[str, object]] = []
    matches = list(heading.finditer(text))
    for index, match in enumerate(matches):
        end = matches[index + 1].start() if index + 1 < len(matches) else len(text)
        block = text[match.end():end].strip()
        claims = [line.strip() for line in re.split(r"[\r\n]+", block) if len(line.strip()) > 30]
        legends.append(
            {
                "id": match.group(2).strip().lower().replace(" ", "-").replace(".", ""),
                "rank": int(match.group(1)),
                "nameAr": match.group(3).strip(),
                "nameEn": match.group(2).strip(),
                "publishedClaims": claims,
            }
        )
    if len(legends) != LEGENDS_EXPECTED:
        raise ValueError(
            f"article layout changed: expected {LEGENDS_EXPECTED} legends, parsed {len(legends)}"
        )
    return legends


def fetch_update(day: date) -> Path:
    from urllib.request import Request, urlopen

    request = Request(SOURCE_URL, headers={"User-Agent": "celasay-legends-mirror/1.0 (register refresh)"})
    with urlopen(request, timeout=30) as response:
        html = response.read().decode("utf-8", errors="replace")
    legends = parse_article_html(html)
    capture = EVIDENCE_DIR / f"codingmirror-legends-capture-{day.isoformat()}.md"
    capture.write_text(render_capture(legends, day), encoding="utf-8")
    return capture


# ---------------------------------------------------------------------------
# 5. الواجهة الطلبية (CLI)
# ---------------------------------------------------------------------------


def _load_register() -> dict[str, object]:
    if not REGISTER_PATH.exists():
        raise SystemExit(f"missing register: {REGISTER_PATH}")
    return json.loads(REGISTER_PATH.read_text(encoding="utf-8"))


def _capture_default() -> Path:
    capture_rel = _load_register().get("meta", {}).get("captureEvidence", "")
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
        print("legends mirror: FAIL")
        for error in errors:
            print(f"  - {error}", file=sys.stderr)
        return 1
    legends = register["legends"]  # type: ignore[index]
    print("legends mirror: OK")
    print(f"  capture:  {register['meta']['captureEvidence']} ({register['meta']['capturedAt']})")  # type: ignore[index]
    print(f"  legends:  {len(legends)} · كل درس مربوط بملف وعلامة «مطبَّق»")  # type: ignore[arg-type]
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
    except Exception as exc:
        print(f"update failed: {exc}", file=sys.stderr)
        print(
            "note: --update needs direct network access to codingmirror.com; "
            "the offline gate is --check (see docs/LEGENDS-MIRROR-AR.md).",
            file=sys.stderr,
        )
        return 1
    print(f"captured {capture.relative_to(ROOT)}")
    return cmd_from_md(capture)


def cmd_lessons(as_json: bool) -> int:
    register = _load_register()
    rows = [
        {
            "id": item["id"],
            "rank": item["rank"],
            "nameAr": item["nameAr"],
            "principle": item["lesson"]["principle"],
            "anchor": item["lesson"]["anchor"]["path"],
            "status": anchor_status(item["lesson"]["anchor"]["path"], item["lesson"]["anchor"]["marker"]),
        }
        for item in register["legends"]  # type: ignore[index]
    ]
    if as_json:
        print(json.dumps(rows, ensure_ascii=False))
    else:
        for row in rows:
            print(f"{row['rank']:>2}. {row['nameAr']} — {row['principle']} — {row['anchor']} [{row['status']}]")
    return 0


def cmd_self_test() -> int:
    snippet = (
        "## LEGEND:ada-lovelace\n\n"
        "- الاسم: أيدا لوفلايس (Ada Lovelace)\n"
        "- الترتيب: 10\n"
        "- ادعاء: أول من قامت بالبرمجة في التاريخ.\n"
    )
    sections = split_sections(snippet)
    assert list(sections) == ["LEGEND:ada-lovelace"], sections
    item = parse_legend(sections["LEGEND:ada-lovelace"], "ada-lovelace")
    assert item["nameAr"] == "أيدا لوفلايس" and item["nameEn"] == "Ada Lovelace", item
    assert item["rank"] == 10 and item["publishedClaims"] == ["أول من قامت بالبرمجة في التاريخ."]
    assert anchor_status("AGENTS.md", "must never switch branches") == "مطبَّق"
    assert anchor_status("AGENTS.md", "علامة غير موجودة إطلاقًا") == "جزئي"
    assert anchor_status("missing/nowhere.py", "x") == "غائب"
    if REGISTER_PATH.exists():
        assert validate_register(_load_register()) == []
    print("self-test: OK")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--update", action="store_true", help="refresh from the live article (needs network)")
    mode.add_argument("--from-md", metavar="FILE", help="build the register from a capture markdown file")
    mode.add_argument("--check", action="store_true", help="offline gate: reproduce + validate + anchors")
    mode.add_argument("--digest", action="store_true", help="print the register digest")
    mode.add_argument("--lessons", action="store_true", help="list lessons with anchor status")
    mode.add_argument("--self-test", action="store_true", help="internal parser/anchor checks")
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
    if args.lessons:
        return cmd_lessons(args.json)
    if args.self_test:
        return cmd_self_test()
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
