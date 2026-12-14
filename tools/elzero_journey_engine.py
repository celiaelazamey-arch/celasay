#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
elzero_journey_engine.py — «سحر بايثون» لرحلة أسامة الزيرو في بودكاست بترولي.

يحوّل لقطة حلقة إذاعة مختلف «رحلة النجاح في البرمجة بدون شهادة مع
أسامة الزيرو» في docs/evidence/ إلى سجل src/data/elzeroJourney.json
بطبقتين معلنتين:

  1. «ما تقوله الحلقة»: 20 فصلًا بفواصل زمنية رسمية من وصف الفيديو
     (قائمته الكاملة منشورة)، وكل فصل موسوم بمستوى مصدره لأن النص
     المفرّغ المُستَرجَع ينقطع في منتصف جملة المستثمر السعودي —
     والبوابة تفرض 3 فصول «نص مفرّغ» فقط فلا ينزلق فصل لاحق إلى
     ادعاء أعلى صامتًا.
  2. «المختبر»: لكل فصل مختبر بايثون قياسي في
     tools/elzero_journey_labs/ مربوط بملف حقيقي وعلامة نصّية فيه —
     المختبر يثبّت الفصل بتشغيله، والبوابة تفشل إن غاب الملف أو
     العلامة (مطبَّق / جزئي / غائب).

بلا اعتماديات وبلا شبكة: --check يعيد بناء السجل من اللقطة بايتًا ببايت
ويتحقق من البنية والمراسي على الشجرة الحيّة. لا --update آلي (الشبكة
إلى يوتيوب محجوبة في بيئة البناء)؛ التحديث يدوي بلقطة مراجَعة.

متطلب قبلي: لا شيء إلزامي — المسارات الخمسة السابقة مكمّلة اختيارية
لا يفترضها هذا المسار.

(اختبارات unittest: tests/test_elzero_journey_labs.py)
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REGISTER_PATH = ROOT / "src" / "data" / "elzeroJourney.json"
SOURCE_URL = "https://www.youtube.com/watch?v=pQCXOVvSVNk"
SOURCE_TITLE = "رحلة النجاح في البرمجة بدون شهادة مع أسامة الزيرو | بودكاست بترولي"
CHAPTERS_EXPECTED = 20
LABS_EXPECTED = 6
TRANSCRIPT_CHAPTERS_EXPECTED = 3

CAPTURE_DATE_RE = re.compile(r"elzero-journey-capture-(\d{4}-\d{2}-\d{2})\.md$")
CHAPTER_FIELD_RE = re.compile(
    r"^- (الترتيب|الطابع الزمني|العنوان|العنوان الإنجليزي|مصدر المعلومة|ما يقوله الفيديو|السر البرمجي|المختبر|حدّ المعلومة):\s*(.+)$",
    re.MULTILINE,
)
TIMESTAMP_RE = re.compile(r"^(\d{2}):(\d{2}):(\d{2})$")

SOURCE_LEVELS = {
    "نص مفرّغ في اللقطة": "transcript",
    "وصف الفيديو": "description",
    "خلفية قياسية موثّقة": "background",
}

LABS: dict[str, dict[str, str]] = {
    "lab01": {
        "labelAr": "البدايات: دخول ببلاش وقياس القدرة (المقدمة · البدايات · المنتدى · السعودية · سوق كوم · الإغلاق · الشركة الثانية)",
        "path": "tools/elzero_journey_labs/lab01_beginnings.py",
        "marker": "ELZERO_LAB01_BEGINNINGS",
        "proves": "دفتر بدايات من النص: مشروعان بصفر إيراد معلَن وأول دخل بضعف المرتب تقريبًا، وخسارة سيرفرات المنتدى",
    },
    "lab02": {
        "labelAr": "مهارة البحث كسلسلة حل (مهارة البحث)",
        "path": "tools/elzero_journey_labs/lab02_search_skill.py",
        "marker": "ELZERO_LAB02_SEARCH_SKILL",
        "proves": "بحث بدرجات تداخل صرفي يحترم العربية، وحل مرشح أول أو عجز معلن بلا ارتجال (أساس: استنتاج من إعلان المهارة)",
    },
    "lab03": {
        "labelAr": "الأتمتة بعدّاد ساعات والاستهلاك بعدّاد وحدات (الجرافيك · الدعم الليلي · سيرفرات · حساب البيانات)",
        "path": "tools/elzero_journey_labs/lab03_automation.py",
        "marker": "ELZERO_LAB03_AUTOMATION",
        "proves": "مقارنة يدوي/مؤتمت بنقطة تعادل محسوبة وفاتورة استهلاك بجمع الوحدات (أساس: استنتاج من عناوين الفصول)",
    },
    "lab04": {
        "labelAr": "الوسيط السطحي والفايب والنو كود والأساسيات والأخطاء (المقدمة · مستقبل الذكاء · الفرق · الأساسيات · الباجز)",
        "path": "tools/elzero_journey_labs/lab04_ai_future.py",
        "marker": "ELZERO_LAB04_AI_FUTURE",
        "proves": "ملف مبرمج بثلاثة أسئلة يكشف الوسيط السطحي، ومصنّف أدوات بسؤالين يفرق Vibe عن No-Code",
    },
    "lab05": {
        "labelAr": "التكلفة الخفية قائمة لا رقم (التكاليف الخفية)",
        "path": "tools/elzero_journey_labs/lab05_hidden_costs.py",
        "marker": "ELZERO_LAB05_HIDDEN_COSTS",
        "proves": "دفتر تكلفة كامل (اشتراك+استهلاك+إصلاح+تعلم) يقلب ترتيب «الأرخص» (أساس: استنتاج من عنوان الفصل)",
    },
    "lab06": {
        "labelAr": "القناة والمثالية: عتبة النشر تحكم الانتظام (جامعة الإمام والقناة · المحتوى · الختام)",
        "path": "tools/elzero_journey_labs/lab06_content.py",
        "marker": "ELZERO_LAB06_CONTENT",
        "proves": "بوابة نشر بعتبة جودة: 1 مقابل 10 إصدارات في 12 أسبوعًا بالمثال المعلن (أساس: استنتاج من عنواني الفصلين)",
    },
}


def split_sections(markdown: str) -> dict[str, str]:
    sections: dict[str, str] = {}
    current = ""
    buffer: list[str] = []
    for line in markdown.splitlines():
        if line.startswith("## CHAPTER:"):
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


def parse_meta(markdown: str) -> dict[str, str]:
    fields = {}
    wanted = {
        "العنوان كما نُشر": "title",
        "القناة": "channel",
        "الرابط": "videoUrl",
        "تاريخ الرفع كما ظهر": "uploadedAt",
        "المدة": "duration",
    }
    for match in re.finditer(r"^- (.+?):\s*(.+)$", markdown, re.MULTILINE):
        key = wanted.get(match.group(1).strip())
        if key:
            fields[key] = match.group(2).strip()
    return fields


def _timestamp_seconds(label: str) -> int:
    match = TIMESTAMP_RE.match(label)
    if not match:
        raise ValueError(f"bad timestamp {label!r}")
    hours, minutes, seconds = (int(match.group(i)) for i in (1, 2, 3))
    return hours * 3600 + minutes * 60 + seconds


def parse_chapter(section_text: str, chapter_id: str) -> dict[str, object]:
    values: dict[str, str] = {}
    for match in CHAPTER_FIELD_RE.finditer(section_text):
        values[match.group(1)] = match.group(2).strip()
    required = ["الترتيب", "الطابع الزمني", "العنوان", "العنوان الإنجليزي", "مصدر المعلومة", "ما يقوله الفيديو", "السر البرمجي", "المختبر", "حدّ المعلومة"]
    missing = [name for name in required if name not in values]
    if missing:
        raise ValueError(f"chapter {chapter_id}: missing fields {missing}")
    if values["مصدر المعلومة"] not in SOURCE_LEVELS:
        raise ValueError(f"chapter {chapter_id}: unknown source level {values['مصدر المعلومة']!r}")
    lab_id = values["المختبر"]
    if lab_id not in LABS:
        raise ValueError(f"chapter {chapter_id}: unknown lab {lab_id!r}")
    lab = LABS[lab_id]
    return {
        "id": chapter_id,
        "rank": int(values["الترتيب"]),
        "timestampLabel": values["الطابع الزمني"],
        "timestampSeconds": _timestamp_seconds(values["الطابع الزمني"]),
        "titleAr": values["العنوان"],
        "titleEn": values["العنوان الإنجليزي"],
        "sourceLevel": SOURCE_LEVELS[values["مصدر المعلومة"]],
        "sourceLevelAr": values["مصدر المعلومة"],
        "videoSays": values["ما يقوله الفيديو"],
        "secret": values["السر البرمجي"],
        "limit": values["حدّ المعلومة"],
        "lab": {
            "id": lab_id,
            "labelAr": lab["labelAr"],
            "path": lab["path"],
            "marker": lab["marker"],
            "command": f"python3 {lab['path']}",
            "proves": lab["proves"],
        },
    }


def build_register(capture_path: Path) -> dict[str, object]:
    markdown = capture_path.read_text(encoding="utf-8")
    date_match = CAPTURE_DATE_RE.search(capture_path.name)
    if not date_match:
        raise ValueError("capture filename must carry its date: elzero-journey-capture-YYYY-MM-DD.md")
    meta = parse_meta(markdown)
    if meta.get("videoUrl") != SOURCE_URL:
        raise ValueError(f"capture videoUrl must be {SOURCE_URL}, got {meta.get('videoUrl')!r}")
    sections = split_sections(markdown)
    chapters = []
    for key, text in sections.items():
        if key.startswith("CHAPTER:"):
            chapters.append(parse_chapter(text, key[len("CHAPTER:"):].strip()))
    chapters.sort(key=lambda item: item["rank"])
    capture_rel = capture_path.relative_to(ROOT).as_posix()
    labs = [
        {
            "id": lab_id,
            "labelAr": lab["labelAr"],
            "path": lab["path"],
            "marker": lab["marker"],
            "command": f"python3 {lab['path']}",
            "proves": lab["proves"],
        }
        for lab_id, lab in LABS.items()
    ]
    return {
        "meta": {
            "source": SOURCE_URL,
            "sourceTitle": SOURCE_TITLE,
            "channel": meta.get("channel", ""),
            "uploadedAt": meta.get("uploadedAt", ""),
            "duration": meta.get("duration", ""),
            "capturedAt": date_match.group(1),
            "captureEvidence": capture_rel,
            "generatedBy": f"python3 tools/elzero_journey_engine.py --from-md {capture_rel}",
            "checkCommand": "python3 tools/elzero_journey_engine.py --check",
            "updateNote": "لا تحديث آلي: الشبكة إلى يوتيوب محجوبة في بيئة البناء؛ التحديث يدوي بلقطة جديدة تُراجَع قبل تحديث البصمة",
            "transcriptCoverage": "النص المفرّغ المُسترجَع في اللقطة يمتد من تشويقة الافتتاح والمقدمة وبدايات التعلم ومنتدى عالم الزيرو، وينقطع في منتصف جملة عن المستثمر السعودي؛ الفصول من «الأسبوع الأول في السعودية» (00:10:55) فصاعدًا موسومة «وصف الفيديو» — ووصفه يضم قائمة فصول رسمية كاملة بفواصلها (20 فصلًا) وتلخيصًا تحريريًّا لمحاور الرحلة وسؤال الذكاء الاصطناعي",
            "prerequisite": "المسارات السابقة في النظام مكمّلة مفيدة لا متطلبات: /learn/ai-history (التاريخ) و/learn/neural-network (الداخل) و/learn/legend-laws (المنهج) و/learn/ai-roadmap (الخريطة) و/learn/right-tool (الأدوات) — هذا المسار رحلة مهنية مستقلة",
            "scope": "داخل أجندة الحلقة المعلنة: مقدمة وتشويقة، وبدايات بلا شهادة وبلا مال، ومنتدى ومستثمر، وأسبوع أول ومحاولة سوق كوم وإغلاق شركة وانتقالات، ثم بحث وأتمتة ودعم ليلي وسيرفرات وحساب استهلاك، فجامعة وقناة يوتيوب، ثم تأثير الذكاء وفايب/نو كود وأساسيات وأخطاء وتكاليف خفية وصناعة محتوى — بتلخيص وقائع لا اقتباس نص مفرّغ، ومختبرات تثبت كل فصل بتشغيلها؛ الحلقة برعاية معلنة في وصفها والمسار يسجّل الإفصاح ولا يوصي بالراعي ولا بأي أداة",
        },
        "chapters": chapters,
        "labs": labs,
    }


def anchor_status(path_str: str, marker: str) -> str:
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
    if isinstance(meta, dict):
        check(meta.get("source") == SOURCE_URL, "meta.source must be the video URL")
        check(bool(str(meta.get("transcriptCoverage", "")).strip()), "meta.transcriptCoverage missing")

    chapters = register.get("chapters")
    check(isinstance(chapters, list), "chapters must be a list")
    if not isinstance(chapters, list):
        return errors
    check(len(chapters) == CHAPTERS_EXPECTED, f"expected {CHAPTERS_EXPECTED} chapters, got {len(chapters)}")
    ids = [item.get("id") for item in chapters if isinstance(item, dict)]
    check(len(set(ids)) == len(ids), "chapter ids must be unique")
    ranks = [item.get("rank") for item in chapters if isinstance(item, dict)]
    check(sorted(ranks) == list(range(1, CHAPTERS_EXPECTED + 1)), f"ranks must be 1..{CHAPTERS_EXPECTED} without gaps")
    stamps = [item.get("timestampSeconds", -1) for item in chapters if isinstance(item, dict)]
    check(stamps == sorted(stamps) and len(set(stamps)) == len(stamps), "chapter timestamps must be strictly ascending")
    transcript_count = sum(1 for item in chapters if isinstance(item, dict) and item.get("sourceLevel") == "transcript")
    check(transcript_count == TRANSCRIPT_CHAPTERS_EXPECTED, f"expected exactly {TRANSCRIPT_CHAPTERS_EXPECTED} transcript-tagged chapters, got {transcript_count}")

    for item in chapters:
        if not isinstance(item, dict):
            errors.append("chapter entry is not an object")
            continue
        cid = item.get("id")
        for field in ("titleAr", "titleEn", "videoSays", "secret", "limit"):
            check(bool(str(item.get(field, "")).strip()), f"{cid}: {field} missing")
        check(item.get("sourceLevel") in {"transcript", "description", "background"}, f"{cid}: sourceLevel invalid")
        lab = item.get("lab")
        if not isinstance(lab, dict):
            errors.append(f"{cid}: lab missing")
            continue
        status = anchor_status(str(lab.get("path", "")), str(lab.get("marker", "")))
        check(status == "مطبَّق", f"{cid}: lab anchor {lab.get('path')} is {status}")

    labs = register.get("labs")
    check(isinstance(labs, list) and len(labs) == LABS_EXPECTED, f"labs must be a list of {LABS_EXPECTED}")
    if isinstance(labs, list):
        lab_ids = [item.get("id") for item in labs if isinstance(item, dict)]
        check(sorted(lab_ids) == sorted(LABS), "lab ids must match the engine LABS table")
        for item in labs:
            if isinstance(item, dict):
                status = anchor_status(str(item.get("path", "")), str(item.get("marker", "")))
                check(status == "مطبَّق", f"lab {item.get('id')}: anchor is {status}")
    return errors


def canonical_bytes(register: dict[str, object]) -> bytes:
    return (json.dumps(register, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def register_digest(register: dict[str, object]) -> str:
    return hashlib.sha256(canonical_bytes(register)).hexdigest()


def _load_register() -> dict:
    return json.loads(REGISTER_PATH.read_text(encoding="utf-8"))


def cmd_from_md(capture: Path) -> int:
    register = build_register(capture)
    errors = validate_register(register)
    if errors:
        for err in errors:
            print(f"error: {err}", file=sys.stderr)
        return 1
    REGISTER_PATH.write_bytes(canonical_bytes(register))
    print(f"elzero journey register written: {REGISTER_PATH.relative_to(ROOT)} ({len(register['chapters'])} chapters, {len(register['labs'])} labs)")
    return 0


def cmd_check() -> int:
    capture = ROOT / "docs/evidence/elzero-journey-capture-2026-12-13.md"
    rebuilt = build_register(capture)
    if not REGISTER_PATH.exists():
        print("error: register missing — run --from-md first", file=sys.stderr)
        return 1
    if canonical_bytes(rebuilt) != REGISTER_PATH.read_bytes():
        print("error: register drifted from capture (rebuild byte-for-byte differs)", file=sys.stderr)
        return 1
    errors = validate_register(rebuilt)
    if errors:
        for err in errors:
            print(f"error: {err}", file=sys.stderr)
        return 1
    print(f"elzero journey: OK ({len(rebuilt['chapters'])} chapters, {len(rebuilt['labs'])} labs, anchors applied)")
    return 0


def cmd_labs(as_json: bool) -> int:
    rows = [
        {"id": lab_id, "anchor": lab["path"], "status": anchor_status(lab["path"], lab["marker"]), "command": f"python3 {lab['path']}"}
        for lab_id, lab in LABS.items()
    ]
    if as_json:
        print(json.dumps(rows, ensure_ascii=False, indent=2))
    else:
        for row in rows:
            print(f"{row['id']}: {row['status']} — {row['command']}")
    return 0


def cmd_self_test() -> int:
    assert anchor_status("tools/elzero_journey_labs/lab01_beginnings.py", "ELZERO_LAB01_BEGINNINGS") == "مطبَّق"
    assert anchor_status("tools/elzero_journey_labs/lab01_beginnings.py", "ELZERO_NO_SUCH_MARKER") == "جزئي"
    assert anchor_status("tools/elzero_journey_labs/no_such_lab.py", "ELZERO_LAB01_BEGINNINGS") == "غائب"
    capture = ROOT / "docs/evidence/elzero-journey-capture-2026-12-13.md"
    assert validate_register(build_register(capture)) == []
    print("self-test: OK")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--from-md", metavar="FILE", help="build the register from a capture markdown file")
    mode.add_argument("--check", action="store_true", help="offline gate: reproduce + validate + anchors")
    mode.add_argument("--digest", action="store_true", help="print the register digest")
    mode.add_argument("--labs", action="store_true", help="list labs with anchor status")
    mode.add_argument("--self-test", action="store_true", help="internal parser/anchor checks")
    parser.add_argument("--json", action="store_true", help="machine-readable output")
    args = parser.parse_args(argv)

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
    if args.labs:
        return cmd_labs(args.json)
    if args.self_test:
        return cmd_self_test()
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
