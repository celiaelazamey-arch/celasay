#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""arabic_lexicon.py — مرآة بايثون لمعجم النوايا في ``src/lib/cells/lexicon.ts``:
اللهجات بيانات خالصة (قواميس)، تُحمَّل من JSON/D1/KV وتُمرَّر لمصنع كاشف النية.
حزمتا الخليج والشام مسودّتان — لم تُراجعا من ناطقين بعد، فعاملهما كمسودات.
"""

from __future__ import annotations

MSA = {
    "id": "msa",
    "greeting": ["مرحبا", "اهلا", "السلام عليكم", "صباح الخير", "مساء الخير", "هلا", "hello", "hi"],
    "intents": {
        "deploy": ["انشر", "نشر", "ارفع", "حط", "deploy", "publish"],
        "fix": ["خطا", "خلل", "عطل", "معطل", "مشكله", "اصلح", "واقع", "error", "bug", "crash"],
        "review": ["راجع", "مراجعه", "افحص", "فحص", "تحقق", "بص", "review"],
        "translate": ["ترجم", "ترجمه", "translate"],
        "summarize": ["لخص", "تلخيص", "ملخص", "اختصر", "summarize"],
        "explain": ["اشرح", "شرح", "وضح", "لماذا", "كيف", "ما هو", "explain"],
        "build": ["انشئ", "اصنع", "اكتب", "اريد", "محتاج", "ولد", "create", "build", "make", "write", "generate"],
    },
}

EGYPTIAN = {
    "id": "egyptian",
    "greeting": ["ازيك", "هاي"],
    "intents": {
        "deploy": ["ديبلوي", "اطلق"],
        "fix": ["غلط", "ايرور", "باج", "بايظ", "مش شغال", "مش بيشتغل", "مش بتشتغل", "صلح", "كراش",
                "بتفتح فاضية", "مش بيتحمل"],
        "explain": ["فهمني", "يعني ايه", "ليه", "ازاي", "ايه هو"],
        "build": ["ابني", "اعمل", "انشي", "عايز", "عاوز"],
    },
}

# Starter packs. NOT validated by native speakers yet — treat as drafts.
GULF = {
    "id": "gulf",
    "greeting": ["هلا والله", "شلونك"],
    "intents": {
        "fix": ["خربان", "ما يشتغل"],
        "explain": ["شلون", "ليش", "وش يعني"],
        "build": ["ابغى", "ابي", "سوي"],
    },
}

LEVANTINE = {
    "id": "levantine",
    "greeting": ["كيفك", "شو اخبارك"],
    "intents": {
        "fix": ["خربان", "مش زابط", "ما زبط"],
        "explain": ["شو يعني", "ليش"],
        "build": ["بدي", "اعملي"],
    },
}

DEFAULT_PACKS = [MSA, EGYPTIAN]
ALL_PACKS = [MSA, EGYPTIAN, GULF, LEVANTINE]
