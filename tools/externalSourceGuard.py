#!/usr/bin/env python3
"""بوابة سلامة الترخيص: تمنع تسرّب AGPL/أصول محظورة إلى مستودع خاص.

**الفكرة المنقولة (لا الكود):** نموذج «الترخيص مزدوج النطاق» وبوابة الفصل في
`Misakago/langcore-live2d-studio` (AGPL-3.0-only) — الكود هناك AGPL، والرسوم
CC BY-NC-ND، ومكوّنات الطرف الثالث Apache-2.0، وكل حزمة تُجبر على حقل `license`.
نُقلت **الفكرة الحوكمة** فقط: سجلّ مصادر + فحص آلي. هذا الملف تنفيذ مستقل
ببايثون والمكتبة القياسية، بلا سطر منقول، بلا شبكة، بلا اعتماد جديد.

**لماذا البوابة:** `celasay` ترخيصه `LICENSE.md` = All Rights Reserved. إدخال كود
AGPL — أو أصول CC BY-NC-ND — في `src/` أو `package.json` يُنشئ التزامات copyleft
(منها §13 لمن يتفاعل عبر الشبكة) تتعارض مع قرار المالك. «استُفيد من الفكرة»
يجب أن يبقى قابلاً للإثبات لا مجرد جملة في مستند.

**ما تفحصه:**
  1. كل مصدر تحت `watch` له إدخال كامل، بتاريخ مراجعة **غير منتهٍ**.
  2. أي ترخيص copyleft مع `codeCopied`/`assetsCopied = true` ⇒ رفض.
  3. لا وسوم AGPL/GPL داخل `src/`، ولا حزمًا محظورة في `package.json`.
  4. تُطبع بقية إشارات GitHub كـ«معلومة» لا كحكم — أمثلة API ليست مصادر متبنّاة.

**حدّ معلن:** فحص نصّي ساكن؛ لا يكتشف نسخًا مُموَّهًا، ولا يفحص تراخيص تبعيات npm
(مهمة منفصلة)، وليس استشارة قانونية. القرار النهائي للمالك.

الاستخدام: `python3 tools/externalSourceGuard.py --check`
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_REGISTER = ROOT / "docs" / "evidence" / "externalSourceRegister.json"

SELF_SLUG = "celiaelazamey-arch/celasay"
COPYLEFT_PREFIXES = ("AGPL", "GPL", "LGPL", "SSPL", "CC-BY-NC", "CC BY-NC")
RESTRICTED_LICENSE_MARKERS = ("GNU AFFERO", "AGPL-3", "SPDX-License-Identifier: AGPL", "GPL-3.0")
DENYLIST_PACKAGES = (
    "@mediapipe/tasks-vision", "mediabunny", "pinyin-pro",
    "live2d", "langcore", "koffi",
)
SLUG_RE = re.compile(r"github\.com/([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)")
TEXT_SUFFIXES = frozenset({".md", ".ts", ".tsx", ".py", ".mjs", ".json", ".yml", ".yaml"})
SCAN_DIRS = ("docs", "src", "tools", "tests")
SCAN_FILES = ("README.md", "SECURITY.md", "CONTRIBUTING.md", "CHANGELOG.md", "LICENSE.md", "package.json")


class RegisterError(ValueError):
    """السجلّ ناقص، أو منتهي الصلاحية، أو يعلن نقلًا محظورًا."""


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise RegisterError(message)


def load_register(path: Path | str = DEFAULT_REGISTER) -> dict[str, Any]:
    p = Path(path)
    _require(p.is_file(), f"register not found: {p}")
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise RegisterError(f"register is not valid JSON: {exc}") from exc
    _require(isinstance(data, dict), "register root must be an object")
    return data


def _is_copyleft(license_name: str) -> bool:
    upper = license_name.upper()
    return any(upper.startswith(prefix.upper()) for prefix in COPYLEFT_PREFIXES)


def validate_register(register: dict[str, Any], today: date | None = None) -> None:
    """الشكل + الصدق + صلاحية المراجعة. `today` قابل للحقن في الاختبارات."""
    today = today or date.today()
    _require(register.get("schema") == 1, "schema must be 1")
    _require(register.get("selfSlug") == SELF_SLUG, "selfSlug must match this repository")
    _require(isinstance(register.get("selfLicense"), str) and "All Rights Reserved" in register["selfLicense"],
             "selfLicense must state the proprietary notice")
    _require(isinstance(register.get("reviewCycleDays"), int) and register["reviewCycleDays"] > 0,
             "reviewCycleDays must be positive")

    watch = register.get("watch")
    sources = register.get("sources")
    _require(isinstance(watch, list) and bool(watch), "watch list is required")
    _require(isinstance(sources, list), "sources must be a list")

    by_id = {}
    for i, s in enumerate(sources):
        where = f"sources[{i}]"
        _require(isinstance(s, dict), f"{where} must be an object")
        for field in ("id", "url", "license", "licenseScope", "snapshot",
                       "reviewedAt", "reviewBy", "taken", "commercialUse", "risk", "notes"):
            _require(isinstance(s.get(field), str) and bool(s[field].strip()), f"{where}.{field} is required")
        _require(type(s.get("codeCopied")) is bool, f"{where}.codeCopied must be bool")
        _require(type(s.get("assetsCopied")) is bool, f"{where}.assetsCopied must be bool")
        _require(s["id"] not in by_id, f"duplicate source id: {s['id']}")
        by_id[s["id"]] = s

        # تاريخ انتهاء المراجعة: «لم نعد ننظر» لا يُقرأ «ما زال ساريًا».
        try:
            review_by = date.fromisoformat(s["reviewBy"])
            reviewed_at = date.fromisoformat(s["reviewedAt"])
        except ValueError as exc:
            raise RegisterError(f"{where}: invalid ISO date — {exc}") from exc
        _require(reviewed_at <= review_by, f"{where}: reviewedAt is after reviewBy")
        _require(review_by >= today, f"{where}: review expired on {s['reviewBy']} — إعادة مراجعة واجبة")

        if _is_copyleft(s["license"]):
            _require(not s["codeCopied"], f"{where}: copyleft source ({s['license']}) must not have code copied")
            _require(not s["assetsCopied"], f"{where}: copyleft/restricted source must not have assets copied")

    for slug in watch:
        _require(slug in by_id, f"watched source '{slug}' has no register entry")


def iter_text_files():
    """ملفات نصّية مُحدَّدة المسار — بلا `node_modules` ولا `.git` ولا شبكة."""
    for name in SCAN_FILES:
        p = ROOT / name
        if p.is_file():
            yield p
    for d in SCAN_DIRS:
        base = ROOT / d
        if not base.is_dir():
            continue
        for p in sorted(base.rglob("*")):
            if not p.is_file() or p.suffix not in TEXT_SUFFIXES:
                continue
            if any(part in {"node_modules", "__pycache__", ".git", "dist", "build"} for part in p.parts):
                continue
            yield p


def find_slugs() -> dict[str, list[str]]:
    found: dict[str, list[str]] = {}
    for p in iter_text_files():
        try:
            text = p.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        for slug in SLUG_RE.findall(text):
            clean = slug.removesuffix(".git").removesuffix("/")
            if clean == SELF_SLUG:
                continue
            found.setdefault(clean, []).append(str(p.relative_to(ROOT)))
    return found


def contamination_findings() -> list[str]:
    """يفحص `src/` و`package.json` فقط — لا يفحص هذا الملف نفسه ولا المستندات."""
    findings: list[str] = []
    src = ROOT / "src"
    if src.is_dir():
        for p in sorted(src.rglob("*")):
            if not p.is_file() or p.suffix not in {".ts", ".tsx", ".js", ".mjs"}:
                continue
            try:
                text = p.read_text(encoding="utf-8")
            except (UnicodeDecodeError, OSError):
                continue
            for marker in RESTRICTED_LICENSE_MARKERS:
                if marker in text:
                    findings.append(f"{p.relative_to(ROOT)}: restricted license marker '{marker}'")
    pkg = ROOT / "package.json"
    if pkg.is_file():
        try:
            data = json.loads(pkg.read_text(encoding="utf-8"))
            deps = {**data.get("dependencies", {}), **data.get("devDependencies", {}),
                    **data.get("optionalDependencies", {})}
            for name in DENYLIST_PACKAGES:
                if name in deps:
                    findings.append(f"package.json: denylisted dependency '{name}'")
        except (json.JSONDecodeError, OSError):
            findings.append("package.json: unreadable")
    return findings


def check(path: Path | str = DEFAULT_REGISTER, today: date | None = None) -> int:
    """يعيد 0 إن سلم السجلّ والشجرة، و1 عند أي خرق — ويطبع تقريرًا حتميًا."""
    try:
        register = load_register(path)
        validate_register(register, today=today)
        findings = contamination_findings()
        _require(not findings, "contamination: " + "; ".join(findings))
    except RegisterError as exc:
        print(f"[FAIL] {exc}", file=sys.stderr)
        return 1

    slugs = find_slugs()
    watched = set(register["watch"])
    unregistered = sorted(s for s in slugs if s not in watched and s not in {SELF_SLUG})
    report = {
        "status": "PASS",
        "selfLicense": register["selfLicense"],
        "watchedSources": sorted(watched),
        "registeredSources": len(register["sources"]),
        "reviewCycleDays": register["reviewCycleDays"],
        "contaminationFindings": [],
        "unregisteredSlugs_informationalOnly": unregistered,
        "limit": "فحص نصّي ساكن؛ لا يكتشف نسخًا مُموَّهًا ولا يفحص تراخيص تبعيات npm",
    }
    print(json.dumps(report, ensure_ascii=False, indent=2, sort_keys=True))
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="سجلّ المصادر الخارجية ومنع التلوث الترخيصي")
    parser.add_argument("--register", default=str(DEFAULT_REGISTER))
    parser.add_argument("--check", action="store_true", help="فحص السجلّ والشجرة (الافتراضي)")
    args = parser.parse_args(argv)
    return check(args.register)


if __name__ == "__main__":
    raise SystemExit(main())
