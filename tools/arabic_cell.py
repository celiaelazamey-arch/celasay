#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""arabic_cell.py — مرآة بايثون للخلية الذرية في ``src/lib/cells/cell.ts``
وسطح أدوات MCP في ``src/lib/cells/mcp.ts`` (بلا أي SDK): نفس العمليات، نفس
التحقق من المدخلات، نفس رسائل الخطأ الصادقة.
"""

from __future__ import annotations

import json

from arabic_normalizer import normalize_arabic, search_key
from arabic_suite import detect_intent, extract_amount, parse_spoken_number, rank

VERSION = "0.2.0"
CELL_ID = "arabic-normalizer"

_TEXT_OPS = {
    "normalize": lambda req: normalize_arabic(req["text"]),
    "searchKey": lambda req: search_key(req["text"]),
    "intent": lambda req: detect_intent(req["text"]),
    "number": lambda req: parse_spoken_number(req["text"]),
    "amount": lambda req: extract_amount(req["text"]),
}


def arabic_cell_run(req: dict) -> dict:
    """Atomic cell dispatch: {"op": ..., ...} → {"op": ..., "value": ...}."""
    op = req.get("op")
    if op == "rank":
        return {"op": op, "value": rank(req["items"], req["query"])}
    handler = _TEXT_OPS.get(op)  # type: ignore[arg-type]
    if handler is None:
        raise ValueError(f"unknown op: {op}")
    return {"op": op, "value": handler(req)}


def arabic_cell_health() -> dict:
    ok = normalize_arabic("أحمد") == "احمد" and detect_intent("اهلا")["intent"] == "greeting"
    return {"ok": ok} if ok else {"ok": ok, "detail": "self-check failed"}


# ------------------------------------------------------------ MCP surface
_ANN = {"readOnlyHint": True, "idempotentHint": True, "openWorldHint": False}


def _text_in(description: str) -> dict:
    return {
        "type": "object",
        "properties": {"text": {"type": "string", "description": description}},
        "required": ["text"],
    }


SERVER_INFO = {"name": "arabic-normalizer", "version": VERSION}

TOOLS: list[dict] = [
    {"name": "arabic_normalize", "description": "Normalize Arabic text for matching (hamza, taa marbuta, diacritics, digits).", "inputSchema": _text_in("Arabic text"), "annotations": _ANN},
    {"name": "arabic_intent", "description": "Rule-based intent from MSA/Egyptian text: build, fix, explain, deploy, review, translate, summarize, greeting, unknown.", "inputSchema": _text_in("User message"), "annotations": _ANN},
    {"name": "arabic_number", "description": "Spoken number to numeric: 'ميتين وخمسين' → 250.", "inputSchema": _text_in("Spoken number"), "annotations": _ANN},
    {"name": "arabic_amount", "description": "First money amount in free text (digits or spoken + currency word).", "inputSchema": _text_in("Free text"), "annotations": _ANN},
    {"name": "arabic_rank", "description": "Rank items by Arabic-aware relevance to a query.",
     "inputSchema": {"type": "object", "properties": {"items": {"type": "array", "items": {"type": "string"}}, "query": {"type": "string"}}, "required": ["items", "query"]}, "annotations": _ANN},
]

_OPS = {
    "arabic_normalize": "normalize",
    "arabic_intent": "intent",
    "arabic_number": "number",
    "arabic_amount": "amount",
}


def _fail(message: str) -> dict:
    return {"content": [{"type": "text", "text": message}], "isError": True}


def call_tool(name: str, args: dict) -> dict:
    """MCP-shaped dispatch (no SDK dependency), mirroring mcp.ts callTool."""
    if name == "arabic_rank":
        items, query = args.get("items"), args.get("query")
        if (
            not isinstance(items, list)
            or not all(isinstance(item, str) for item in items)
            or not isinstance(query, str)
        ):
            return _fail("invalid arguments: items:string[], query:string")
        req = {"op": "rank", "items": items, "query": query}
    else:
        op = _OPS.get(name)
        if op is None:
            return _fail(f"unknown tool: {name}")
        if not isinstance(args.get("text"), str):
            return _fail("invalid arguments: text:string")
        req = {"op": op, "text": args["text"]}
    result = arabic_cell_run(req)
    return {"content": [{"type": "text", "text": json.dumps(result["value"], ensure_ascii=False)}]}
