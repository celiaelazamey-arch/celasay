#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
manus_pdf_inventory.py — «سحر بايثون» لمستند «جولة Manus» المرفق، بلا أي
اعتماديات خارجية (المكتبة القياسية فقط — Python 3.10+) وبلا شبكة.

ما يفعله فعلياً على ملف الـ PDF نفسه (لا على نص منسوخ يدوياً):
  1. يحلّل بنية الملف الخام: كائنات `N 0 obj`، القواميس، ومجرّدات `FlateDecode`.
  2. يبني خريطة الصفحات من `/Type /Pages /Kids` فلا يفترض ترتيباً (الترتيب
     البصري في ملفات التصميم ليس ترتيب الكائنات).
  3. يفكّ ترميز النص عبر `/ToUnicode` لكل خط (bfchar/bfrange) — لأن أدوات
     التصميم (Typst هنا) تعيد ترقيم المحارف بترميز فرعي خاص، فلا يكفي `strings`.
  4. يستخرج كل مقطع نص بموضعه (x, y) وحجم خطه من أوامر `BT … Td … Tf … TJ … ET`.
  5. يعيد بناء رأس كل صفحة (أكبر مقطع خطاً) للتعرف على هويتها البصرية.
  6. يحتسب مساحة التخطيط لكل صفحة (محارف/رسم/روابط) ليُختار «المستند كما هو».
  7. يبني جرد المكوّنات بقواعد كلمات مفتاحية، وكل سطر يحمل دليله (صفحة + عبارة).
  8. يطابق قائمة المكوّنات المرسلة مع المستند، ويعلن صراحةً ما لا مطابق حرفي له
     (وصفية/معاد صياغتها) بدل حسابها كأنها متحقَّقة.
  9. يراجع حدود النقل: ملفات التصميم قد تحتوي نص واجهة طرف ثالث منقولاً من
     لقطة شاشة. المصدر ليس تحت تصرفنا، لذلك تُصنَّف التوكيدات إلى:
       refuse    — كروم المتصفح/إعدادات OS الحرفية، ونصوص المنشئ التقنية الطويلة،
                   أو صور الواجهة المضمّنة: لا تُنقل إلى المستودع.
       advisory  — تسميات قصيرة (اسم تبويب، اسم متصفح المنتج) تُذكر بالإحالة
                   فقط ولا تُعاد كتابتها في صفحة الموقع.
     الموقع لا يعرض أي نص منقول: يعرض تسميات وظيفية عربية/إنجليزية من تصميمنا،
     وأسماء صفحات/عناوين قصيرة مع الإحالة إلى المصدر.

الاستخدام:
  python3 tools/manus_pdf_inventory.py --pdf <ملف.pdf>           # تقرير بشري
  python3 tools/manus_pdf_inventory.py --pdf <ملف.pdf> --json    # JSON
  python3 tools/manus_pdf_inventory.py --pdf <ملف.pdf> --out src/data/manusPdfReport.json
  python3 tools/manus_pdf_inventory.py --self-test
  (اختبارات unittest: tests/test_manus_pdf_inventory.py)

حدود مثبتة بصدق:
  - العربية في ملفات التصميم تُخزَّن بصرياً (يمين→يسار) ومقطّعة على عدة مقاطع
    TJ، فلا يمكن استرجاع نص عربي طويل حرفياً؛ المطابقة على مستوى الكلمة فقط.
  - الرأس المعروض من ملف عربي مقلوب قد لا يعود سليماً عند خلط Latin بعربي
    داخل نفس السطر؛ حينها يُعرض كما هو ولا يُدّعى أنه نص منسوخ.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import unicodedata
import zlib
from pathlib import Path
from typing import Iterable

# ---------------------------------------------------------------------------
# 1. قارئ PDF خام (قوائم انتظار صغيرة بدل مكتبة)
# ---------------------------------------------------------------------------

_OBJ_RE = re.compile(rb"(\d+)\s+(\d+)\s+obj\b")
# مرتبة من الأطول إلى الأقصر حتى تُستهلك «1 0 R» دفعة واحدة قبل الأرقام.
_TOKEN_RE = re.compile(
    r"<[0-9A-Fa-f\s]*>|\d+\s+\d+\s+R|<<|>>|\[|\]|/[^\s/<>\[\]()]+|[+-]?\d+(?:\.\d+)?|\([^()]*\)"
)


class PdfParseError(ValueError):
    """الملف ليس PDF بنيوياً يمكن قراءته بلا مكتبات خارجية."""


def parse_pdf_objects(data: bytes) -> dict[int, tuple[str, bytes | None]]:
    """يرجع {رقم الكائن: (قاموسه نصاً، دفقته المفكوكة أو None)}."""
    if not data.startswith(b"%PDF-"):
        raise PdfParseError("missing %PDF- header")
    objects: dict[int, tuple[str, bytes | None]] = {}
    for match in _OBJ_RE.finditer(data):
        num = int(match.group(1))
        start = match.end()
        end = data.find(b"endobj", start)
        if end == -1:
            raise PdfParseError(f"object {num} has no endobj")
        body = data[start:end]
        stream_at = body.find(b"stream")
        if stream_at == -1:
            objects[num] = (body.decode("latin-1"), None)
            continue
        header = body[:stream_at].decode("latin-1")
        raw = body[stream_at + len(b"stream") :].lstrip(b"\r\n")
        if "/FlateDecode" in header:
            try:
                raw = zlib.decompressobj().decompress(raw)
            except zlib.error as exc:  # pragma: no cover - corrupt stream
                raise PdfParseError(f"object {num}: bad Flate stream") from exc
        objects[num] = (header, raw)
    if not objects:
        raise PdfParseError("no objects found")
    return objects


def parse_pdf_dict(text: str) -> dict[str, object]:
    """
    قارئ قاموس PDF صغير: مفاتيح `/Name` وقيم number / name / ref / array / dict.
    يكفي ما يستخدمه تقرير تصميم: Resources, Font, ToUnicode, Kids, Title.
    """
    tokens = _TOKEN_RE.findall(text)
    pos = 0

    def value() -> object:
        nonlocal pos
        tok = tokens[pos]
        if tok == "<<":
            pos += 1
            out: dict[str, object] = {}
            while pos < len(tokens) and tokens[pos] != ">>":
                key = tokens[pos]
                pos += 1
                out[key[1:]] = value()
            pos += 1
            return out
        if tok == "[":
            pos += 1
            arr: list[object] = []
            while pos < len(tokens) and tokens[pos] != "]":
                arr.append(value())
            pos += 1
            return arr
        if tok.startswith("/"):
            pos += 1
            return tok[1:]
        if tok.startswith("<"):
            pos += 1
            return decode_pdf_text_string(tok)
        if re.fullmatch(r"\d+\s+\d+\s+R", tok):
            pos += 1
            return ("ref", int(tok.split()[0]))
        if re.fullmatch(r"[+-]?\d+(\.\d+)?", tok):
            pos += 1
            return float(tok) if "." in tok else int(tok)
        pos += 1
        return None

    out: dict[str, object] = {}
    if "<<" in text:
        inner = text[text.find("<<") + 2 :]
        tokens = _TOKEN_RE.findall(inner)
        pos = 0
        while pos < len(tokens) and tokens[pos] != ">>":
            key = tokens[pos]
            if not key.startswith("/"):
                pos += 1
                continue
            pos += 1
            out[key[1:]] = value()
    return out


def decode_pdf_text_string(token: str) -> str:
    """يفكّ <FEFF...> (UTF-16BE) أو (...) إلى نص بايثون."""
    if token.startswith("<"):
        hex_body = re.sub(r"\s", "", token[1:-1])
        if len(hex_body) % 2:
            hex_body += "0"
        raw = bytes.fromhex(hex_body)
        if raw[:2] == b"\xfe\xff":
            return raw[2:].decode("utf-16-be", "replace")
        return raw.decode("latin-1", "replace")
    return token[1:-1]


def pdf_pages(objects: dict[int, tuple[str, bytes | None]]) -> list[int]:
    """ترتيب الصفحات من شجرة /Pages/Kids، لا من ترتيب الأرقام."""
    for num, (dict_text, _) in objects.items():
        parsed = parse_pdf_dict(dict_text)
        if parsed.get("Type") == "Pages" and "Kids" in parsed:
            kids = parsed["Kids"]
            if isinstance(kids, list):
                pages = [k[1] for k in kids if isinstance(k, tuple) and k[0] == "ref"]
                if not pages:
                    raise PdfParseError("empty /Kids")
                return pages
    raise PdfParseError("no /Pages tree found")


# ---------------------------------------------------------------------------
# 2. ترميز النص عبر ToUnicode
# ---------------------------------------------------------------------------


def _cmap_from_stream(stream: bytes) -> dict[bytes, str]:
    """يقرأ /ToUnicode: bfchar وbfrange إلى {bytes: str}."""
    text = stream.decode("latin-1", "replace")
    cmap: dict[bytes, str] = {}

    def hex_to_bytes(h: str) -> bytes:
        h = re.sub(r"\s", "", h)
        if len(h) % 2:
            h += "0"
        return bytes.fromhex(h)

    for block in re.findall(r"beginbfchar(.*?)endbfchar", text, re.S):
        for src, dst in re.findall(r"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>", block):
            cmap[hex_to_bytes(src)] = hex_to_bytes(dst).decode("utf-16-be", "replace")
    for block in re.findall(r"beginbfrange(.*?)endbfrange", text, re.S):
        for lo, hi, dst in re.findall(
            r"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>", block
        ):
            lo_b, hi_b = hex_to_bytes(lo), hex_to_bytes(hi)
            start, stop = int.from_bytes(lo_b, "big"), int.from_bytes(hi_b, "big")
            base = hex_to_bytes(dst).decode("utf-16-be", "replace")
            for offset, code in enumerate(range(start, stop + 1)):
                cmap[code.to_bytes(len(lo_b), "big")] = chr(ord(base[0]) + offset)
    return cmap


def page_font_maps(
    objects: dict[int, tuple[str, bytes | None]], page_num: int
) -> dict[str, dict[bytes, str]]:
    """{اسم الخط في الصفحة (F1…): خريطة ToUnicode}."""
    page = parse_pdf_dict(objects[page_num][0])
    resources = page.get("Resources")
    if isinstance(resources, tuple) and resources[0] == "ref":
        resources = parse_pdf_dict(objects[resources[1]][0])
    if not isinstance(resources, dict):
        return {}
    font_dict = resources.get("Font")
    if isinstance(font_dict, tuple) and font_dict[0] == "ref":
        font_dict = parse_pdf_dict(objects[font_dict[1]][0])
    if not isinstance(font_dict, dict):
        return {}
    maps: dict[str, dict[bytes, str]] = {}
    for name, ref in font_dict.items():
        obj_num = ref[1] if isinstance(ref, tuple) and ref[0] == "ref" else ref
        if not isinstance(obj_num, int) or obj_num not in objects:
            continue
        font = parse_pdf_dict(objects[obj_num][0])
        to_unicode = font.get("ToUnicode")
        if isinstance(to_unicode, tuple) and to_unicode[0] == "ref":
            stream = objects.get(to_unicode[1], ("", None))[1]
            if stream:
                maps[name] = _cmap_from_stream(stream)
    return maps


def decode_tj(hex_operand: str, cmap: dict[bytes, str]) -> str:
    raw = bytes.fromhex(re.sub(r"\s", "", hex_operand) or "")
    return "".join(cmap.get(bytes([b]), "") for b in raw)


# ---------------------------------------------------------------------------
# 3. محتوى الصفحات ومقاطعها
# ---------------------------------------------------------------------------

_TJ_RUN_RE = re.compile(
    r"BT\s+([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s+Td\s+/(F\d+)\s+([\d.]+)\s+Tf\s*\[(.*?)\]\s*TJ",
    re.S,
)
_HEX_CHUNK_RE = re.compile(r"<([0-9A-Fa-f]+)>")
_DRAW_OP_RE = re.compile(r"\b(f\*|f|S|re|l|m|c)\b")
_LINK_RE = re.compile(r"[\d.]+\s+[\d.]+\s+m\s+[\d.]+\s+[\d.]+\s+l\s+[\d.]+\s+[\d.]+\s+l")


def page_content(objects: dict[int, tuple[str, bytes | None]], page_num: int) -> str:
    """دفق محتوى الصفحة بعد تتبّع /Contents (مرجع واحد أو مصفوفة)."""
    page = parse_pdf_dict(objects[page_num][0])
    contents = page.get("Contents")
    if isinstance(contents, tuple) and contents[0] == "ref":
        refs = [contents[1]]
    elif isinstance(contents, list):
        refs = [c[1] for c in contents if isinstance(c, tuple) and c[0] == "ref"]
    else:
        refs = []
    streams = [objects[r][1] for r in refs if objects.get(r, ("", None))[1]]
    return b"\n".join(s for s in streams if s).decode("latin-1", "replace")


def page_runs(
    objects: dict[int, tuple[str, bytes | None]], page_num: int
) -> list[dict[str, object]]:
    """كل مقطع نص: x, y, size, text (بترتيب الدفق = ترتيب بصري تقريباً)."""
    fonts = page_font_maps(objects, page_num)
    runs: list[dict[str, object]] = []
    for match in _TJ_RUN_RE.finditer(page_content(objects, page_num)):
        x, y, font, size, operand = match.groups()
        cmap = fonts.get(font, {})
        text = "".join(decode_tj(chunk, cmap) for chunk in _HEX_CHUNK_RE.findall(operand)).strip()
        if not text:
            continue
        runs.append({"x": float(x), "y": float(y), "size": float(size), "text": text})
    return runs


def logical_heading(text: str) -> str:
    """
    رأس صفحة مقروء: ملفات التصميم العربية تخزّن السطر بصرياً، فالعكس الحرفي
    يستعيد القراءة. لا يُطبَّق إن كان السطر يخلط Latin (حينها قد يقلب الأسماء)
    — القاعدة: عكس فقط عند غياب حروف لاتينية.
    """
    if re.search(r"[A-Za-z]{2,}", text):
        return text
    if re.search(r"[\u0600-\u06FF]", text):
        return _reverse_arabic_segments(text)
    return text


def _reverse_arabic_segments(text: str) -> str:
    """
    عكس السطر لاستعادة القراءة (السطر كله مخزَّن بصرياً معكوساً)، ثم إعادة
    الأرقام إلى ترتيبها الأصلي لأن عكسها يفسدها (2026 لا 6202).
    """
    reversed_text = text[::-1]
    return re.sub(r"\d+", lambda m: m.group(0)[::-1], reversed_text)


def page_space(objects: dict[int, tuple[str, bytes | None]], page_num: int) -> dict[str, float]:
    """مقاييس «كم تمتلئ الصفحة» — بها يُختار المستند المحفوظ كما هو."""
    content = page_content(objects, page_num)
    runs = page_runs(objects, page_num)
    sizes = [float(r["size"]) for r in runs] or [0.0]
    return {
        "chars": float(sum(len(str(r["text"])) for r in runs)),
        "runs": float(len(runs)),
        "fonts": float(len({r["size"] for r in runs})),
        "min_font_size": min(sizes),
        "max_font_size": max(sizes),
        "draw_ops": float(len(_DRAW_OP_RE.findall(content))),
        "links": float(len(_LINK_RE.findall(content))),
    }


def page_images(objects: dict[int, tuple[str, bytes | None]], page_num: int) -> int:
    """عدد الصور المضمّنة في موارد الصفحة (تُعدّ ولا تُنقل إلى المستودع)."""
    page = parse_pdf_dict(objects[page_num][0])
    resources = page.get("Resources")
    if isinstance(resources, tuple) and resources[0] == "ref":
        resources = parse_pdf_dict(objects[resources[1]][0])
    if not isinstance(resources, dict):
        return 0
    xobjects = resources.get("XObject")
    if isinstance(xobjects, tuple) and xobjects[0] == "ref":
        xobjects = parse_pdf_dict(objects[xobjects[1]][0])
    return len(xobjects) if isinstance(xobjects, dict) else 0


# ---------------------------------------------------------------------------
# 4. مطابقة نصية صالحة للعربية المعكوسة على مستوى الكلمة
# ---------------------------------------------------------------------------

_EDGE_PUNCT = "،.,;:\"'()[]{}«»…؟!·—–-_*"


def normalize_for_match(text: str) -> str:
    """توحيد للمقارنة فقط (لا للعرض): تشكيل/تطويل/ألف/ياء/تاء مربوطة."""
    text = unicodedata.normalize("NFKC", text)
    text = re.sub(r"[\u064B-\u065F\u0670\u06D6-\u06ED]", "", text)
    text = text.replace("\u0640", "")
    for a, b in (("أ", "ا"), ("إ", "ا"), ("آ", "ا"), ("ى", "ي"), ("ة", "ه")):
        text = text.replace(a, b)
    return re.sub(r"\s+", " ", text).strip().lower()


_AR_RANGE = r"\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF"


def arabic_normalize(text: str) -> str:
    """
    توحيد مناسب للعربية البصرية: يوحّد النوعين المختلفين لوحدهما دون سواهما.
      - presentation forms (U+FB50–U+FEFF) → محارفها الأساسية (NFKC).
      - ألف/ألف مقصورة/تاء مربوطة/تطويل/تشكيل → صورة واحدة.
    **لا يُطلق NFKC على اللاتين** لأن NFKC يحوّل «2.0» إلى «2.0» وقد يغيّر
    رموزاً أخرى؛ ما لا نطابقه لا نغيّره.
    """
    out: list[str] = []
    for ch in text:
        if "\uFB50" <= ch <= "\uFEFF" or "\uFE70" <= ch <= "\uFEFF":
            out.append(unicodedata.normalize("NFKC", ch))
        else:
            out.append(ch)
    text = "".join(out)
    text = re.sub(r"[\u064B-\u065F\u0670\u06D6-\u06ED]", "", text)
    text = text.replace("\u0640", "")
    for a, b in (("أ", "ا"), ("إ", "ا"), ("آ", "ا"), ("ٱ", "ا"), ("ى", "ي"), ("ة", "ه")):
        text = text.replace(a, b)
    return re.sub(r"\s+", " ", text).strip().lower()


def word_set(text: str) -> set[str]:
    """
    كل كلمة عربية في الصفحة ومعكوسها.

    لماذا الكلمة وحدة القياس: PDF يخزّن السطر العربي بصرياً (يمين→يسار) و
    التصميم يقسّمه إلى عدة مقاطع TJ. عكس الكلمة الواحدة يعيدها صحيحةً
    («طيشرلا» → «الشريط») بينما عكس السطر كله كان سيقلب اللاتين والأرقام
    المرافقة. المطابقة النصية الكاملة تبقى للّاتيني عبر القاعدة 1.
    """
    found: set[str] = set()
    for word in arabic_normalize(text).split():
        word = word.strip(_EDGE_PUNCT + ":")
        if re.fullmatch(f"[{_AR_RANGE}]+", word):
            found.add(word)
            found.add(word[::-1])
    return found


def word_letter_sets(text: str) -> set[frozenset[str]]:
    """
    لكل كلمة عربية: مجموعة حروفها (بلا تكرار). مناعة ضد ترتيب الحروف
    وداخل الكلمة الواحدة، ومضادة للأخطاء الشائعة: الحرف المكرر لا يغيّر
    المجموعة، لذلك «بياناجلا» (تشفير التصميم لـ «الجانبي») تطابق
    {ا,ل,ج,ا,ن,ب,ي}. لا تُستخدم للكلمات القصيرة (<4) لخطر الجناس.
    """
    found: set[frozenset[str]] = set()
    for word in arabic_normalize(text).split():
        word = word.strip(_EDGE_PUNCT + ":")
        if len(word) >= 4 and re.fullmatch(f"[{_AR_RANGE}]+", word):
            found.add(frozenset(word))
    return found


def find_quote(pages_text: list[str], needles: Iterable[str]) -> tuple[int, str] | None:
    """
    أول صفحة تحتوي إحدى العبارات، مع العبارة التي طابقت (دليل السطر).

    ثلاث قواعد معلنة، لا رابعة:
      1. مطابقة حرفية بعد توحيد خفيف (اللاتين، الأرقام، والعبارات غير المقلوبة).
      2. كل **كلمة** عربية في العبارة موجودة في الصفحة بأي اتجاه (word_set).
      3. لكل كلمة طويلة (≥4) في العبارة كلمة في الصفحة بمجموعة الحروف نفسها
         (word_letter_sets) — لأن التصميم قد يكرّر حرفاً داخل الكلمة عند
         المزاوجة الخطية (ligature). لا تُقبل العبارة إلا بتحقق **كل** كلماتها؛
         كلمة واحدة ناقصة تُبقي السطر «غير متحقَّق».
    """
    for idx, page in enumerate(pages_text, start=1):
        flat = normalize_for_match(page)
        words = word_set(page) if re.search(f"[{_AR_RANGE}]", page) else set()
        letters = word_letter_sets(page) if words else set()
        for needle in needles:
            norm = normalize_for_match(needle).strip(_EDGE_PUNCT)
            if not norm:
                continue
            if norm in flat:
                return idx, needle
            if not (words and re.fullmatch(f"[{_AR_RANGE} ]+", norm)):
                continue
            parts = [w for w in norm.split() if w]
            if all(p in words for p in parts):
                return idx, needle
            if all(
                p in words
                if len(p) < 4
                else (p in words or frozenset(p) in letters)
                for p in parts
            ):
                return idx, needle
    return None


# 5. جرد المكوّنات — كل سطر بدليله الحرفي
# ---------------------------------------------------------------------------

SENT_LABELS: dict[str, str] = {
    "logo": "شعار Manus",
    "search": "زر البحث",
    "sidebar-toggle": "زر تبديل الشريط الجانبي",
    "new-task": "زر مهمة جديدة",
    "library": "زر المكتبة",
    "my-manus": "قسم My Manus",
    "plugins-skills": "زر Plugins & Skills",
    "automations": "زر Automations",
    "computers": "زر Computers",
    "explore": "قسم Explore",
    "websites": "زر Websites",
    "slides": "زر Slides",
    "video": "زر Video",
    "projects": "قسم Projects",
    "new-project": "زر مشروع جديد",
    "tasks": "قسم Tasks",
    "task-list": "قائمة المهام",
    "active-task": "عنصر مهمة محددة",
    "user-name": "اسم المستخدم",
    "account": "زر الحساب",
    "notifications": "زر الإشعارات",
    "version-select": "محدد إصدار Manus",
    "tools": "زر الأدوات",
    "share": "زر المشاركة",
    "reports": "زر التقارير",
    "add-tool": "زر إضافة أداة",
    "options": "زر الخيارات",
    "computer-tab": "تبويب الكمبيوتر",
    "new-tab": "زر تبويب جديد",
    "conversation": "مساحة المحادثة",
    "user-bubble": "فقاعة رسالة المستخدم",
    "manus-bubble": "فقاعة رد Manus",
    "lite-badge": "شارة Lite",
    "quote": "زر اقتباس",
    "copy": "زر نسخ",
    "quote-new-task": "زر اقتباس في مهمة جديدة",
    "ask-side-chat": "زر السؤال في المحادثة الجانبية",
    "retry": "زر إعادة المحاولة",
    "manus-more": "زر المزيد لرد Manus",
    "rate": "زر تقييم الرد",
    "composer": "حقل كتابة الرسالة",
    "attach": "زر إضافة مرفق",
    "cloud": "زر Cloud",
    "mic": "زر الميكروفون",
    "send": "زر إرسال",
    "disclaimer": "تنبيه مراجعة الإجابة",
    "screen": "مساحة عرض الكمبيوتر",
    "fullscreen": "زر ملء الشاشة",
    "split": "زر تقسيم العرض",
    "play": "زر تشغيل",
    "progress": "شريط تقدم التشغيل",
    "live": "مؤشر Live",
    "done": "حالة اكتمال المهمة",
    "account-status": "مؤشر حالة الحساب",
    "workspace-title": "عنوان مساحة العمل",
    "workspace-caret": "سهم قائمة مساحة العمل",
    "back": "زر التنقل للخلف",
    "forward": "زر التنقل للأمام",
    "reload": "زر تحديث الصفحة",
    "address-bar": "شريط العنوان",
    "bookmark": "زر المفضلة",
    "browser-menu": "قائمة المتصفح",
    "minimize": "زر تصغير النافذة",
    "maximize": "زر تكبير النافذة",
    "close": "زر إغلاق النافذة",
    "tabstrip": "شريط علامات التبويب",
    "manus-icon": "أيقونة Manus",
    "page-title": "عنوان الصفحة",
    "scrollbar": "شريط التمرير الجانبي",
    "group-title": "عنوان مجموعة العناصر",
    "active-highlight": "تمييز المهمة النشطة",
    "timestamp": "طابع وقت الرد",
    "work-time": "مؤشر وقت إنجاز المهمة",
    "new-badge": "شارة «جديد»",
    "weather-icon": "أيقونة الطقس",
    "weather-card": "بطاقة الطقس",
    "taskbar": "شريط المهام",
    "os-search": "مربع بحث النظام",
    "app-launcher": "مشغل التطبيقات",
    "desktop-icon": "أيقونة سطح المكتب",
    "network": "مؤشر شبكة الاتصال",
    "volume": "مؤشر الصوت",
    "power": "مؤشر الطاقة",
    "clock": "ساعة النظام",
    "date": "تاريخ النظام",
}

# (معرّف، صفحة متوقعة، عبارات مطابقة، إلزامي؟)
COMPONENT_RULES: list[tuple[str, int, tuple[str, ...], bool]] = [
    ("page-title", 1, ("جولة في واجهة",), True),
    ("conversation", 2, ("مساحة المحادثة",), True),
    ("screen", 2, ("لوحة الكمبيوتر",), True),
    ("sidebar-toggle", 3, ("الشريط الجانبي",), True),
    ("new-task", 3, ("New task",), True),
    ("library", 3, ("Library",), True),
    ("my-manus", 3, ("My Manus",), True),
    ("plugins-skills", 3, ("Plugins & Skills",), True),
    ("automations", 3, ("Automations",), True),
    ("computers", 3, ("Computers",), True),
    ("explore", 3, ("Explore",), True),
    ("websites", 3, ("Websites",), True),
    ("slides", 3, ("Slides",), True),
    ("video", 3, ("Video",), True),
    ("new-badge", 3, ("New",), True),
    ("projects", 3, ("Projects",), True),
    ("new-project", 3, ("New project",), True),
    ("tasks", 3, ("Tasks",), True),
    ("active-task", 3, ("نشطة",), True),
    ("account", 3, ("الحساب",), True),
    ("notifications", 3, ("الإشعارات",), True),
    ("weather-card", 3, ("الطقس",), True),
    ("workspace-title", 4, ("Manus 2.0 Lite",), True),
    ("workspace-caret", 4, ("منسدلة",), True),
    ("tools", 4, ("أدوات",), True),
    ("share", 4, ("المشاركة",), True),
    ("reports", 4, ("التقارير",), True),
    ("add-tool", 4, ("إضافة",), True),
    ("options", 4, ("المزيد",), True),
    ("user-bubble", 4, ("رسالة المستخدم",), True),
    ("manus-bubble", 4, ("رد Manus",), True),
    ("lite-badge", 4, ("Lite",), True),
    ("quote", 4, ("Quote",), True),
    ("ask-side-chat", 4, ("side chat",), True),
    ("copy", 4, ("نسخ",), True),
    ("retry", 4, ("إعادة محاولة",), True),
    ("rate", 4, ("النجوم",), True),
    ("composer", 5, ("حقل إدخال",), True),
    ("attach", 5, ("مرفق",), True),
    ("cloud", 5, ("Cloud",), True),
    ("mic", 5, ("الميكروفون",), True),
    ("send", 5, ("الإرسال",), True),
    ("disclaimer", 5, ("التحقق",), True),
    ("computer-tab", 6, ("computer",), True),
    ("new-tab", 6, ("تبويب",), True),
    ("fullscreen", 6, ("توسيع",), True),
    ("split", 6, ("تخطيط",), True),
    ("screen", 6, ("مساحة عرض",), True),
    ("play", 6, ("تشغيل",), True),
    ("progress", 6, ("شريط تقدم",), True),
    ("live", 6, ("Live",), True),
    ("done", 6, ("اكتملت",), True),
    ("tabstrip", 7, ("علامات تبويب",), True),
    ("address-bar", 7, ("شريط عنوان",), True),
    ("back", 7, ("رجوع",), True),
    ("forward", 7, ("تقدم",), True),
    ("reload", 7, ("تحديث",), True),
    ("bookmark", 7, ("مفضلة",), True),
    ("browser-menu", 7, ("أدوات المتصفح",), True),
    ("minimize", 7, ("تصغير",), True),
    ("maximize", 7, ("تكبير",), True),
    ("close", 7, ("إغلاق",), True),
    ("weather-icon", 7, ("الطقس",), False),
    ("app-launcher", 7, ("زر البدء",), True),
    ("os-search", 7, ("مربع البحث",), True),
    ("network", 7, ("الاتصال",), True),
    ("volume", 7, ("الصوت",), True),
    ("power", 7, ("الطاقة",), True),
    ("clock", 7, ("الوقت",), False),
    ("date", 7, ("التاريخ",), False),
]


def build_inventory(pages_text: list[str]) -> list[dict[str, object]]:
    rows: list[dict[str, object]] = []
    for comp_id, expected_page, needles, required in COMPONENT_RULES:
        hit = find_quote(pages_text, needles)
        rows.append(
            {
                "id": comp_id,
                "label": SENT_LABELS.get(comp_id, comp_id),
                "expected_page": expected_page,
                "found_page": hit[0] if hit else None,
                "evidence": hit[1] if hit else None,
                "status": "described" if hit else ("missing" if required else "not-named"),
                "required": required,
            }
        )
    return rows


def match_sent_labels(pages_text: list[str]) -> dict[str, list[dict[str, object]]]:
    """
    يطابق التسميات الوصفية المرسلة حرفياً مع المستند. الوصف يحوّل «زر X»
    إلى «X» في المستند، فتُجرَّب التسمية كاملة وجذرها بعد إسقاط كلمة النوع.
    ما لا يُطابق يُعلَن `unverified` ولا يُحسب متحقَّقاً.
    """
    verified: list[dict[str, object]] = []
    unverified: list[dict[str, object]] = []
    prefix = re.compile(
        r"^(قسم|زر|شريط|مؤشر|حالة|عنصر|تمييز|سهم|عنوان|مربع|مشغل|أيقونة|بطاقة|قائمة|اسم|ساعة|تاريخ)\s+"
    )
    for comp_id, label in SENT_LABELS.items():
        core = prefix.sub("", label).strip("«»؟ ")
        hit = find_quote(pages_text, (label, core))
        entry = {"id": comp_id, "label": label, "page": hit[0] if hit else None}
        (verified if hit else unverified).append(entry)
    return {"verified": verified, "unverified": unverified}


# ---------------------------------------------------------------------------
# 6. حارس حدود النقل
# ---------------------------------------------------------------------------

# ما يستوجب الرفض: نص منقول حرفياً من لقطة شاشة طرف ثالث (ليس وصفاً)،
# أو صور واجهة مضمّنة. هذه ليست مادة فكرية لنا أصلاً.
REFUSE_TOKENS: dict[str, tuple[str, set[str]]] = {
    "browser_chrome_strings": (
        "نصوص كروم المتصفح الحرفية من لقطة طرف ثالث لا تُنقل.",
        {
            "show tab search",
            "reload this page",
            "back to this page",
            "show the downloads",
            "this page is trying to",
            "allow notifications",
        },
    ),
    "os_ui_strings": (
        "نصوص إعدادات نظام التشغيل الحرفية من لقطة طرف ثالث لا تُنقل.",
        {
            "system tray",
            "task view",
            "notification center",
            "quick settings",
            "safely remove hardware",
            "type here to search",
        },
    ),
    "verbatim_long_quote": (
        "اقتباس طويل حرفي من رد واجهة طرف ثالث لا يُنقل؛ التوصيف الوظيفي يكفي.",
        {
            "2000 components",
            "anything you want",
            "i've set up everything",
            "thought for a few seconds",
        },
    ),
}

# ما يُسجَّل تحذيراً فقط: تسميات قصيرة/أسماء عامة تُذكر بالإحالة ولا تُعاد
# كتابتها في صفحة الموقع. القائمة معلنة صراحةً، لا مفترضة.
ADVISORY_TOKENS: tuple[str, ...] = (
    "manus",
    "my browser",
    "manus's computer",
    "manus 2.0 lite",
    "my manus",
    "plugins & skills",
)


def audit_transfer_scope(pages_text: list[str], image_count: int) -> dict[str, object]:
    blocking: list[dict[str, str]] = []
    for group, (reason, tokens) in REFUSE_TOKENS.items():
        for token in tokens:
            page, quote = find_quote(pages_text, (token,)) or (None, None)
            if page is not None:
                blocking.append(
                    {"group": group, "reason": reason, "token": quote or token, "page": str(page)}
                )
    if image_count > 0:
        blocking.append(
            {
                "group": "embedded_images",
                "reason": "ملف التصميم يحمل صوراً مضمّنة؛ لا تُنسخ إلى المستودع.",
                "token": f"{image_count} xobject(s)",
                "page": "all",
            }
        )
    # يُسجَّل أطول تسمية عامة تطابق فعلاً، لا كل من احتواها، حتى لا يبدو
    # «Manus 2.0 Lite» ثلاثة بنود منفصلة.
    advisories: list[dict[str, str]] = []
    for token in ADVISORY_TOKENS:
        page, _ = find_quote(pages_text, (token,)) or (None, None)
        if page is None:
            continue
        if any(
            token != other and token in other and find_quote(pages_text, (other,))
            for other in ADVISORY_TOKENS
        ):
            continue
        advisories.append(
            {
                "token": token,
                "page": str(page),
                "found": "yes",
                "rule": "يُذكر بالإحالة فقط؛ لا يُعاد كتابته في صفحة الموقع.",
            }
        )
    return {
        "verdict": "refuse" if blocking else "allow",
        "blocking": blocking,
        "advisories": advisories,
        "scope": (
            "الكشف يغطي مجموعات توكيد معلنة (نص كروم المتصفح، نصوص OS، اقتباسات طويلة، "
            "صور مضمّنة). غيابها يثبت أن هذا المستند لا يُعيد إنتاجها، ولا يثبت أن اللقطة "
            "نفسها حرة الاستخدام."
        ),
    }


# ---------------------------------------------------------------------------
# 7. التقرير
# ---------------------------------------------------------------------------

PAGE_KINDS: tuple[tuple[str, str], ...] = (
    ("cover", "غلاف"),
    ("layout", "مخطط الشاشة"),
    ("sidebar", "الشريط الجانبي"),
    ("conversation", "المحادثة"),
    ("composer", "حقل الرسالة"),
    ("computer", "لوحة الكمبيوتر"),
    ("limits", "إطار المتصفح وحدود الوصف"),
)


def analyze(pdf_path: str | Path) -> dict[str, object]:
    data = Path(pdf_path).read_bytes()
    objects = parse_pdf_objects(data)
    pages = pdf_pages(objects)
    pages_text: list[str] = []
    page_rows: list[dict[str, object]] = []
    total_images = 0
    for index, page_num in enumerate(pages):
        runs = page_runs(objects, page_num)
        text = " ".join(str(r["text"]) for r in runs)
        pages_text.append(text)
        space = page_space(objects, page_num)
        images = page_images(objects, page_num)
        total_images += images
        heading_run = max(runs, key=lambda r: float(r["size"])) if runs else None
        heading = logical_heading(str(heading_run["text"])) if heading_run else ""
        kind_id = PAGE_KINDS[index][0] if index < len(PAGE_KINDS) else "appendix"
        page_rows.append(
            {
                "index": index + 1,
                "pdf_object": page_num,
                "kind": kind_id,
                "heading": heading,
                "chars": int(space["chars"]),
                "runs": int(space["runs"]),
                "draw_ops": int(space["draw_ops"]),
                "links": int(space["links"]),
                "images": images,
                "max_font_size": round(float(space["max_font_size"]), 1),
            }
        )

    inventory = build_inventory(pages_text)
    labels = match_sent_labels(pages_text)
    scope = audit_transfer_scope(pages_text, total_images)
    # «المستند كما هو»: الصفحة الأغنى نصاً وتخطيطاً، بقاعدة واحدة متطابقة
    # مع `pickDocumentPage` في src/lib/manusDoc.ts (اختُبرت الثنائية).
    spaces = [row for row in page_rows]
    document_page = max(
        range(len(spaces)), key=lambda i: int(spaces[i]["chars"]) + 2 * int(spaces[i]["draw_ops"])
    )

    return {
        "source": "tools/manus_pdf_inventory.py",
        "pages": page_rows,
        "inventory": inventory,
        "inventory_described": sum(1 for r in inventory if r["status"] == "described"),
        "labels": labels,
        "labels_total": len(SENT_LABELS),
        "scope_audit": scope,
        "document_page": document_page + 1,
        "document_page_score": int(spaces[document_page]["chars"])
        + 2 * int(spaces[document_page]["draw_ops"]),
        "totals": {
            "pages": len(page_rows),
            "chars": sum(int(r["chars"]) for r in page_rows),
            "images": total_images,
        },
    }


def render_report(report: dict[str, object]) -> str:
    lines = [
        f"الصفحات: {report['totals']['pages']}  ·  محارف: {report['totals']['chars']}  ·  صور: {report['totals']['images']}",
        "",
    ]
    for page in report["pages"]:
        lines.append(
            f"ص {page['index']} [{page['kind']}] «{page['heading']}» — "
            f"محارف={page['chars']} رسم={page['draw_ops']} روابط={page['links']}"
        )
    lines.append("")
    lines.append(
        f"جرد المكوّنات: {report['inventory_described']}/{len(report['inventory'])} له دليل نصي"
    )
    for row in report["inventory"]:
        if row["status"] == "described":
            lines.append(f"  ✓ {row['label']}  (ص {row['found_page']}: {row['evidence']!r})")
    for row in report["inventory"]:
        if row["status"] != "described":
            mark = "✗" if row["required"] else "·"
            lines.append(f"  {mark} {row['label']} — لا مطابق حرفي (سطر {'إلزامي' if row['required'] else 'اختياري'})")
    labels = report["labels"]
    lines.append(
        f"تسميات: {len(labels['verified'])}/{report['labels_total']} مطابق حرفي؛ "
        f"{len(labels['unverified'])} وصفية تُعرض غير متحقَّقة."
    )
    audit = report["scope_audit"]
    lines.append(f"حارس النقل: {audit['verdict']}")
    for hit in audit["blocking"]:
        lines.append(f"  ⛔ {hit['group']}: {hit['token']} (ص {hit['page']}) — {hit['reason']}")
    for note in audit["advisories"]:
        if note["found"] == "yes":
            lines.append(f"  ⚠ تسمية عامة «{note['token']}» (ص {note['page']}) — {note['rule']}")
    lines.append(
        f"«المستند كما هو»: ص {report['document_page']} (درجة {report['document_page_score']})"
    )
    return "\n".join(lines)


def self_test() -> int:
    """فحص ذاتي بلا ملف: فكّ ترميز عربي من خريطة ToUnicode مصنوعة يدوياً."""
    cmap_stream = (
        b"beginbfchar\n<01> <0645>\n<02> <0631>\nendbfchar\n"
        b"beginbfrange\n<10> <11> <0627>\nendbfrange\n"
    )
    cmap = _cmap_from_stream(cmap_stream)
    if decode_tj("0102", cmap) != "مر":
        print("FAIL: bfchar decode")
        return 1
    if decode_tj("1011", cmap) != "اب":
        print("FAIL: bfrange decode")
        return 1
    objs: dict[int, tuple[str, bytes | None]] = {1: ("<</Type/Pages /Kids[] /Count 0>>", None)}
    try:
        pdf_pages(objs)
    except PdfParseError:
        print("decoded 0102 -> 'مر' · 1011 -> 'اب' · empty page tree rejected (PASS)")
        return 0
    print("FAIL: empty page tree accepted")
    return 1


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="جرد ومراجعة نقل لمستند «جولة Manus» المرفق.")
    parser.add_argument("--pdf", help="مسار ملف PDF المرفق")
    parser.add_argument("--json", action="store_true", help="إخراج JSON للاستهلاك البرمجي")
    parser.add_argument("--out", help="كتابة JSON إلى مسار (لا يطبع النص الكامل)")
    parser.add_argument("--self-test", action="store_true", help="فحص ذاتي بلا ملف")
    args = parser.parse_args(argv)

    if args.self_test:
        return self_test()
    if not args.pdf:
        parser.error("--pdf مطلوب (أو --self-test)")

    try:
        report = analyze(args.pdf)
    except (PdfParseError, OSError) as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        return 2

    # بوابة صدق: صفحات بلا نص مستخرج لا تُمرَّر بصمت كأنها قُرئت.
    empty = [p["index"] for p in report["pages"] if int(p["chars"]) == 0]
    if empty:
        print(f"FAIL: صفحات بلا نص مستخرج: {empty}", file=sys.stderr)
        return 3

    if args.out:
        Path(args.out).write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"wrote {args.out}")
    elif args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(render_report(report))
    return 0 if report["scope_audit"]["verdict"] == "allow" else 4


if __name__ == "__main__":
    raise SystemExit(main())
