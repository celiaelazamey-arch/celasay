#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ai_history_engine.py — «سحر بايثون» لمسار «كيف بدأ الذكاء الاصطناعي؟».

يحوّل لقطة وثائقي «ما بعد الصفر» (الجزء الأول) الملتزَمة في
docs/evidence/ إلى سجل src/data/aiHistory.json يجمع طبقتين معلنَتَين:

  1. «ما يقوله الفيديو»: عصور تاريخية مرتبة مرقمة، كل عصر موسوم بمستوى
     مصدره الصريح (نص مفرّغ في اللقطة / وصف الفيديو / خلفية قياسية) لأن
     النص المفرّغ المُستَرجَع ينقطع عند فقرة ELIZA (1966) — والبوابة
     تفرض هذا النمط نفسه فلا ينزلق عصرٌ لاحق إلى «نص مفرّغ» صامتًا.
  2. «المختبر»: لكل عصر مختبر بايثون قياسي في tools/ai_history_labs/
     مربوط بملف حقيقي وعلامة نصّية فيه — المختبر يُثبت العصر بتشغيله،
     والبوابة تفشل إن غاب الملف أو العلامة (مطبَّق / جزئي / غائب).

بلا أي اعتماديات خارجية وبلا شبكة: --check يعيد بناء السجل من اللقطة
بايتًا ببايت ويتحقق من البنية والمراسي على الشجرة الحيّة. لا مسار
--update آلي: الشبكة إلى يوتيوب محجوبة في بيئة البناء، فالتحديث يدوي
بلقطة جديدة تُراجَع قبل تحديث البصمة المثبَّتة في الاختبارات.

(اختبارات unittest: tests/test_ai_history_labs.py)
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REGISTER_PATH = ROOT / "src" / "data" / "aiHistory.json"
SOURCE_URL = "https://www.youtube.com/watch?v=iBQ87RmUnlE"
SOURCE_TITLE = "كيف بدأ الذكاء الاصطناعي؟ | القصة الكاملة منذ البداية – الجزء الأول"
ERAS_EXPECTED = 11
LABS_EXPECTED = 8
TRANSCRIPT_ERAS_EXPECTED = 5

CAPTURE_DATE_RE = re.compile(r"afterzero-ai-history-capture-(\d{4}-\d{2}-\d{2})\.md$")
ERA_FIELD_RE = re.compile(
    r"^- (الترتيب|السنة|العنوان|العنوان الإنجليزي|مصدر المعلومة|ما يقوله الفيديو|السر البرمجي|المختبر|حدّ المعلومة):\s*(.+)$",
    re.MULTILINE,
)
YEAR_RE = re.compile(r"(\d{4})")

SOURCE_LEVELS = {
    "نص مفرّغ في اللقطة": "transcript",
    "وصف الفيديو": "description",
    "خلفية قياسية موثّقة": "background",
}

# المختبرات: عملُنا التعليمي نحن — كلٌّ ملف حقيقي وعلامة تثبّتها البوابة.
LABS: dict[str, dict[str, str]] = {
    "lab01": {
        "labelAr": "العصبونة الرياضية (ماكولوك–بيتس 1943)",
        "path": "tools/ai_history_labs/lab01_neuron_logic.py",
        "marker": "AIHIST_LAB01_NEURON_LOGIC",
        "proves": "AND/OR/NOT بعصبونة واحدة وXOR بشبكة ثلاث عصبونات تطابق جدول الحقيقة",
    },
    "lab02": {
        "labelAr": "اختبار تورينغ وELIZA (1950–1966)",
        "path": "tools/ai_history_labs/lab02_turing_eliza.py",
        "marker": "AIHIST_LAB02_TURING_ELIZA",
        "proves": "محادثة قالبية بلا فهم: مطابقة أنماط وعكس ضمائر وإعادة صياغة",
    },
    "lab03": {
        "labelAr": "النظام الخبير الرمزي (دارتموث 1956 والشتاء)",
        "path": "tools/ai_history_labs/lab03_symbolic_expert.py",
        "marker": "AIHIST_LAB03_SYMBOLIC_EXPERT",
        "proves": "Forward chaining يصنّف المعلن بقواعد ويعلن «لا أعرف» خارجها",
    },
    "lab04": {
        "labelAr": "البيرسيبترون (روزنبلات 1957)",
        "path": "tools/ai_history_labs/lab04_perceptron.py",
        "marker": "AIHIST_LAB04_PERCEPTRON",
        "proves": "تقارب على AND/OR وعدم تقارب بنيوي على XOR مهما طال التدريب",
    },
    "lab05": {
        "labelAr": "الانتشار الخلفي (1986)",
        "path": "tools/ai_history_labs/lab05_mlp_backprop.py",
        "marker": "AIHIST_LAB05_MLP_BACKPROP",
        "proves": "MLP بطبقة خفية يتعلم XOR ببذرة مثبتة وخطأ يقترب من الصفر",
    },
    "lab06": {
        "labelAr": "البحث من ديب بلو إلى ألفا غو (1997–2016)",
        "path": "tools/ai_history_labs/lab06_search_selfplay.py",
        "marker": "AIHIST_LAB06_SEARCH_SELFPLAY",
        "proves": "Alpha-beta يطابق قرار minimax بعقد أقل واللعب المثالي لا يخسر ضد العشوائي",
    },
    "lab07": {
        "labelAr": "الانتباه في المحوّل (2017)",
        "path": "tools/ai_history_labs/lab07_attention.py",
        "marker": "AIHIST_LAB07_ATTENTION",
        "proves": "أوزان انتباه مجموعها 1 وقناع سببي صفري فوق القطر (رياضيات مصغرة)",
    },
    "lab08": {
        "labelAr": "توقع الكلمة التالية (سلف عصر ChatGPT)",
        "path": "tools/ai_history_labs/lab08_next_token.py",
        "marker": "AIHIST_LAB08_NEXT_TOKEN",
        "proves": "Bigram يتوقع التالي داخل مدونته ويدخل دورات ويعلن «لا أعرف» خارجها",
    },
}


def split_sections(markdown: str) -> dict[str, str]:
    sections: dict[str, str] = {}
    current = ""
    buffer: list[str] = []
    for line in markdown.splitlines():
        if line.startswith("## ERA:"):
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


def parse_era(section_text: str, era_id: str) -> dict[str, object]:
    values: dict[str, str] = {}
    for match in ERA_FIELD_RE.finditer(section_text):
        values[match.group(1)] = match.group(2).strip()
    required = ["الترتيب", "السنة", "العنوان", "العنوان الإنجليزي", "مصدر المعلومة", "ما يقوله الفيديو", "السر البرمجي", "المختبر", "حدّ المعلومة"]
    missing = [name for name in required if name not in values]
    if missing:
        raise ValueError(f"era {era_id}: missing fields {missing}")
    if values["مصدر المعلومة"] not in SOURCE_LEVELS:
        raise ValueError(f"era {era_id}: unknown source level {values['مصدر المعلومة']!r}")
    year_match = YEAR_RE.search(values["السنة"])
    if not year_match:
        raise ValueError(f"era {era_id}: year has no 4-digit year")
    lab_id = values["المختبر"]
    if lab_id not in LABS:
        raise ValueError(f"era {era_id}: unknown lab {lab_id!r}")
    lab = LABS[lab_id]
    return {
        "id": era_id,
        "rank": int(values["الترتيب"]),
        "yearLabel": values["السنة"],
        "yearSort": int(year_match.group(1)),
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
        raise ValueError("capture filename must carry its date: afterzero-ai-history-capture-YYYY-MM-DD.md")
    meta = parse_meta(markdown)
    if meta.get("videoUrl") != SOURCE_URL:
        raise ValueError(f"capture videoUrl must be {SOURCE_URL}, got {meta.get('videoUrl')!r}")
    sections = split_sections(markdown)
    eras = []
    for key, text in sections.items():
        if key.startswith("ERA:"):
            eras.append(parse_era(text, key[len("ERA:"):]))
    eras.sort(key=lambda item: item["rank"])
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
            "generatedBy": f"python3 tools/ai_history_engine.py --from-md {capture_rel}",
            "checkCommand": "python3 tools/ai_history_engine.py --check",
            "updateNote": "لا تحديث آلي: الشبكة إلى يوتيوب محجوبة في بيئة البناء؛ التحديث يدوي بلقطة جديدة تُراجَع قبل تحديث البصمة",
            "transcriptCoverage": "النص المفرّغ المُستَرجَع في اللقطة يمتد من تقرير 1958 حتى فقرة ELIZA (1966) وينقطع في منتصف جملة؛ العصور اللاحقة موسومة «وصف الفيديو» أو «خلفية قياسية» لا «نص مفرّغ»",
            "scope": "تاريخ الذكاء الاصطناعي كما يقدمه الجزء الأول من الوثائقي (تلخيص وقائع لا اقتباس نص مفرّغ) + مختبرات بايثون قياسية تثبت كل عصر بتشغيلها — لا ادعاء فهم آلي ولا تغطية دقيقة-بدقيقة",
        },
        "eras": eras,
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

    eras = register.get("eras")
    check(isinstance(eras, list), "eras must be a list")
    if not isinstance(eras, list):
        return errors
    check(len(eras) == ERAS_EXPECTED, f"expected {ERAS_EXPECTED} eras, got {len(eras)}")
    ids = [item.get("id") for item in eras if isinstance(item, dict)]
    check(len(set(ids)) == len(ids), "era ids must be unique")
    ranks = [item.get("rank") for item in eras if isinstance(item, dict)]
    check(sorted(ranks) == list(range(1, ERAS_EXPECTED + 1)), "ranks must be 1..11 without gaps")
    years = [item.get("yearSort", 0) for item in eras if isinstance(item, dict)]
    check(years == sorted(years), "era years must be ascending by rank")
    transcript_count = sum(1 for item in eras if isinstance(item, dict) and item.get("sourceLevel") == "transcript")
    check(transcript_count == TRANSCRIPT_ERAS_EXPECTED, f"expected exactly {TRANSCRIPT_ERAS_EXPECTED} transcript-tagged eras, got {transcript_count}")

    for item in eras:
        if not isinstance(item, dict):
            errors.append("era entry is not an object")
            continue
        eid = item.get("id")
        for field in ("titleAr", "titleEn", "videoSays", "secret", "limit"):
            check(bool(str(item.get(field, "")).strip()), f"{eid}: {field} missing")
        check(item.get("sourceLevel") in {"transcript", "description", "background"}, f"{eid}: sourceLevel invalid")
        lab = item.get("lab")
        if not isinstance(lab, dict):
            errors.append(f"{eid}: lab missing")
            continue
        status = anchor_status(str(lab.get("path", "")), str(lab.get("marker", "")))
        check(status == "مطبَّق", f"{eid}: lab anchor {lab.get('path')} is {status}")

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
    print(f"ai history register written: {REGISTER_PATH.relative_to(ROOT)} ({len(register['eras'])} eras, {len(register['labs'])} labs)")
    return 0


def cmd_check() -> int:
    capture = ROOT / "docs/evidence/afterzero-ai-history-capture-2026-12-13.md"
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
    print(f"ai history: OK ({len(rebuilt['eras'])} eras, {len(rebuilt['labs'])} labs, anchors applied)")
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
    assert anchor_status("tools/ai_history_labs/lab01_neuron_logic.py", "AIHIST_LAB01_NEURON_LOGIC") == "مطبَّق"
    assert anchor_status("tools/ai_history_labs/lab01_neuron_logic.py", "AIHIST_NO_SUCH_MARKER") == "جزئي"
    assert anchor_status("tools/ai_history_labs/no_such_lab.py", "AIHIST_LAB01_NEURON_LOGIC") == "غائب"
    capture = ROOT / "docs/evidence/afterzero-ai-history-capture-2026-12-13.md"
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
