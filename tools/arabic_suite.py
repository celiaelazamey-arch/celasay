#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""arabic_suite.py — مرآة بايثون (المكتبة القياسية فقط) لجناح العربية v0.2.0 في
``src/lib/cells/`` (stem.ts + search.ts + intent.ts + numbers.ts): نفس
القواعد، نفس الحالات الذهبية في tests/test_arabic_suite.py و
tests/test_arabic_golden.py، فلا تنحرف النسختان عن بعضهما بصمت.
"""

from __future__ import annotations

import re

from arabic_lexicon import DEFAULT_PACKS
from arabic_normalizer import normalize_arabic, search_key

# ---------------------------------------------------------------- stem
# Light stemmer (rules-only). Noisy by design: use for RECALL, never display.
_PREFIX_LONG = ["وبال", "وكال", "وفال", "ولل", "وال", "بال", "كال", "فال", "لل", "ال"]
_PREFIX_ONE = ["و", "ب", "ل", "ف", "ك"]
_SUFFIX = ["ات", "ان", "ون", "ين", "ها", "هم", "هن", "كم", "نا", "يه", "ه", "ي", "ك"]
_ARABIC_ONLY = re.compile(r"^[\u0600-\u06FF]+$")
_TOKENS = re.compile(r"[^\W_]+", re.UNICODE)  # ~ [^\p{L}\p{N}]+ split


def tokenize(text: str) -> list[str]:
    return _TOKENS.findall(normalize_arabic(text).lower())


def stem(token: str) -> str:
    w = token
    if not _ARABIC_ONLY.match(w):
        return w  # leave Latin/digits untouched
    for prefix in _PREFIX_LONG:
        if w.startswith(prefix) and len(w) - len(prefix) >= 3:
            w = w[len(prefix) :]
            break
    if w == token:
        for prefix in _PREFIX_ONE:
            if w.startswith(prefix) and len(w) - len(prefix) >= 4:
                w = w[len(prefix) :]
                break
    for suffix in _SUFFIX:
        if w.endswith(suffix) and len(w) - len(suffix) >= 3:
            w = w[: -len(suffix)]
            break
    return w


def stems(text: str) -> list[str]:
    return [stem(token) for token in tokenize(text)]


# ---------------------------------------------------------------- search
def rank(items: list[str], query: str) -> list[dict]:
    """Dual-index ranking: raw-normalized substring (3+) > all stems (2) >
    partial stems (<1). Returns [{"index": int, "score": float}, ...]."""
    q = search_key(query)
    if not q:
        return [{"index": index, "score": 0} for index in range(len(items))]
    q_stems = stems(query)
    hits: list[dict] = []
    for index, item in enumerate(items):
        n = search_key(item)
        score = 0.0
        if q in n:
            score = 3.5 if n.startswith(q) else 3
        elif q_stems:
            item_stems = set(stems(item))
            matched = sum(1 for s in q_stems if s in item_stems)
            score = 2 if matched == len(q_stems) else matched / len(q_stems)
        if score > 0:
            hits.append({"index": index, "score": score})
    return sorted(hits, key=lambda hit: (-hit["score"], hit["index"]))


# ---------------------------------------------------------------- intent
def _n(text: str) -> str:
    return normalize_arabic(text).lower()


# ترتيب الأولوية — مطابق لـ src/lib/cells/intent.ts. أي فرق بينهما يفشل
# tests/test_l3_fixtures.py بالحالة بالاسم.
_VERB_FIRST = ["translate", "summarize", "review", "explain"]
_HISTORICAL = ["deploy", "fix", "review", "translate", "summarize", "explain", "build"]

# أفعال الطلب فقط. أدوات الاستفهام (كيف/ازاي/ليه) ليست أفعال طلب، وتبقى في
# المسار التاريخي كما كانت.
_REQUEST_VERBS = {
    _n(w)
    for w in [
        "اشرح", "شرح", "وضح", "فهمني", "فسر",
        "لخص", "تلخيص", "ملخص", "اختصر",
        "راجع", "مراجعه", "افحص", "فحص", "تحقق",
        "ترجم", "ترجمه",
        "explain", "summarize", "review", "translate",
    ]
}

_NEGATORS = {"مش", "ما", "لا", "مت", "غير", "بلا", "not", "dont", "don't", "never", "no"}
_NEGATED_DESIRE = {"عايز", "عاوز", "محتاج", "محتاجه", "قادر", "طايق", "عندي وقت"}
_CLOSURE = ["اتحل", "انحل", "خلص", "تم", "اتعمل", "اتصلح", "بقى شغال", "شغال بعد"]
_FILLERS = {"ده", "دي", "دا", "بس", "كمان", "كده", "اصلا", "خالص"}
_WINDOW = 3


def _words(n: str) -> list[str]:
    return [w for w in n.split(" ") if w]


def _keyword_rx(keyword: str) -> re.Pattern[str]:
    return re.compile(r"(^|\s)(و|ف)?(ال)?" + re.escape(_n(keyword)) + r"(\s|$)")


def _position_of(n: str, keyword: str) -> int:
    """موضع الكلمة مع بادئات (و/ف) و(ال) التي تسمح بها الأنماط."""
    k = _n(keyword)
    for index, word in enumerate(_words(n)):
        s = word
        if s[:1] in ("و", "ف") and len(s) > 1:
            s = s[1:]
        if s.startswith("ال") and len(s) > 2:
            s = s[2:]
        if s == k:
            return index
    return -1


def _voided_by(n: str, keyword: str, at: int) -> str | None:
    w = _words(n)
    k = _n(keyword)

    word_at = w[at] if at < len(w) else ""
    if word_at.startswith("مت") and word_at.endswith("ش"):
        return "negation"

    prev = w[at - 1] if at > 0 else ""
    if prev in _NEGATORS:
        return "negation"

    # النفي يلتصق بأقرب محمول، لا بأي كلمة في النافذة:
    # «الملف ده مش بيتحمل» ⇒ حشو فقط بينهما ⇒ نفي.
    # «مش عارف ليه بيقفل» ⇒ `عارف` بينهما ⇒ النفي يخصّه والطلب في `ليه` قائم.
    for j in range(max(0, at - _WINDOW), at):
        if w[j] in _NEGATORS and all(word in _FILLERS for word in w[j + 1 : at]):
            return "negation"

    window = w[max(0, at - _WINDOW) : at]
    for index, word in enumerate(window):
        if word in _NEGATED_DESIRE and index > 0 and window[index - 1] in _NEGATORS:
            return "negation"

    nearby = " ".join(w[max(0, at - _WINDOW) : min(len(w), at + _WINDOW + 1)])
    if any(_n(c) in nearby for c in _CLOSURE) and k not in _REQUEST_VERBS:
        return "closure"

    return None


def create_intent_detector(packs: list[dict]):
    """Build a detector from lexicon packs (see arabic_lexicon.py).

    مساران: أفعال الطلب أولاً، ثم المعجم كاملاً بالترتيب التاريخي. الخلط بينهما
    يُطفئ `ازاي`/`كيف` من المسار الثاني أيضاً، فيتحول «ازاي اعمل زرار» إلى build.
    """

    def items_for(intent: str, only_verbs: bool) -> list[tuple[str, str, re.Pattern[str]]]:
        return [
            (keyword, pack["id"], _keyword_rx(keyword))
            for pack in packs
            for keyword in pack["intents"].get(intent, [])
            if (not only_verbs) or _n(keyword) in _REQUEST_VERBS
        ]

    verb_pass = [(intent, items_for(intent, True)) for intent in _VERB_FIRST]
    full_pass = [(intent, items_for(intent, False)) for intent in _HISTORICAL]
    greet = [
        (keyword, pack["id"], _keyword_rx(keyword))
        for pack in packs
        for keyword in pack["greeting"]
    ]

    def try_pass(n: str, rules: list) -> dict | None:
        for intent, items in rules:
            for keyword, pack_id, pattern in items:
                if not pattern.search(n):
                    continue
                at = _position_of(n, keyword)
                voided = _voided_by(n, keyword, at) if at >= 0 else None
                if voided:
                    return {"intent": "unknown", "matched": None, "pack": None, "voided": voided}
                return {"intent": intent, "matched": keyword, "pack": pack_id}
        return None

    def _starts_with_greeting(n: str) -> bool:
        """مطابقة **العبارة** لا الكلمة: «السلام عليكم» و«صباح الخير» تحيتان من
        كلمتين. مطابقة كل تحية على كلمة واحدة كانت تُسقطهما تماماً."""
        w = _words(n)

        def bare(word: str) -> str:
            if word[:1] in ("و", "ف"):
                word = word[1:]
            if word.startswith("ال"):
                word = word[2:]
            return word

        for keyword, _pack_id, _pattern in greet:
            g = _words(_n(keyword))
            if not g or len(g) > len(w) or len(g) > _SUMMON:
                continue
            if all(bare(w[i]) == bare(g[i]) for i in range(len(g))):
                return True
        return False

    def greeting_guard(n: str) -> str | None:
        """`greeting` لتحية قصيرة، `suppress` لتحية أطول (لا تخمين)، وإلا None."""
        if not _starts_with_greeting(n):
            return None
        return "greeting" if len(_words(n)) <= _SUMMON else "suppress"

    def detect(text: str) -> dict:
        n = _n(text)
        # سؤال المقارنة يسبق مسار الأفعال: `راجع` فيه تابع للسؤال لا رأس له.
        if any(_n(m) in n for m in _COMPARISON_MARKERS):
            return {"intent": "explain", "matched": "الفرق بين", "pack": None, "why": "comparison-question"}
        guard = greeting_guard(n)
        if guard == "greeting":
            for keyword, pack_id, pattern in greet:
                if pattern.search(n):
                    return {"intent": "greeting", "matched": keyword, "pack": pack_id}
        if guard == "suppress":
            return {"intent": "unknown", "matched": None, "pack": None}
        return (
            try_pass(n, verb_pass)
            or try_pass(n, full_pass)
            or {"intent": "unknown", "matched": None, "pack": None}
        )

    return detect


_SUMMON = 4
# مرآة COMPARISON_MARKERS في intent.ts — نفس السبب، نفس الأثر.
_COMPARISON_MARKERS = ["الفرق بين", "بين الحاجتين", "فرق بين", "قارن", "المقارنة", "مقارنه"]

detect_intent = create_intent_detector(DEFAULT_PACKS)


# ---------------------------------------------------------------- numbers
_VALUES: dict[str, float] = {
    _n(k): v
    for k, v in {
        "صفر": 0, "واحد": 1, "واحدة": 1, "اتنين": 2, "اثنين": 2, "اثنان": 2, "ثنتين": 2,
        "تلاتة": 3, "ثلاثة": 3, "تلات": 3, "ثلاث": 3, "اربعة": 4, "أربعة": 4, "اربع": 4,
        "خمسة": 5, "خمس": 5, "ستة": 6, "ست": 6, "سبعة": 7, "سبع": 7, "تمانية": 8,
        "ثمانية": 8, "تمن": 8, "ثمان": 8, "تسعة": 9, "تسع": 9, "عشرة": 10, "عشر": 10,
        "احداشر": 11, "احدعشر": 11, "حداشر": 11, "اتناشر": 12, "اثناعشر": 12,
        "تلتاشر": 13, "تلاتاشر": 13, "اربعتاشر": 14, "خمستاشر": 15, "ستاشر": 16,
        "سبعتاشر": 17, "تمنتاشر": 18, "تسعتاشر": 19,
        "عشرين": 20, "ثلاثين": 30, "تلاتين": 30, "اربعين": 40, "خمسين": 50, "ستين": 60,
        "سبعين": 70, "ثمانين": 80, "تمانين": 80, "تسعين": 90,
        "ميه": 100, "مية": 100, "مائة": 100, "مايه": 100, "ميت": 100, "ميتين": 200,
        "مئتين": 200, "مائتين": 200, "تلتمية": 300, "تلاتمية": 300, "ثلاثمائة": 300,
        "ربعمية": 400, "اربعمائة": 400, "خمسمية": 500, "خمسمائة": 500, "ستمية": 600,
        "ستمائة": 600, "سبعمية": 700, "سبعمائة": 700, "تمنمية": 800, "ثمانمية": 800,
        "ثمانمائة": 800, "تسعمية": 900, "تسعمائة": 900,
    }.items()
}
_HALVES: dict[str, float] = {_n(k): v for k, v in {"نص": 0.5, "نصف": 0.5, "ربع": 0.25}.items()}
# scale word: (multiplier, fixed count | 0)
_SCALES: dict[str, tuple[float, float]] = {
    _n(k): v
    for k, v in {
        "الف": (1000, 0), "الاف": (1000, 0), "تلاف": (1000, 0), "الفين": (1000, 2),
        "مليون": (1e6, 0), "ملايين": (1e6, 0), "مليونين": (1e6, 2),
    }.items()
}
_CURRENCY = {_n(c) for c in ["جنيه", "جنيها", "جنيهات", "جم", "ريال", "درهم", "دينار", "دولار", "يورو", "ليره"]}
_AMOUNT = re.compile(r"(\d[\d,]*(?:\.\d+)?)(?:\s+(الف|الاف|مليون|ملايين))?")


def _is_main(token: str) -> bool:
    return token in _VALUES or token in _SCALES


def _is_num(token: str) -> bool:
    return _is_main(token) or token in _HALVES


def _resolve(token: str) -> str | None:
    if _is_num(token):
        return token
    if token.startswith("و") and _is_num(token[1:]):
        return token[1:]
    return None


def _eval_run(words: list[str]) -> float:
    total = 0.0
    current = 0.0
    unit = 1.0
    for word in words:
        scale = _SCALES.get(word)
        half = _HALVES.get(word)
        if scale:
            total += (scale[1] or current or 1) * scale[0]
            current = 0.0
            unit = scale[0]
        elif half is not None:
            if unit > 1:
                total += half * unit
            else:
                current += half
        else:
            current += _VALUES[word]
            unit = 1.0
    return total + current


def parse_spoken_number(text: str) -> float | None:
    """"ميتين وخمسين" → 250 · "الف ونص" → 1500. None if any token isn't a
    number word."""
    tokens = [t for t in _n(text).split(" ") if t and t != "و"]
    words: list[str] = []
    for token in tokens:
        resolved = _resolve(token)
        if resolved is None:
            return None
        words.append(resolved)
    return _eval_run(words) if words else None


def extract_amount(text: str, require_currency: bool = True) -> float | None:
    """First amount in free text. Digits (+ الاف/مليون) win. Spoken numbers
    need a currency word right after the run (default) — avoids
    "ست البيت" → 6 and "النص" → 0.5."""
    n = _n(text)
    digit_match = _AMOUNT.search(n)
    if digit_match:
        base = float(digit_match.group(1).replace(",", ""))
        scale = _SCALES[digit_match.group(2)][0] if digit_match.group(2) else 1
        return base * scale

    tokens = [t for t in n.split(" ") if t]
    best: list[str] = []
    run: list[str] = []
    best_end = -1
    run_end = -1

    def flush() -> None:
        nonlocal best, run, best_end
        if len(run) > len(best):
            best = run
            best_end = run_end
        run = []

    for index, token in enumerate(tokens):
        resolved = "و" if token == "و" else _resolve(token)
        if resolved and resolved != "و" and (run or _is_main(resolved)):
            run.append(resolved)
            run_end = index
        elif resolved == "و" and run:
            continue  # connector
        else:
            flush()
    flush()
    if not best:
        return None
    if require_currency:
        following = tokens[best_end + 1 : best_end + 3]
        if not any(token in _CURRENCY for token in following):
            return None
    return _eval_run(best)
