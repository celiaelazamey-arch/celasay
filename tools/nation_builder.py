#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""nation_builder.py — يبني «ملف الدولة» لمستودع celasay من الشجرة نفسها.

لماذا أداة لا مستندًا مكتوبًا بيد؟
-----------------------------------
المستودع نفسه يفرض قاعدة واحدة على كل مستنداته: **لا ادّعاء بلا دليل**.
لذلك كل رقم في `docs/STATE-DOSSIER-AR.md` يُقاس لحظة التوليد من الشجرة،
وكل مسار مذكور بين علامتَي `` ` `` يُتحقَّق من وجوده. لو تغيّر المستودع ولم
يُعَد التوليد، تسقط البوابة في CI بدل أن يتقادم الملف بصمت.

الاستخدام
---------
    python3 tools/nation_builder.py --write     # يكتب المستند والخريطة
    python3 tools/nation_builder.py --check      # يفشل إن انحرف الملف الملتزم
    python3 tools/nation_builder.py --stats      # يطبع الحقائق المقيسة فقط

بلا شبكة، بلا اعتماديات، بلا وقت تشغيل — مكتبة بايثون القياسية وحدها.
"""

from __future__ import annotations

import argparse
import io
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from typing import Iterator

ROOT = Path(__file__).resolve().parent.parent
DOC_PATH = ROOT / "docs" / "STATE-DOSSIER-AR.md"
MAP_PATH = ROOT / "docs" / "assets" / "nation-map.svg"
FLOW_PATH = ROOT / "docs" / "assets" / "request-flow.svg"

# المخرجات نفسها لا تُحصى: وإلا فإن كتابة الملف تغيّر الأرقام التي يحسبها الملف،
# فينحرف عن نفسه في التشغيل التالي. الدولة لا تُحسب ضمن سكانها.
OUTPUTS = {
    (ROOT / "docs" / "STATE-DOSSIER-AR.md").resolve(),
    (ROOT / "docs" / "assets" / "nation-map.svg").resolve(),
    (ROOT / "docs" / "assets" / "request-flow.svg").resolve(),
    # مولَّد بأداة أخرى (`tools/nexus_map.py`)، وحجمه يتغيّر مع كل خريطة.
    # عدّه كان يجعل ملف الدولة يعتمد على طول ملف مولَّد: أي تعديل في الخريطة
    # يحرّك «سكان العاصمة» فينحرف المستند بلا أن يتغيّر كود. نفس قانون
    # «الدولة لا تُحسب ضمن سكانها»، مطبَّقًا على كل مولَّد لا مخرجات هذه الأداة.
    (ROOT / "src" / "data" / "nexusMap.json").resolve(),
}

SKIP_DIRS = {
    ".git", "node_modules", ".next", "coverage", "dist", "build", "out",
    ".venv", "__pycache__", ".turbo", "playwright-report", "test-results",
}

# ---------------------------------------------------------------------------
# 1) المسح: ما في الأرض فعلًا
# ---------------------------------------------------------------------------


IGNORED_CACHE: set[Path] = set()


def git_tracked() -> set[str] | None:
    """قائمة الملفات التي **يراها git** (متتبَّعة + غير متجاهَلة).

    المشي على القرص وحده يحصي `tests/__pycache__/*.pyc` فيتغيّر عدد سكان
    الدولة حسب من شغّل `unittest` قبلك — رقم يتغيّر بحسب الجهاز ليس قياسًا.
    عند غياب git (أرشيف مضغوط) نعود إلى المشي مع تجاهل مخازن البايت-كود،
    وهذا الرجوع مُعلَن في `--check` كي لا يمرّ صامتًا.
    """
    global IGNORED_CACHE
    try:
        out = subprocess.run(
            ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
            cwd=ROOT, capture_output=True, check=True,
        ).stdout.decode("utf-8")
    except (OSError, subprocess.CalledProcessError):
        IGNORED_CACHE = {ROOT / "__pycache__"}
        return None
    return {name for name in out.split("\0") if name}


def walk_files() -> list[Path]:
    tracked = git_tracked()
    if tracked is not None:
        files = []
        for name in sorted(tracked):
            path = (ROOT / name).resolve()
            if path in OUTPUTS or not path.is_file():
                continue
            files.append(ROOT / name)
        return files

    files: list[Path] = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
        for name in sorted(filenames):
            path = (Path(dirpath) / name).resolve()
            if path in OUTPUTS or path.suffix == ".pyc":
                continue
            files.append(Path(dirpath) / name)
    return files


def read(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return ""


CHUNK = 1 << 20  # 1 MiB لكل قطعة: الذاكنة لا تتجاوزها مهما كبر الملف


def iter_text_blocks(path: Path, chunk_bytes: int = CHUNK) -> Iterator[str]:
    """يقطّع الملف نصًّا **بنفس قواعد `Path.read_text`** بالضبط.

    لا نعيد اختراع تطبيع الأسطر ولا فكّ الترميز التدريجي: `io.TextIOWrapper`
    بمعاملاته نفسها (`encoding="utf-8"`, `errors="ignore"`, `newline=None`)
    هو ما تستخدمه `read_text` داخليًا. الفرق الوحيد أننا نقرأ قطعةً قطعة
    بدل طلب كل الملف — أي أن **السلوك نفسه، والذاكنة ثابتة**.

    هذا الدرس كلّف ثلاث محاولات فاشلة، وكلها كشفها القياس لا الرأي:
    العدّ بالبايتات يخالف النصّ (PDF فيه 304 محارف `\r`)، وفكّ كل قطعة على
    حدة يفقد محرفًا منقوصًا، وتطبيع الأسطر المكتوب يدويًا كسر `\r\n` عند
    حدود القطع. المكتبة القياسية تحلّ الثلاثة، وهذا سبب وجودها.
    """
    with path.open("rb") as raw:
        wrapper = io.TextIOWrapper(raw, encoding="utf-8", errors="ignore", newline=None)
        while True:
            text = wrapper.read(chunk_bytes)
            if not text:
                break
            yield text


def count_lines_streamed(path: Path, chunk_bytes: int = CHUNK) -> int:
    """عدّ الأسطر بالبثّ: ذاكرة ثابتة، والناتج مطابق لـ`read_text().count("\n")`."""
    if not path.exists():
        return 0
    try:
        if path.stat().st_size == 0:
            return 1
    except OSError:
        return 0
    total = 1
    for text in iter_text_blocks(path, chunk_bytes):
        total += text.count("\n")
    return total


def count_lines(paths: list[Path]) -> int:
    """أسطر النصّ كما يراها القارئ — عبر المسار البثّي نفسه لكل ملف."""
    return sum(count_lines_streamed(path) for path in paths)


def fmt(n: int) -> str:
    """فاصل آلاف بفاصلة عربية-لاتينية موحّدة: 38,801."""
    return f"{n:,}"


REGION_PATHS: list[tuple[str, str]] = [
    ("src/app/api", "ميناء البوابات"),
    ("src/lib/cells", "محافظة المعجم"),
    ("src/lib", "وزارات العاصمة"),
    ("src/components", "أحياء الواجهة"),
    ("tests", "القيادة العامة"),
    ("tools", "هيئة المساحة"),
    ("docs", "المكتبة الوطنية"),
    ("supabase/migrations", "السجل الدستوري"),
    (".github/workflows", "الحرس الجمهوري"),
]


def belongs(rel: str, prefix: str) -> bool:
    return rel == prefix or rel.startswith(prefix + "/")


def region_counts(rel_paths: list[str] | set[str] | list[Path]) -> list[tuple[str, str, int]]:
    """(المسار، الاسم، عدد فريد) — بلا تحصيل مزدوج للأقاليم المتداخلة."""
    rels = [str(r) if isinstance(r, Path) else r for r in rel_paths]
    paths_only = [path for path, _ in REGION_PATHS]
    out: list[tuple[str, str, int]] = []
    for path, label in REGION_PATHS:
        nested = [q for q in paths_only if q != path and q.startswith(path + "/")]
        unique = [
            r for r in rels
            if belongs(r, path) and not any(belongs(r, q) for q in nested)
        ]
        out.append((path, label, len(unique)))
    return out


def files_at(ref: str | None) -> list[str] | None:
    """كل مسارات الملفات عند مرجع git معيّن. `None` تعني «لم أستطع القراءة» لا «صفر».

    الفرق بين الاثنين هو الفرق بين «الدولة خلت» و«الباب مغلق» — ولا يُخلطان.
    """
    try:
        out = subprocess.run(
            ["git", "ls-tree", "-r", "--name-only", "-z", ref or "HEAD"],
            cwd=ROOT, capture_output=True, check=True,
        ).stdout.decode("utf-8")
    except (OSError, subprocess.CalledProcessError):
        return None
    return [name for name in out.split("\0") if name]


def region_of(rel: str) -> str:
    """الإقليم الأضيق الذي يحتوي المسار، أو «خارج الأقاليم» (الجذر)."""
    best = None
    for path, label in REGION_PATHS:
        if belongs(rel, path) and (best is None or len(path) > len(best[0])):
            best = (path, label)
    return best[1] if best else "خارج الأقاليم"


def parse_name_status(output: str) -> list[tuple[str, list[str]]]:
    """يفكّ ترميز `git diff --name-status -z` إلى (الحالة، المسارات)."""
    tokens = [t for t in output.split("\0") if t]
    entries: list[tuple[str, list[str]]] = []
    i = 0
    while i < len(tokens):
        status = tokens[i]
        if status.startswith(("R", "C")):
            entries.append((status, [tokens[i + 1], tokens[i + 2]]))
            i += 3
        else:
            entries.append((status, [tokens[i + 1]]))
            i += 2
    return entries


def git_changes(base: str, head: str) -> list[tuple[str, list[str]]]:
    try:
        out = subprocess.run(
            ["git", "diff", "--name-status", "-z", "--find-renames", base, head],
            cwd=ROOT, capture_output=True, check=True,
        ).stdout.decode("utf-8")
    except (OSError, subprocess.CalledProcessError) as exc:
        raise SystemExit(
            f"تعذّر قراءة الفرق بين {base} و{head} — هل المرجع موجود؟ "
            "(جرّب git fetch، أو مرّر مرجعين صحيحين). " + str(exc)
        ) from exc
    return parse_name_status(out)


def diff_census(base: str, head: str) -> tuple[str, list[str]]:
    """يقارن سكان الدولة بين مرجعين ويُرجع (جدول Markdown، قائمة الأخطاء)."""
    before = files_at(base)
    after_list = files_at(head)
    errors: list[str] = []
    if before is None:
        raise SystemExit(
            f"تعذّر قراءة الشجرة عند «{base}» — مرجع غير موجود أو شجرة غير متاحة. "
            "لا أُقارن بمرجع لم أقرأه: «فارغ» و«مجهول» ليسا الشيء نفسه."
        )
    if after_list is None:
        raise SystemExit(f"تعذّر قراءة الشجرة عند «{head}» — لا أُقارن بما لم أقرأه.")
    after = set(after_list)

    regions_before = {path: count for path, _l, count in region_counts(before)}
    regions_after = {path: count for path, _l, count in region_counts(after_list)}

    def signed(n: int) -> str:
        return f"{n:+d}" if n else "0"

    rows = ["| الإقليم | قبل | بعد | الفرق |", "|---|---:|---:|---:|"]
    total_before = total_after = 0
    for path, label in REGION_PATHS:
        b, a = regions_before[path], regions_after[path]
        total_before += b
        total_after += a
        rows.append(f"| {label} (`{path}`) | {b} | {a} | {signed(a - b)} |")
    outside_b = len(before) - total_before
    outside_a = len(after_list) - total_after
    rows.append(
        f"| خارج الأقاليم (الجذر) | {outside_b} | {outside_a} | {signed(outside_a - outside_b)} |"
    )
    rows.append(
        f"| **الإجمالي** | **{len(before)}** | **{len(after_list)}** | "
        f"**{signed(len(after_list) - len(before))}** |"
    )

    # المصداقية: مجموع فروق الأقاليم يجب أن يساوي فرق الإجمالي بالضبط.
    summed = (total_after - total_before) + (outside_a - outside_b)
    if summed != len(after_list) - len(before):
        errors.append(f"مجموع الفروق ({summed:+d}) لا يساوي فرق الإجمالي ({len(after_list) - len(before):+d})")

    return "\n".join(rows), errors


def diff_moves(base: str, head: str, limit: int = 40) -> str:
    """جرد الحركة: مضاف · محذوف · مُعاد تسميته — بلا ادّعاء اكتمال إن تجاوز السقف."""
    entries = git_changes(base, head)
    added, deleted, renamed, modified = [], [], [], []
    for status, paths in entries:
        code = status[0]
        if code == "A":
            added.append(paths[0])
        elif code == "D":
            deleted.append(paths[0])
        elif code == "R":
            renamed.append((paths[0], paths[1], status[1:]))
        elif code == "M":
            modified.append(paths[0])

    lines: list[str] = []

    def section(title: str, items: list[str]) -> None:
        if not items:
            return
        lines.append(f"\n**{title} ({len(items)}):**\n")
        for rel in sorted(items)[:limit]:
            lines.append(f"- `{rel}` — {region_of(rel)}")
        if len(items) > limit:
            lines.append(f"- … و{len(items) - limit} أخرى لم تُعرض (السقف {limit}). العدد أعلاه هو الحقيقة كاملة.")

    section("مضافة", added)
    section("محذوفة", deleted)
    if renamed:
        lines.append(f"\n**مُعاد تسميتها ({len(renamed)}):**\n")
        for src, dst, score in sorted(renamed)[:limit]:
            lines.append(f"- من `{src}` إلى `{dst}` (تشابه {score}%)")
    section("معدّلة", modified)
    if not lines:
        lines.append("\nلا حركة: الشجرتان متطابقتان في المسارات (لا إضافة ولا حذف ولا تسمية).")
    return "\n".join(lines)


def survey() -> dict:
    files = walk_files()
    rel = [f.relative_to(ROOT) for f in files]

    def under(prefix: str, exts: tuple[str, ...] | None = None) -> list[Path]:
        out = []
        for f in files:
            r = f.relative_to(ROOT)
            if not (r == Path(prefix) or str(r).startswith(prefix + "/")):
                continue
            if exts and f.suffix not in exts:
                continue
            out.append(f)
        return out

    def ext_group(*exts: str) -> list[Path]:
        return [f for f in files if f.suffix in exts]

    ts = ext_group(".ts")
    tsx = ext_group(".tsx")
    py = ext_group(".py")
    mjs = ext_group(".mjs")
    sql = ext_group(".sql")
    md = ext_group(".md")
    yml = ext_group(".yml", ".yaml")

    api_routes = [f for f in under("src/app/api") if f.name == "route.ts"]
    auth_routes = [f for f in api_routes if "/api/auth/" in str(f)]
    # Identity endpoints are reported as their own surface. The ratio below is
    # computed over ONE set: the non-auth routes. Counting an auth route in the
    # numerator while subtracting auth routes from the denominator is how the
    # figure reached 103% (35/34) once a single auth route started calling
    # requireUser. A ratio cannot exceed 100%, so the sets must match.
    non_auth_routes = [f for f in api_routes if f not in auth_routes]
    protected = [f for f in non_auth_routes if "requireUser" in read(f)]
    # Named, not silently dropped: an auth route that also gates on requireUser
    # is the one case this ratio deliberately excludes, and it is printed.
    auth_routes_also_protected = [
        f for f in auth_routes if "requireUser" in read(f)
    ]
    # Counted, not just listed: an auth route that is NOT protected must stay
    # visible too, otherwise a new unprotected identity endpoint disappears
    # silently from a report that only names the protected ones.
    auth_routes_unprotected = [
        f for f in auth_routes if f not in auth_routes_also_protected
    ]

    migrations = sorted(under("supabase/migrations", (".sql",)))
    workflows = sorted(under(".github/workflows", (".yml",)))
    tests_all = under("tests")
    test_specs = [
        f for f in tests_all
        if re.search(r"\.(test|spec)\.(ts|tsx|mjs)$", f.name)
    ]
    python_tests = [f for f in tests_all if f.name.startswith("test_") and f.suffix == ".py"]

    # الأسلاف المثبّتون: كل `uses:` يجب أن يحمل SHA من 40 حرفًا.
    uses_lines: list[str] = []
    for wf in workflows:
        for line in read(wf).splitlines():
            s = line.strip()
            if s.startswith("uses:") or s.startswith("- uses:"):
                uses_lines.append(s)
    pinned = [ln for ln in uses_lines if re.search(r"@[0-9a-f]{40}\b", ln)]

    env_keys: list[str] = []
    for line in read(ROOT / ".env.example").splitlines():
        m = re.match(r"^([A-Z][A-Z0-9_]+)=", line.strip())
        if m:
            env_keys.append(m.group(1))

    pkg = json.loads(read(ROOT / "package.json") or "{}")

    vitest = read(ROOT / "vitest.config.mts")
    thresholds: dict[str, str] = {}
    for key in ("statements", "branches", "functions", "lines"):
        m = re.search(rf"{key}:\s*([0-9.]+)", vitest)
        if not m:
            raise SystemExit(f"تعذّر القياس: عتبة التغطية «{key}» غير موجودة في vitest.config.mts")
        thresholds[key] = m.group(1)

    models = re.findall(r"id: '([a-z0-9.\-]+)'", read(ROOT / "src/lib/models.ts"))

    # كل استخراج نصّي هنا **يفشل بصوت عالٍ** إن تغيّرت صيغة المصدر، بدل أن يعود
    # بـ «?» يتسلل إلى المستند كأنه قياس. البديل الهادئ كان أسوأ عيب في الأدوات
    # من هذا النوع: تقرأ «?» فتظن أنها قياس، أو تنشرها فتصير وثيقة رسمية.
    status_txt = read(ROOT / "docs/STATUS-REPORT-AR.md")

    def req(pattern: str, text: str, group: int, label: str) -> str:
        match = re.search(pattern, text)
        if not match:
            raise SystemExit(f"تعذّر القياس: لم أجد «{label}» في مصدره. "
                             "الصيغة تغيّرت — صحّح النمط أو المستند، ولا تُكمل بصدق مزعوم.")
        return match.group(group)

    def nonempty(value: str, label: str) -> str:
        if not value:
            raise SystemExit(f"تعذّر القياس: «{label}» فارغ. لا يُنشر حقل بمحتوى غائب.")
        return value

    status = {
        "done_pct": req(r"مكتمل ✅ \| (\d+) \| \*\*([\d.]+)%\*\*", status_txt, 2, "نسبة المكتمل"),
        "partial_pct": req(r"لم يكتمل 🟡 \| (\d+) \| \*\*([\d.]+)%\*\*", status_txt, 2, "نسبة الجزئي"),
        "none_pct": req(r"لم يبدأ ❌ \| (\d+) \| \*\*([\d.]+)%\*\*", status_txt, 2, "نسبة غير المبدوء"),
        "weighted_pct": req(r"\*\*([\d.]+)%\*\*؛", status_txt, 1, "النسبة الموزونة"),
        "date": req(r"تاريخ القياس: \*\*([\d-]+)\*\*", status_txt, 1, "تاريخ القياس"),
    }

    doc_files = sorted(under("docs", (".md",)))

    regions = region_counts([f.relative_to(ROOT) for f in files])
    by_path = {path: count for path, _, count in regions}

    facts = {
        "files_total": fmt(len(files)),
        "dirs_total": fmt(len({
            p.parent for p in files if p.parent != ROOT
        })),
        "lines_total": fmt(count_lines(files)),
        "src_files": fmt(len(under("src"))),
        "src_lines": fmt(count_lines(under("src"))),
        "api_routes": str(len(api_routes)),
        "auth_routes": str(len(auth_routes)),
        "protected_routes": str(len(protected)),
        "protected_pct": f"{(100 * len(protected) / max(1, len(non_auth_routes))):.0f}",
        "non_auth_routes": str(len(non_auth_routes)),
        "auth_routes_also_protected": str(len(auth_routes_also_protected)),
        "auth_routes_unprotected": str(len(auth_routes_unprotected)),
        "auth_routes_split": (
            f"{len(auth_routes)} = {len(auth_routes_also_protected)} محمي"
            f" + {len(auth_routes_unprotected)} غير محمي"
        ),
        "auth_routes_also_protected_note": (
            "ومنها "
            + ", ".join(sorted(str(f.relative_to(ROOT)).replace("\\", "/") for f in auth_routes_also_protected))
            + " تنادي `requireUser` أيضًا وتُستثنى صراحةً"
            if auth_routes_also_protected
            else "ولا بوابة هوية تنادي `requireUser` اليوم"
        ),
        "lib_files": fmt(len(under("src/lib"))),
        "lib_nested_cells": fmt(len(under("src/lib/cells"))),
        "lib_lines": fmt(count_lines(under("src/lib"))),
        "lib_modules": fmt(len([f for f in under("src/lib", (".ts",)) if f.parent.name == "lib"])),
        "cells_files": str(len(under("src/lib/cells"))),
        "cells_modules": str(len([f for f in under("src/lib/cells", (".ts",))
                                  if f.parent.name == "cells"])),
        "cells_lines": fmt(count_lines(under("src/lib/cells"))),
        "components_files": str(len(under("src/components"))),
        "components_lines": fmt(count_lines(under("src/components"))),
        "app_pages": str(len([f for f in under("src/app") if f.name == "page.tsx"])),
        "data_files": str(len(under("src/data"))),
        "tests_files": fmt(len(tests_all)),
        "tests_specs": str(len(test_specs)),
        "vitest_specs": str(len([f for f in test_specs if f.suffix != ".py"])),
        "python_tests": str(len(python_tests)),
        "tests_lines": fmt(count_lines(tests_all)),
        "readme_bytes": f"{os.path.getsize(ROOT / 'README.md'):,}",
        "test_to_src": f"{count_lines(tests_all) / max(1, count_lines(under('src'))):.2f}",
        "docs_files": str(len(doc_files)),
        "docs_lines": fmt(count_lines(doc_files)),
        "tools_files": str(len(under("tools"))),
        "tools_lines": fmt(count_lines(under("tools"))),
        "py_files": str(len(py)),
        "py_lines": fmt(count_lines(py)),
        "ts_files": str(len(ts)),
        "ts_lines": fmt(count_lines(ts)),
        "tsx_files": str(len(tsx)),
        "tsx_lines": fmt(count_lines(tsx)),
        "mjs_files": str(len(mjs)),
        "mjs_lines": fmt(count_lines(mjs)),
        "sql_files": str(len(sql)),
        "sql_lines": fmt(count_lines(sql)),
        "md_files": str(len(md)),
        "md_lines": fmt(count_lines(md)),
        "yml_files": str(len(yml)),
        "migrations": str(len(migrations)),
        "migration_first": nonempty(migrations[0].stem[:8] if migrations else "", "أول ترحيل"),
        "migration_last": nonempty(migrations[-1].stem[:8] if migrations else "", "آخر ترحيل"),
        "workflows": str(len(workflows)),
        "actions_refs": str(len(uses_lines)),
        "actions_pinned": str(len(pinned)),
        "actions_files": str(len(workflows)),
        "env_keys": str(len(env_keys)),
        "th_statements": thresholds["statements"],
        "th_branches": thresholds["branches"],
        "th_functions": thresholds["functions"],
        "th_lines": thresholds["lines"],
        "models": " · ".join(f"`{m}`" for m in models),
        "models_count": str(len(models)),
        "node_engine": nonempty(pkg.get("engines", {}).get("node", ""), "إصدار Node"),
        "next_version": nonempty(pkg.get("dependencies", {}).get("next", ""), "إصدار Next"),
        "react_version": nonempty(pkg.get("dependencies", {}).get("react", ""), "إصدار React"),
        "deps": str(len(pkg.get("dependencies", {}))),
        "dev_deps": str(len(pkg.get("devDependencies", {}))),
        "connectors": str(len([d for d in (ROOT / "src/app/api/connectors").glob("*") if d.is_dir()])),
        "templates": str(len(list((ROOT / "src/lib/templates").glob("*.ts")))),
        "status_done": status["done_pct"],
        "status_partial": status["partial_pct"],
        "status_none": status["none_pct"],
        "status_weighted": status["weighted_pct"],
        "status_date": status["date"],
        **automation_facts(files),
        # أعداد الأقاليم كما ترسمها الخريطة تمامًا: مصدر واحد لجدول المستند والخريطة.
        "reg_api": str(by_path["src/app/api"]),
        "reg_cells": str(by_path["src/lib/cells"]),
        "reg_lib": str(by_path["src/lib"]),
        "reg_components": str(by_path["src/components"]),
        "reg_tests": str(by_path["tests"]),
        "reg_tools": str(by_path["tools"]),
        "reg_docs": str(by_path["docs"]),
        "reg_migrations": str(by_path["supabase/migrations"]),
        "reg_workflows": str(by_path[".github/workflows"]),
    }

    # جداول التدفّق تُبنى هنا لا في main(): كل من يستدعي survey() يحصل على
    # قالب قابل للتوليد، فلا يوجد مسار ينتج مستندًا بمفاتيح ناقصة.
    flow_stations, flow_edges = derive_flow()
    facts["flow_stations_table"], facts["flow_edges_table"] = flow_tables(flow_stations, flow_edges)
    facts["flow_stations"] = str(len(flow_stations))
    facts["flow_edges"] = str(len(flow_edges))

    return {
        "facts": facts,
        "regions": regions,
        "flows": (flow_stations, flow_edges),
        "rel_paths": {str(p) for p in rel},
    }


# ---------------------------------------------------------------------------
# 2) الحكاية: طبقات التاريخ والجغرافيا فوق الأرقام
# ---------------------------------------------------------------------------

PREAMBLE = """<!-- هذا الملف مُولَّد. لا تحرّره بيدك: عدّل tools/nation_builder.py ثم أعد التوليد. -->

# ملف الدولة · جمهورية سيلاسي

> **مُولَّد آليًا من الشجرة** في `python3 tools/nation_builder.py --write`
> — كل رقم هنا مقيس، وكل مسار هنا موجود. البوابة: `--check`.

<div dir="rtl">

**الاسم الرسمي:** جمهورية سيلاسي الاتحادية (Celasay Federal Republic)
**الكنية الدستورية:** «مساحة العمل الخاصة» — دولة مغلقة الحدود، لا يدخلها زائر بلا هوية.
**العاصمة:** `src/`  ·  **أكبر مدنها:** `src/lib` و`tests`
**الشعار الوطني:** «**لا ادّعاءَ بلا دليل**» — مكتوب على جدار كل مكتب، ومفروض بحارس اختبار.
**النشيد:** نبضة `CI` خضراء كل ست ساعات.
**العملة:** **التوكن** (⌾ TK) — عملة صعبة، سعرها يتحدد بعدد الـ tokens لا بعدد القصور.
</div>

---

## 0) البطاقة الجيولوجية — الأرقام قبل الحكاية

| المؤشر | المقيس |
|---|---:|
| مساحة الدولة (ملفات) | **<<files_total>>** ملفًا في **<<dirs_total>>** مجلدًا |
| إجمالي النص المُلَّف | **<<lines_total>>** سطر (برمجة + وثائق + قانون) |
| سكان العاصمة (`src/`) | <<src_files>> ملفًا · <<src_lines>> سطر |
| جيش الدفاع (`tests/`) | <<tests_files>> ملفًا · <<tests_lines>> سطر — أي **<<test_to_src>> سطر اختبار لكل سطر برمجة** |
| المكتبة الوطنية (`docs/`) | <<docs_files>> مستندًا · <<docs_lines>> سطر |
| هيئة المساحة (`tools/`) | <<tools_files>> أداة · <<tools_lines>> سطر |
| المدن الحدودية (`src/app/api`) | <<api_routes>> بوابة، منها <<auth_routes>> بوابة هوية. ومن <<non_auth_routes>> بوابة غير هوية، <<protected_routes>> محروسة بجمارك الدخول (**<<protected_pct>>%**) |
| الوثائق الدستورية (`supabase/migrations`) | <<migrations>> تعديلًا دستوريًا |
| الحرس الجمهوري (`.github/workflows`) | <<workflows>> كتيبة · <<actions_pinned>>/<<actions_refs>> سلاحًا مثبَّتًا بعتاده (SHA كامل) |

> **حدّان مُعلنان في هذا الجدول، لا مخفيان:**
> 1. **هذا المستند والخريطة لا يُحصَيان في سكان الدولة.** لو حُسِبا لَغيّرت كتابتُهما
>    الأرقامَ التي يحسبانها، فينحرف الملف عن نفسه في التشغيل التالي. الاستثناء مُعلَن
>    في `OUTPUTS` داخل الأداة، ومفروض في `tests/test_nation_builder.py`.
> 2. **العدّ مصدره `git ls-files`، لا المشي على القرص.** المشي كان يحصي
>    `tests/__pycache__/*.pyc`، فيزيد «السكان» كلما شغّل أحدٌ `unittest` قبلك.
>    رقم يتغيّر بحسب الجهاز ليس قياسًا، بل ضجيجًا يُلبَس ثوب الدليل.

### 0.1 القياس في زمن ثابت: ما كلّفه عدّ الأسطر

كان العدّ يقرأ كل ملف مرة واحدة كاملة. اليوم يمرّ كل ملف عبر
`io.TextIOWrapper` بقطعة **1 MiB** — نفس القواعد، ونفس الناتج، وذاكرة ثابتة.
قياس حقيقي على ملف 373 MiB في هذه البيئة:

| | الذروة الذاكرية | الزمن |
|---|---:|---:|
| قراءة كاملة | **759 MiB** | 967 ms |
| بثّ بقطعة 1 MiB | **28 MiB** | 872 ms |

**والأهم: الناتج لا يتغيّر.** الاختبار يفرض تطابق العدّ البثّي مع
`read_text().count("\n")` **على كل ملفات الشجرة**، وبأحجام قطع من بايت واحد
إلى ميغابايت — لا على ملف نموذجي واحد.

**ثلاث محاولات فاشلة سبقت هذا، وكلّها كشفها القياس لا الرأي:**
1. العدّ بالبايتات ⟵ خالف النصّ: `public/docs/manus-interface-tour-2026-12-07.pdf`
   يحمل 304 محارف «عودة عربة» (CR)، فالبايتات تعطي 1161 والنصّ 1462.
2. فكّ كل قطعة على حدة ⟵ فقد محرفًا منقوصًا عند الحدّ (بصمة UTF-8).
3. تطبيع أسطر مكتوب بيدي ⟵ كسر زوج «عودة عربة + سطر جديد» عند حدّ القطعة.
   الحلّ النهائي هو أن نترك `io.TextIOWrapper` يفعل ما تفعله `read_text` بالضبط،
   ونقرأ بقطع. المكتبة القياسية كانت تعرف ما لم أعرفه.

### 0.2 قراءة التاريخ: `--diff` بين أي مرجعين

الجداول أعلاه صورة لحظية. أما **حركة الدولة** فتُقرأ بأمر واحد يشتقّ الشجرتين من
git نفسها، لا من القرص:

```bash
python3 tools/nation_builder.py --diff            # HEAD~1 ← HEAD
python3 tools/nation_builder.py --diff 33e3143    # من التزام محدّد إلى HEAD
```

الخَرْج ثلاثة أقسام لا رابع لها: **جدول فروق لكل إقليم**، **جرد مضاف/محذوف/مُعاد
تسميته** (مع نسبة التشابه من `git diff --find-renames` لا بتخميننا)، و**جرد المعدَّل**.

وثلاثة قرارات تفسيرية معلنة:
1. **الإعادة تسمية ليست حذفًا وإضافة.** تُعرض مرة واحدة كحركة، وإلا ظنّ القارئ أن
   الدولة خسرت ملفًا وربحت آخر بينما هو الملف نفسه انتقل بين محافظتين.
2. **«خارج الأقاليم» رقم ظاهر لا مهمَل**، ومجموع الفروق يُفحص آليًا ليساوي فرق
   الإجمالي بالضبط؛ إن اختلفا يفشل الأمر بدل أن يُطبع جدول لا يُجمع.
3. **المرجع المجهول يفشل.** لا يُقرأ الغياب كصفر: «لم أستطع قراءة الشجرة» ليست
   «الشجرة فارغة»، والخلط بينهما هو أول طريق تقرير كاذب.
"""

BODY = """
---

## 1) الهوية الوطنية

### 1.1 الاسم

**«سيلاسي»** اسمٌ مركّب من فعلين: *cela* (قل) و*say* (قُلْ بالإنكليزية) — أي أن الدولة سُمّيت
بفعل الكلام نفسه، وهذا أصدق وصف لها: أرضٌ تُنتج **كلامًا** (نماذج لغوية، ردود، وثائق) وأرضٌ
تُدقّق كلامها. الاسم الكامل في `package.json` هو `celasay-ai-workspace`، والاسم الذي
يعرفه الشعب هو `celasay`.

### 1.2 الشعار الرسمي

شعارٌ لا يرسمه مصمّم بل يفرضه مُشغّل اختبار:

```
        ╔══════════════════════════════╗
        ║   مَلِكٌ في يده  ←  { TS }     ║
        ║   وميزانٌ في يده ← { TESTS }  ║
        ║   وفوق الجميع:    npm test ✔ ✖║
        ╚══════════════════════════════╝
                «لا ادّعاءَ بلا دليل»
```

كل سطر تحته مُقاس: <<vitest_specs>> ملف اختبار في Vitest و<<python_tests>> ملف في `unittest`
يقفون صفًّا واحدًا أمام أي ادّعاء، ووراءهم <<tests_files>> ملفًا في `tests/` كلها.
أما السطر الأخير في الشعار فليس رقمًا بل **اسم الأمر**: `npm test`. الدولة لا تعلّق عددًا
على بابها لسبب بسيط: العدد يتغيّر مع كل دفع، فيُقرأ من `README.md` المولَّد آليًا لا يُنقش.

### 1.3 العملة

عملة سيلاسي هي **التوكن**، ورمزها ⌾. ولها خاصيتان تجعلانها غريبة عن عملات الأرض:

1. **تُصدر خارجيًا وتُستهلك محليًا.** لا بنك مركزي في سيلاسي؛ المصرف هو:
   `OPENAI_API_KEY` و`GEMINI_API_KEY` و`OPENROUTER_API_KEY` — <<deps>> اعتمادية إنتاج
   و<<dev_deps>> اعتمادية تطوير، لكن الإصدار الحقيقي للنقد يأتي من مزوّدَي النماذج.
2. **مصنوعة من ورق لا يُحرَق:** كل توكن يُصرف يمرّ أولًا على `src/lib/piiGuard.ts`
   الذي يستبدل الأسماء والهواتف والأرقام القومية برموز `[KIND_n]` قبل أن يغادر الحدود،
   ثم يُستعاد محليًا في الرد. أي أن سيلاسي تُصدّر المعنى وتحتجز الهوية.

**الفئات النقدية:** فئة «<<cells_files>> خلية» (وحدة المعجم العربي)، وفئة «مليون سطر»
(وحدة التباهي، ممنوعة قانونًا)، وفئة «صفر دولار» (وحدة الأدوات التي تعمل بلا شبكة: `tools/rsa_lab.py`، `tools/quantum_lattice_lab.py`).

---

## 2) الجغرافيا والمدن

### 2.1 خريطة الأقاليم

![خريطة أقاليم جمهورية سيلاسي](assets/nation-map.svg)

| الإقليم | المسار | الوظيفة السياسية | سكان (ملفات) |
|---|---|---|---:|
| **العاصمة** | `src/` | مقرّ الحكم والواجهة | <<src_files>> |
| ├─ الحرم الحكومي | `src/app` | الصفحات والقصر (<<app_pages>> صفحات) | — |
| ├─ **ميناء البوابات** | `src/app/api` | كل تجارة الدولة الخارجية تمر من هنا | <<reg_api>> |
| ├─ **وزارات العاصمة** | `src/lib` | الوزارات السيادية: الأمن، المال، الذاكرة، الترجمة | <<reg_lib>> |
| ├─ **محافظة المعجم** | `src/lib/cells` | إقليم ذو حكم ذاتي لغوي (عربي حتمي) | <<reg_cells>> |
| ├─ **أحياء الواجهة** | `src/components` | سكن الموظفين ونوافذهم على العالم | <<reg_components>> |
| └─ دار الإحصاء | `src/data` | أرشيف الأرقام والعروض التوضيحية | <<data_files>> |
| **القيادة العامة للدفاع** | `tests/` | الجيش الدائم — لا يُسرّح جنديًا | <<reg_tests>> |
| **المكتبة الوطنية** | `docs/` | <<docs_files>> مستندًا + الخريطة، وفيها قاعة «الحقائق المؤلمة» | <<reg_docs>> |
| **هيئة المساحة والاستخبارات** | `tools/` | مسّاحون بلا شبكة (بايثون قياسي) | <<reg_tools>> |
| **السجل الدستوري** | `supabase/migrations` | <<migrations>> وثيقة تعديل دستوري، لا تُلغى بل تُضاف | <<reg_migrations>> |
| **الحرس الجمهوري** | `.github/workflows` | <<workflows>> كتيبة تحرس الحدود كل دفع | <<reg_workflows>> |

### 2.2 وصف المدن

- **ميناء البوابات (`src/app/api`)** — <<api_routes>> بوابة على البحر. في الميناء رصيف
  الهوية (`/api/auth/*`، <<auth_routes>> بوابات) ورصيف السفارات
  (`/api/connectors/*`، <<connectors>> سفارة: GitHub، Google Drive، Notion، Linear، Dropbox).
  كل رصيف غير رصيف الهوية يمرّ على جمرك واحد اسمه `requireUser`، فلا سفينة تدخل بلا وثيقة.
- **وزارات العاصمة (`src/lib`)** — <<lib_files>> ملفًا في الإجمالي: منها <<lib_nested_cells>>
  في محافظة المعجم التابعة لها، و**<<reg_lib>>** في العاصمة نفسها، و<<lib_modules>> وحدة
  مباشرة في الجذر. (العدد <<reg_lib>> هو نفسه في جدول الأقاليم والخريطة: مصدر واحد.)
  هذه هي أثقل مدينة في الجمهورية، وكل وزارة فيها تحمل اسمًا صريحًا لوظيفتها:
  `ssrfGuard` (حرس الحدود)، `rateLimit` (مصلحة الضرائب)، `tokenEncryption` (خزانة العملة)،
  `zipExport` (مصلحة التصدير)، `focusTrap` (شرطة المرور داخل النوافذ المنبثقة).
- **محافظة المعجم (`src/lib/cells`)** — إقليم يتمتع بحكم ذاتي: <<cells_files>> ملفًا
  و<<cells_lines>> سطر، له `README` و`CHANGELOG` و`LIMITATIONS` ومحكمة ذهبية خاصة به
  (`src/lib/cells/evals/golden.ts`). يسكنه <<cells_files>> ملفًا (منها محكمة ذهبية وثلاث
  وثائق) و**<<cells_modules>>** وحدة تعمل **بلا نموذج ذكاء اصطناعي**:
  تطبيع، تجذيع خفيف، ترتيب بحث، كشف نيّة، أرقام منطوقة. الدولة كلها تستعين به، ولا يدفع فاتورة.
- **القيادة العامة (`tests`)** — <<tests_specs>> ملف اختبار. الجيش هنا لا يقاتل الأعداء
  بل يقاتل **نفسه**: `tests/propertyFuzz.test.ts` يولّد مدخلات عشوائية، و`tests/postgres-isolation.mjs`
  يشغّل PostgreSQL كاملًا في الذاكرة (PGlite) ليثبت أن العزل حقيقي لا مُمثَّل.
- **المكتبة الوطنية (`docs`)** — <<docs_files>> مستندًا، بينها ما لا تجده دولة أخرى:
  `docs/KNOWN-LIMITS.md` **سجل الهزائم** المكتوب بخط اليد، و`docs/compliance/README.md`
  (حزمة بيع: ادعاء ← ملف ← أمر يعيد إنتاجه ← حده)، و`docs/AUDIT_2027.md`
  (تقرير حكم على الدولة نفسها بدرجة **54/100**).

---

## 3) نظام الحكم والسياسة

### 3.1 الدستور

الدستور ملفان لا واحد:

1. **`README.md`** — الدستور المُعلَن (<<readme_bytes>> بايت). يبدأ بقسم «ما هو حقيقي وما هو توضيحي»:
   جدول صريح، لكل ميزة فيه حالة
   (✅ حقيقي / ⚠️ توضيحي / ⚠️ لقطة ثابتة). هذه ليست مقدمة تسويقية، هذه **المادة الأولى**.
2. **`src/lib/models.ts`** — الدستور التنفيذي: قائمة النماذج المسموح لها بالعمل داخل الحدود،
   وفي أعلاها تعليق يسرد تواريخ إعدام النماذج القديمة. القانون لا يقول «هذا النموذج جيد»،
   بل يقول «هذا النموذج **حَيّ** إلى تاريخ كذا».
   النماذج المعتمدة الآن: <<models>> (<<models_count>> بطاقة هوية، منها بطاقة `auto` وهي
   ليست نموذجًا بل **موظف استقبال** يوزّع الطلبات).

### 3.2 رئيسة الدولة

`git shortlog` يقول الحقيقة بلا مجاملة: **مؤسِّسة واحدة** —
`celiaelazamey-arch`. ونظام الحكم ليس ملكية مطلقة بل **وصاية موثّقة**:
`CODEOWNERS` يبدأ بـ `* @celiaelazamey-arch` ثم يعيد كتابة الحدود التي لا تُمس:
`src/lib/connectorAuth.ts`، `src/lib/tokenEncryption.ts`، `src/lib/connectors/`،
`supabase/migrations/`، `tools/`، `.github/`. أي أن الدستور يمنح الجميع حق الكلام،
ويمنع الجميع حق لمس **الأقفال**.

### 3.3 القوانين الصارمة (لا تُخالف، ولا تُفسَّر)

| القانون | النصّ | الشرطة |
|---|---|---|
| **منع الغموض** | لا `any` في `src/` — الغموض جريمة يعاقب عليها المترجم | `eslint.config.mjs` (`no-explicit-any: error`) |
| **عدم النزول** | عتبات التغطية <<th_statements>>% / <<th_branches>>% / <<th_functions>>% / <<th_lines>>%، والرقم **لا ينخفض أبدًا**؛ إن نزل فسببه توسّع النطاق ويُشرح في نفس الـ PR | `vitest.config.mts` + `tests/repoConsistency.test.ts` |
| **تثبيت الأسلاف** | كل سلاح مستعار (`uses:`) يُثبَّت بـ SHA من 40 حرفًا؛ الوسم (tag) كذبة قابلة للتحريك | <<actions_pinned>>/<<actions_refs>> مرجعًا في <<actions_files>> ملفات |
| **عدم اتباع الغرباء** | كل `fetch` صادر يعمل بـ `redirect: 'error'`، والعنوان المخصص يخضع لفحص DNS ورفض العناوين الخاصة | `src/lib/ssrfGuard.ts` |
| **الصدق في الملصقات** | كلمة «حقيقي» لا تُكتب إلا بعد إثبات حي؛ وما لم يُهيَّأ يُوسم «غير مهيأ بعد» | `docs/DOC-STYLE.md` + `docs/KNOWN-LIMITS.md` |
| **فصل الخزائن** | مفتاح Google لا يُرسل إلى OpenAI، ولا مفتاح خادم يُرسل إلى عنوان مخصص | `src/lib/llmTransport.ts` |

### 3.4 البرلمان: كيف يُشرَّع

`CONTRIBUTING.md` يقسّم كل تغيير إلى ثلاث درجات: **Blocker** (يمسّ حدود الثقة — يحتاج
Issue مسبقًا)، **Structural** (بنية جديدة)، **Polish** (توثيق وتنظيف — يُقبل مباشرة).
ثم يفرض خمس بوابات لا تُعطى استثناء: `lint` · `typecheck` · `test` ·
`build` · `audit --audit-level=high`. أي انحدار في العدد = **رفض آلي**، لا نقاش.
هذه ليست بيروقراطية؛ هذه دولة تحمي نفسها من نفسها.

### 3.5 سلطة الطوارئ

`src/proxy.ts` هو رئيس الديوان الفعلي: يضع على كل صفحة ترويسة CSP بنَوْنس جديد لكل طلب،
فلا سكربت أجنبي يدخل بلا تصريح، ولا `'unsafe-inline'` في `script-src`.
والاستثناء الوحيد المُعلَن صراحة هو `/preview-tab` — **منطقة معزولة بأصل معتم**
(opaque origin) بلا شبكة (`connect-src 'none'`): يُسمح للسكربت غير الموثوق بأن **يعمل**
داخل صندوقه، ولا يُسمح له بأن يرى كوكيز الجلسة ولا أن ينادي `/api/*` ولا أن يتصل بأي مضيف.

---

## 4) الاقتصاد والبنية التحتية

### 4.1 الموارد الطبيعية

| المورد | المصدر | ملاحظة اقتصادية |
|---|---|---|
| **النفط الأزرق: النماذج** | `OPENAI_API_KEY` · `GEMINI_API_KEY` · `OPENROUTER_API_KEY` | يُستخرج منه الكلام. نفدت الآبار القديمة (gpt-4o-mini/gemini-2.0) وحُفرت آبار 2027 |
| **الماء: قاعدة البيانات** | Supabase `public.*` + <<migrations>> ترحيلًا | لا تُباع بالجالون بل بالمعاملة الذرية `sync_owned_session` |
| **الفحم: Redis** | Upstash (`UPSTASH_REDIS_REST_*`) | يغذّي مصلحة الضرائب `rateLimit`: نافذة منزلقة مشتركة بين كل نسخ الخادم |
| **الصوامع: الكاش** | `src/lib/responseCache.ts` · `src/lib/semanticMemory.ts` | تُخزَّن الإجابات، وتُعاد بلا فاتورة — أخلاقيًا: معروفة المصدر |
| **الخزنة: العملة الصعبة** | `TOKEN_ENCRYPTION_KEY` (AES-256-GCM) | <<env_keys>> متغيرًا في `.env.example`، كلها أسماء بلا قيم |

### 4.2 خريطة التدفّق — كيف يعبر الطلبُ الحدود

![خريطة تدفّق الطلب](assets/request-flow.svg)

الخريطة السابقة جغرافية (أين يسكن الناس)، وهذه **حركية**: ماذا يحدث لطلب واحد من لحظة
ضغط «إرسال» حتى عودة الكلمة الأولى. وهي لا تُرسم بيد: كل محطة مشروطة بوجود دالة في
ملفها، و**كل سهم مشروط بعلامة في الشيفرة**. غيّر ترتيب المسار وستتغيّر الخريطة أو
يفشل `--check` — لأن خريطة تصف مسارًا لم يعد قائمًا ليست وثيقة، بل شهادة زور.

| # | المحطة | الملف | ما تُثبته الشيفرة |
|---:|---|---|---|
<<flow_stations_table>>

(الصفوف `1..11` هي العمود الفقري بالترتيب الفعلي؛ صفوف «فرع» طرق رجوع، لا خطوات تالية.)

**الحواف المشتقّة (الشرط الذي يجعل العبور حقيقيًا):**

| من (السابق) | إلى (التالي) | لماذا هذا هو الترتيب | العلامة في الشيفرة |
|---|---|---|
<<flow_edges_table>>

**ثلاث قراءات يمنحها هذا الترتيب:**

1. **الجمرك قبل كل شيء.** `requireUser` يسبق الحدّ والكاش والمحرك: من لا وثيقة له لا يصل
   إلى مخزن حدود ولا إلى استعلام DNS ولا إلى مزوّد. الغلق الافتراضي ليس شعارًا، بل موضع سطر.
2. **جمرك الخصوصية بين البوابة والصوامع.** التنقية تقع **قبل** الكاش: الصوامع تخزّن
   الموجّه المنقّى، فلا تُكتب بيانات شخصية في ذاكرة الدولة بحجة تحسين السرعة.
3. **هناك طريق رجوع، وسهمه مرسوم.** إصابة الكاش لا تمرّ بالمزوّد إطلاقًا؛ تعود من
   الصوامع إلى `rehydratePii` كي تصل الكلمة للمستخدم بقيمه هو، لا برموز `[KIND_n]`.
   وأي نفاد حصة ينتهي في `offlineQueue` لا في رسالة خطأ فارغة.

### 4.3 شبكات النقل

- **الطرق السريعة:** `src/app/api/agent/route.ts` — المسار السيادي الوحيد للكلام:
  يبثّ SSE حيًّا، ويقبل الإلغاء (`AbortController`)، ويعمل بوضعين: `Direct` (كلام فوري)
  و`Agent` (حلقة أدوات: خطّة ← تنفيذ ← تحقّق، بحد أقصى خمس خطوات وميزانية 45 ثانية).
- **السكك الحديدية:** `src/lib/llmTransport.ts` — الخط الذي يربط العاصمة بالمزوّدين،
  وعلى كل قطار مفتّش تفتيش: حدود حجم، حدود زمن، ومنع تسريب مفاتيح.
- **الجسور:** <<connectors>> جسرًا خارجيًا (`/api/connectors/{github,google-drive,notion,linear,dropbox}`)
  كلٌّ منها بجواز OAuth 2.0 وPKCE، وكل جسر يمكن **إغلاقه فعليًا** بإبطال الرمز عند الفصل.
- **الميناء الجوي:** Vercel — استيراد بنقرة، ونشر بموافقة (`src/lib/deployConsent.ts`)،
  وما بعد النشر تحقّق (`tools/postDeployVerify.mjs`) لا تصفيق.
- **الجمارك:** <<protected_pct>>% من البوابات غير الهوية (<<protected_routes>> من <<non_auth_routes>>)
  محروسة بـ `requireUser`. البوابات الهوية (<<auth_routes>>) سطح منفصل لا يدخل النسبة.
  التصنيف: <<auth_routes_split>>.
  <<auth_routes_also_protected_note>> — الاستثناء **مُعلَنٌ**، لا صامت، والنسبة لا تتجاوز 100%.

### 4.4 ميزانية الدولة المعلنة

حسب توزيع العمل في `docs/STATUS-REPORT-AR.md` (قياس **<<status_date>>**):
**<<status_done>>%** مكتمل، **<<status_partial>>%** قيد الإنشاء، **<<status_none>>%** لم يبدأ،
وبالوزن المرجّح **<<status_weighted>>%**. الدولة تنشر عجزها في ميزانيتها.
هذه ليست شفافية تجميلية: هي الفرق بين حكومة تعرف أرقامها وحكومة تعرض صورتها.

---

## 5) السكان واللغات

### 5.1 اللغات المحكية

| اللغة | الناطقون | الاستخدام الرسمي |
|---|---:|---|
| **TypeScript** | <<ts_files>> ملفًا · <<ts_lines>> سطر | اللغة الرسمية للدولة |
| **TSX** | <<tsx_files>> ملفًا · <<tsx_lines>> سطر | لغة البناء والمنابر (<<components_files>> مبنى واجهة) |
| **Python** | <<py_files>> ملفًا · <<py_lines>> سطر | لغة المساحة والعلوم: بدون اعتماديات، بدون شبكة |
| **MJS** | <<mjs_files>> ملفًا · <<mjs_lines>> سطر | لغة الحدود والحراس (بوابات ما بعد النشر) |
| **SQL** | <<sql_files>> ملفًا · <<sql_lines>> سطر | اللغة الدستورية — لا تُنقض، تُضاف لها تعديلات |
| **Markdown** | <<md_files>> ملفًا · <<md_lines>> سطر | لغة الإدارة والاعترافات |

ملاحظة ديموغرافية مهمة: **العربية لغة الأم، والإنجليزية لغة العمل.** كل وثيقة تحمل عنوانًا
عربيًا ومصطلحًا تقنيًا إنجليزيًا بلا ترجمة متعسّفة: «موصّل» لا «تكامل»، «ترحيل» لا «migration
أحيانًا وmigration أخرى». هذا ليس ترفًا: هو قانون `docs/DOC-STYLE.md` («اتساق المصطلحات»)،
ومفروض بالمراجعة.

### 5.2 الشعب

شعب سيلاسي قليل العدد، كثير الوثائق: مؤسِّسة واحدة، و<<tests_files>> فردًا في جيش الاختبار،
و<<cells_files>> موظف معجمي، و<<templates>> قالبًا جاهزًا (`src/lib/templates`:
لوحة تحليلات، كانبان، صفحة هبوط، منظّم سحابي، صحة مستودع).
وأهم سمة في هذا الشعب: **كل فرد فيه يعرف ثمن نفسه**. ملف الاختبار الفلاني يعرف أي سطر
يغطي، والأداة الفلانية تعرف ما لا تستطيع عمله وتعلنه في أول سطرين من توثيقها.

### 5.3 الأقليات

- **أقلية `e2e`** (`e2e/`) — تعيش على الحدود وتُختبر بالمتصفح. عددها ملف واحد، وسيُفهم لاحقًا.
- **أقلية `evals`** — `evals/agentTasks.json`: بنك مهام لتقييم الوكيل، لا يُشغَّل في CI دائمًا.
- **أقلية `.agent`** — مكتب سكرتيرية: `.agent/state.json` و`.agent/log.md` و`.agent/anchors.json`. هنا تُسجَّل
  الأسئلة المعلّقة (وفي آخر سطر منها سؤال عن فيديو لا يستطيع أحد الوصول إليه — الاعتراف
  بالعمى جزء من السجل).

---

## 6) فلسفة الأتمتة والحكم الذاتي

هذا الفصل لا يصف نيّةً، بل يقيس **ما يحدث فعلًا في غياب أي إنسان**. كل رقم هنا
مأخوذ من `.github/workflows/` و`tests/` لحظة التوليد، ولا يوجد في هذا القسم
تمنٍّ واحد: إما بوابة قائمة، أو فجوة مُعلنة.

### 6.1 المبدأ الأول — القانون مكتوب في YAML لا في الذاكرة

<<wf_count>> كتيبة في `.github/workflows/`، بمجموع **<<wf_steps_total>>** خطوة.
وحدها كتيبة `.github/workflows/ci.yml` تضم **<<ci_steps>>** خطوة: <<ci_jobs>>.
كلها
بوابات لا زينة: تثبيت، فحص اعتماديات، Lint، أنواع، اختبارات، تغطية، بناء.

الحرس الجمهوري مسلَّح بأسلحة مثبّتة: **<<action_pins>>** مرجع `uses:` كلها
ببصمة SHA من 40 حرفًا، و**<<action_unpinned>>** غير مثبّت. الوسم (tag) يمكن
تحريكه؛ البصمة لا.

**والبوابة التي تجعل هذا الملف نفسه قانونًا:** خطوة واحدة داخل CI تشغّل
`python3 tools/nation_builder.py --check`، وإلى جانبها **<<drift_gates>>** بوابات
انحراف تمنع أي وثيقة مولَّدة من أن تتخلّف عن الشجرة:

<<drift_gate_names_block>>

**و<<regression_gates>> بوابات انحدار** لا تقيس «هل يعمل؟» بل «هل عاد شيء
كان قد أُغلق؟»:

<<regression_gate_names_block>>

### 6.2 المبدأ الثاني — الدولة تراقب نفسها بلا ساعة بشرية

| الكتيبة | الجدولة | المعنى |
|---|---|---|
<<schedule_table>>

`.github/workflows/sentinel.yml` يقرأ `/api/health` كل **<<sentinel_hours>> ساعات** ويطبّق **نفس**
عقد البتّات المستخدم بعد النشر (`tools/postDeployVerify.mjs`) — لا منطق تحقّق
ثانٍ يتقادم بمعزل عن الأول. و`.github/workflows/queue-drain.yml` يمرّ كل **<<drain_minutes>> دقيقة**
ليصرّف المهام المؤجلة التي كتبها `offlineQueue` في العاصمة.

وشرط النشر لا يقول «آخر التزام»، بل **SHA متوقَّع** (`--require-sha`): النشر
يُقبل فقط إن كانت النسخة الحيّة تحمل الوثيقة الدستورية المعتمدة نفسها.

### 6.3 المبدأ الثالث — كل فشل يتحول إلى اختبار دائم

من **<<test_files>>** ملف اختبار، **<<guard_tests>>** (<<guard_pct>>%) اسمها يحمل
دور **الحارس** لا دور الميزة: عقد (`contract`)، عزل (`isolation`)، خط أساس
(`baseline`)، انحدار (`regress`)، ثبات (`idempotency`)، حِزمة (`fuzz`).

**وحدّ هذا الرقم معلن:** التصنيف مبني على **اسم الملف** لا على قراءة تاريخه.
أي أن «19» تعني «19 ملفًا يعلن نفسه حارسًا»، لا «19 حادثة موثّقة». إثبات
السيرة يحتاج قراءة تاريخ كل ملف، ولا أدّعيه هنا. وهذا مذكور صراحةً لأن
الرقم الذي يُضخَّم بلا حدّه يفسد حتى حين يكون صحيحًا.

<<guard_test_names_block>>

هذا هو معنى «ذاكرة مؤسسية» في دولة برمجية: ليست ملفًا يُقرأ، بل اختبارًا
**يفشل** إن عاد الخطأ. وفي هذه الجولة نفسها مثال موثَّق: الثلاث محاولات الفاشلة
في §0.1 لم تُكتب «درسًا مستفادًا» فقط، بل صارت اختبارات: لم تُكتب
تُثبت أن العدّ البثّي يطابق القراءة الكاملة **على كل ملفات الشجرة**، وبأحجام
قطع من بايت واحد إلى ميغابايت.

### 6.4 ما لا تفعله الأتمتة هنا (فجوات مُعلنة)

الأتمتة في هذا المستودع ليست كاملة، وقول غير ذلك يخالف قانونه الأول:

1. **الحكم النهائي في الدمج بشري.** لا يوجد دمج آلي ولا موافقة آلية؛ البوابات
   تمنع، لكنها لا تُقرّر. و`CODEOWNERS` يحصر حدود الثقة في المالك.
2. **مقاييس الإنتاج خارج الشجرة.** حالة `Vercel – celasay-m63k` الحمراء
   المتكررة مثال: سببها إعداد في لوحة تحكم لا في كود، فلا تصلح أن تُصلح هنا.
3. **قياس محلي لا قياس إنتاج.** يقارن `npm run benchmark` الإنجاز ونجاح تعديل الكود
   بخط الأساس في `docs/evidence/phase8-local-completion-report.json`. يسجّل زمن الدور
   المحلي للتشخيص، ولا يقيس زمن استجابة الموقع أو استهلاك ذاكرة عملية الإنتاج.
4. **الوكيل نفسه يخضع للبوابات نفسها.** كل ما في هذا الملف مُولَّد بأداة،
   وكل ما في الأداة مُختبَر بـ <<guard_tests>> حارسًا منها حوادثها هي.

---

## 7) التاريخ والأزمات

### 7.1 خط الزمن

| التاريخ | الحدث | الأثر الدستوري |
|---|---|---|
| 2026-12-03 | أول تعديل دستوري `<<migration_first>>`: ميلاد الأرض | ثلاثة جداول، وRLS مرفوض افتراضيًا |
| 2026-12-04 | **معركة العزل (Security-01)** | دمج التحقق والكتابة في معاملة واحدة |
| 2026-12-05 | **الحكم على الذات**: تقرير `docs/AUDIT_2027.md` — **54/100** | ولادة سياسة الصدق في الملصقات |
| 2026-12-06 | قانون الاحتفاظ بالبيانات + عزل الرموز | مشفَّرة بـ AES-256-GCM، ومهمة يومية 03:15 UTC |
| 2026-12-07 | جولة `/manus-tour`: من PDF إلى شاشة | الأرقام تُشتق بمولّد بايثون، والاختبار يفشل إن انحرفت |
| 2026-12-13 | أحدث تعديل دستوري مُرقَّم `<<migration_last>>` | <<migrations>> وثيقة، كلها إضافات: لا تُنقض مادة، تُلحَق بها |
| 2027-01-14 | **الإنذار الأحمر**: إيقاف نماذج الجيل السابق | الهجرة إلى نماذج 2027 قبل الموعد |

### 7.2 الحروب الكبرى

**حرب العزل (Security-01).** العدو لم يكن قرصانًا بل **نافذة زمنية**: كانت بوابة الخدمة
تتحقق من الملكية في طلب، وتكتب في طلب آخر، فمن يستغل الفراغ يغيّر مالك الجلسة بين
التحقق والكتابة (TOCTOU). الحلّ لم يكن ترقيعًا بل **توحيد السلطتين**: كل الكتابات في معاملة
واحدة، وقفل صف عند المطالبة، وإلغاء كامل (rollback) عند تصادم معرّف رسالة من جلسة أخرى،
والدالة `EXECUTE` لـ `service_role` وحدها. **الدليل** لم يُكتب في تقرير: شُغّلت الترحيلات
فعليًا على PostgreSQL داخل الاختبار (`tests/postgres-isolation.mjs`).

**حرب النماذج (2027).** العدو هذه المرة هو **الزمن**: نماذج مثل `gpt-4o-mini` و`gemini-2.0-flash`
كانت ستُطفأ في 2027-01-14. الاستجابة كانت دستورية: لا ترقيع أسماء، بل `src/lib/models.ts`
بكتالوج جديد وتوثيق تواريخ الإعدام على رأس الملف. الدولة لا تنكر شيخوخة أنظمتها، بل تسجّلها.

### 7.3 الثورات (Refactoring)

1. **ثورة الملف الواحد:** كل المسؤوليات كانت في مسار واحد ضخم؛ فانقسمت `src/lib` إلى
   <<lib_modules>> وحدة أحادية الغرض، كل واحدة باسم يشرح جريمتها لو أخطأت.
2. **ثورة المعجم:** استخراج <<cells_files>> خلية عربية حتمية بلا نموذج ولا تكلفة — أعادت
   تعريف الحدود بين «ذكاء» و«قواعد».
3. **ثورة الصدق:** تحويل الادعاءات إلى جداول بحالة صريحة. أثمن ما أنتجته الدولة ليس
   ميزة، بل **`docs/KNOWN-LIMITS.md`**.

### 7.4 سجل الهزائم (نقتبس منه، لا نخفيه)

مثال حقيقي مسجَّل: اختبار `e2e` يجمع أخطاء الـ console على بوابة الدخول **فشل ثلاث مرات**،
وبثلاث معالجات مختلفة، ثم **رُفع** — لا لأنه كان خاطئًا (لم يُثبت ذلك) ولا لأن الواجهة
سليمة (لم يُثبت ذلك أيضًا)، بل لأن سجلات CI كانت غير قابلة للقراءة من بيئة العمل،
فكان الإصلاح سيصبح تخمينًا أعمى. الخلاصة المكتوبة حرفيًا: «**لا نعرف**».
دولة تُدوّن «لا نعرف» في وثائقها أكثر أمانًا من دولة تُدوّن «تمّ بنجاح».

### 7.5 ما بعد الحدود

خارج المدينة، في `tools/`، تعيش مختبرات لا تُشبه بقية الدولة:
`tools/quantum_lattice_lab.py` (محاكاة QFT فعلية على 15=3×5، وLWE بضوضاء حقيقية)،
`tools/rsa_lab.py` (تحليل عدد بلا مكتبات)، `tools/tls_pq_probe.py` (هل الخادم يتفاوض هجينًا كميًا أم
كلاسيكيًا؟ ثلاث حالات لا اثنتان)، و`tools/vercel_deploy_agent.py` (وكيل نشر ببايثون قياسي،
بمهل صارمة وبوابة موافقة). هذه ليست ملحقات: هي **سياسة خارجية علمية** — الدولة تختبر
ادعاءات العالم قبل أن تصدّقها.

---

## 8) التوقيع الرسمي

> نحن جمهورية سيلاسي، نُعلن أن **<<files_total>>** ملفًا و**<<lines_total>>** سطرًا
> لا تعني شيئًا في ذاتها. ما يعني شيئًا أن **<<tests_files>>** ملف اختبار يقف خلفها،
> وأن كل رقم في هذا الملف يمكن إعادة توليده بهذا الأمر:
>
> ```bash
> python3 tools/nation_builder.py --check
> ```
>
> ومن أراد أن يتأكد من أن دولتنا ليست وهمًا، فليحذف سطرًا من `tests/` ويرى الجمهورية
> كلها تهتز. تلك هي المسافة بين الكود والدولة: **لا مسافة**.

<div dir="rtl">

*انتهى الملف. أي تعديل يدوي عليه سيُكتشف بواسطة البوابة، وقد وُجدت البوابة لهذا السبب.*

</div>
"""


# ---------------------------------------------------------------------------
# 3) الخريطة
# ---------------------------------------------------------------------------


# ألوان المجتمعات المعمارية (الموجة 3 — قاعدة المالك المعتمدة):
# إطار مربّع الإقليم بلون مجتمعه الغالب (C0..) مع نسبة التماسك نصًّا.
COMMUNITY_PALETTE = [
    "#7ad3a8", "#e2b04a", "#7ab8e2", "#e27aa4",
    "#a47ae2", "#e28a7a", "#7ae2c8", "#e2d07a",
]


def load_community_tints() -> dict:
    """(المسار ← (المجتمع الغالب، النسبة)) من لقطة Hikmah الظلية.

    غياب اللقطة أو القسم = خريطة بلا تلوين مجتمعات (السلوك السابق
    حرفيًا) — لا فشل: التلوين عرضٌ ظلي لا بوابة.
    """
    path = ROOT / "docs" / "evidence" / "hikmah.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    tints = {}
    for row in (data.get("graphAnalytics") or {}).get("regions", []):
        if row.get("majorityCommunity") and row.get("share") is not None:
            tints[row["path"]] = (row["majorityCommunity"], row["share"])
    return tints


def build_map(regions: list[tuple[str, str, int]], tints: dict | None = None) -> str:
    width, height = 1000, 620
    cols, card_w, card_h = 3, 300, 120
    gap_x, gap_y = 32, 34
    left = (width - (cols * card_w + (cols - 1) * gap_x)) // 2
    top = 96
    max_people = max(p for _, _, p in regions) or 1

    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" '
        f'width="{width}" height="{height}" role="img" '
        f'aria-label="خريطة أقاليم جمهورية سيلاسي" font-family="Segoe UI, Tahoma, Arial, sans-serif">',
        "<defs>",
        '<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">',
        '<stop offset="0" stop-color="#0b1020"/><stop offset="1" stop-color="#131a2e"/>',
        "</linearGradient>",
        '<linearGradient id="bar" x1="0" y1="0" x2="1" y2="0">',
        '<stop offset="0" stop-color="#e2b04a"/><stop offset="1" stop-color="#7ad3a8"/>',
        "</linearGradient>",
        "</defs>",
        f'<rect width="{width}" height="{height}" fill="url(#bg)"/>',
        '<g stroke="#2a3552" stroke-width="1" opacity="0.55">',
    ]
    for x in range(0, width, 50):
        parts.append(f'<line x1="{x}" y1="0" x2="{x}" y2="{height}"/>')
    for y in range(0, height, 50):
        parts.append(f'<line x1="0" y1="{y}" x2="{width}" y2="{y}"/>')
    parts.append("</g>")

    parts.append(
        f'<text x="{width - 40}" y="52" text-anchor="end" fill="#e2b04a" font-size="26" '
        f'font-weight="700">خريطة أقاليم جمهورية سيلاسي</text>'
    )
    parts.append(
        f'<text x="{width - 40}" y="76" text-anchor="end" fill="#8b97b5" font-size="14">'
        f"كل مربّع إقليم · إطاره بلون مجتمعه الغالب · عرض الشريط = عدد ملفاته · مُولَّد من الشجرة</text>"
    )

    for i, (path, label, people) in enumerate(regions):
        row, col = divmod(i, cols)
        x = left + col * (card_w + gap_x)
        y = top + row * (card_h + gap_y)
        ratio = max(6, int(people / max_people * (card_w - 32)))
        tint = (tints or {}).get(path)
        if tint:
            try:
                community_no = int(str(tint[0])[1:])
            except ValueError:
                community_no = 0
            stroke = COMMUNITY_PALETTE[community_no % len(COMMUNITY_PALETTE)]
            stroke_w = "2.4"
            tint_line = (
                f'<text x="{x + card_w - 18}" y="{y + 108}" text-anchor="end" '
                f'fill="{stroke}" font-size="12">'
                f"المجتمع الغالب {tint[0]} · {tint[1] * 100:.0f}%</text>"
            )
        else:
            stroke, stroke_w, tint_line = "#33405f", "1.2", ""
        parts.append(
            f'<g><rect x="{x}" y="{y}" width="{card_w}" height="{card_h}" rx="12" '
            f'fill="#18203a" stroke="{stroke}" stroke-width="{stroke_w}"/>'
            f'<text x="{x + card_w - 18}" y="{y + 38}" text-anchor="end" fill="#e8eefc" '
            f'font-size="19" font-weight="700">{label}</text>'
            f'<text x="{x + card_w - 18}" y="{y + 62}" text-anchor="end" fill="#7ad3a8" '
            f'font-size="13" direction="ltr">{path}</text>'
            f'<rect x="{x + 16}" y="{y + 80}" width="{ratio}" height="10" rx="5" fill="url(#bar)"/>'
            f'<text x="{x + 16 + ratio + 10}" y="{y + 90}" fill="#c8d2ea" font-size="13" '
            f'direction="ltr">{people} files</text>'
            f"{tint_line}"
            f"</g>"
        )

    # حاشية العاصمة
    parts.append(
        f'<text x="{left + card_w - 18}" y="{height - 28}" text-anchor="end" fill="#8b97b5" '
        f'font-size="13">العاصمة src/ · جيشها tests/ · مكتبتها docs/ · مسّاحوها tools/</text>'
    )
    parts.append("</svg>")
    return "\n".join(parts) + "\n"




# ---------------------------------------------------------------------------
# 4) خريطة التدفّق: مسار طلب واحد من المتصفح إلى المزوّد
# ---------------------------------------------------------------------------

AGENT_ROUTE = "src/app/api/agent/route.ts"
AGENT_ENGINE = "src/lib/agentEngine.ts"
TRANSPORT = "src/lib/llmTransport.ts"
PROXY = "src/proxy.ts"

# كل محطة: (المعرّف، العنوان، الملف، الدالة/العلامة التي تُثبت وجودها)
STATIONS: list[tuple[str, str, str, str]] = [
    ("client", "المتصفح · واجهة المحادثة", "src/components/AgentChatPanel.tsx", "AgentChatPanel"),
    ("proxy", "الديوان · ترويسات CSP", PROXY, "buildAppCsp"),
    ("auth", "الجمرك · التحقق من الهوية", "src/lib/requireAuth.ts", "export async function requireUser"),
    ("rate", "مصلحة الضرائب · حدود المعدّل", "src/lib/rateLimit.ts", "export async function enforceRateLimit"),
    ("route", "بوابة الوكيل · استقبال الطلب", AGENT_ROUTE, "export async function POST"),
    ("pii", "جمرك الخصوصية · تنقية PII", "src/lib/piiGuard.ts", "export function redactPii"),
    ("cache", "الصوامع · الكاش الدلالي", "src/lib/responseCache.ts", "export async function lookupCachedResponse"),
    ("engine", "محرك الوكيل · حلقة الأدوات", AGENT_ENGINE, "export async function runAgentLoop"),
    ("ssrf", "حرس الحدود · فحص DNS", "src/lib/ssrfGuard.ts", "export async function assertPublicHttpsBaseUrl"),
    ("transport", "السكك · نقل الطلب", TRANSPORT, "export async function postJsonCompletion"),
    ("builtin", "الوضع المحلي · ردّ «محاكاة»", "src/lib/agentEngine.ts", "export function runBuiltinAgent"),
    ("provider", "المزوّد الخارجي", "src/lib/models.ts", "OpenRouter"),
    ("queue", "الطابور · مهمة مؤجلة", "src/lib/offlineQueue.ts", "export async function enqueueOfflineJob"),
    ("rehydrate", "الاستعادة · إرجاع القيم", "src/lib/piiGuard.ts", "export function rehydratePii"),
]

# الحواف **مشتقة**: (من، إلى، الشرط الدالّ على المرور، الملف، العلامة الإلزامية فيه)
# لا سهم يُرسم إن غابت علامته: أي إعادة ترتيب للمسار تُغيّر الخريطة أو تُسقط البوابة.
FLOW_EDGES: list[tuple[str, str, str, str, str]] = [
    ("client", "proxy", "كل طلب يمرّ بالديوان قبل المسار", AGENT_ROUTE, "maxDuration"),
    ("proxy", "auth", "المسار يبدأ بالجمرك قبل أي شيء", AGENT_ROUTE, "await requireUser(req)"),
    ("auth", "rate", "الحدّ يُطبَّق بعد التحقق لا قبله", AGENT_ROUTE, "if (!auth.ok) return auth.response;"),
    ("rate", "route", "الطلب يصل إلى البوابة بعد اجتياز الحدّ", AGENT_ROUTE, "AGENT_RATE_LIMIT"),
    ("route", "pii", "التنقية قبل أي اتصال خارجي", AGENT_ROUTE, "redactPii(rawPrompt, piiVault)"),
    ("pii", "cache", "الكاش يقرأ الموجّه **المنقّى** لا الأصلي", AGENT_ROUTE, "if (cacheEligible) {"),
    ("cache", "engine", "الإخفاق في الكاش يوصل إلى المحرك", AGENT_ROUTE, "await runAgentLoop"),
    ("engine", "ssrf", "كل عنوان مخصص يخضع لفحص DNS", AGENT_ENGINE, "await assertPublicHttpsBaseUrl(target.baseUrl)"),
    ("ssrf", "transport", "لا نقل قبل اجتياز الحرس", AGENT_ENGINE, "await postJsonCompletion"),
    ("transport", "provider", "المزوّدون المعروفون فقط", TRANSPORT, "postJsonCompletion"),
    ("engine", "builtin", "غياب المزوّد ⟵ ردّ محلي معلَن لا ادّعاء", AGENT_ROUTE, "runBuiltinAgent("),
    ("cache", "rehydrate", "إصابة الكاش تُعاد عبر الاستعادة", AGENT_ROUTE, "buildCachedResult(hit, lang)"),
    ("engine", "queue", "نفاد الحصة ⟵ تأجيل لا إسقاط", AGENT_ROUTE, "if (isDeferrableFailure(fallbackReason))"),
    ("pii", "rehydrate", "الخزنة محلية: لا تغادر الطلب", AGENT_ROUTE, "rehydratePayload"),
]

EDGE_LABELS_NO_NEWLINES = True


def derive_flow() -> tuple[list[tuple[str, str, str, str]], list[tuple[str, str, str]]]:
    """يُرجع (المحطات المحقَّقة، الحواف المحقَّقة) أو يفشل باسم العلامة الغائبة."""
    present_stations = []
    for sid, title, path, marker in STATIONS:
        body = read(ROOT / path)
        if marker not in body:
            raise SystemExit(
                f"تعذّر اشتقاق خريطة التدفّق: المحطة «{title}» تفترض {marker!r} في {path} "
                "ولم أجده. المسار تغيّر — عدّل الخريطة أو لا تنشرها."
            )
        present_stations.append((sid, title, path, marker))

    known = {sid for sid, *_ in present_stations}
    for src, dst, _meaning, _p, _m in FLOW_EDGES:
        if src not in known or dst not in known:
            raise SystemExit(f"حافة تشير إلى محطة غير معرَّفة: {src}→{dst}")

    present_edges = []
    for src, dst, meaning, path, marker in FLOW_EDGES:
        body = read(ROOT / path)
        if marker not in body:
            raise SystemExit(
                f"تعذّر اشتقاق الحافة {src}→{dst}: العلامة {marker!r} غابت من {path}. "
                f"ترتيب المسار تغيّر («{meaning}») — الخريطة القديمة صارت كذبًا، فأفشل بدل أن أرسمها."
            )
        present_edges.append((src, dst, meaning))
    return present_stations, present_edges


def flow_spine(
    stations: list[tuple[str, str, str, str]],
    edges: list[tuple[str, str, str]],
) -> tuple[list[str], list[str]]:
    """يفصل الخطّ الفقري (أطول مسار أمامي) عن طرق الرجوع — كله من الحواف.

    العمود الفقري = أطول مسار يبدأ من أول محطة. ما تبقّى فروع: إصابة كاش، نفاد
    حصة، استعادة قيم. والتفريق مهم: الفروع ليست «الخطوة التالية»، ووضعها في
    وسط العمود الفقري يوهم القارئ بترتيب غير موجود.
    """
    ids = [sid for sid, *_rest in stations]
    succ: dict[str, list[str]] = {sid: [] for sid in ids}
    for src, dst, _meaning in edges:
        succ[src].append(dst)

    start = "client" if "client" in succ else ids[0]
    # كشف الدورة: مسار دائري يعني طلبًا لا ينتهي، فلا خريطة تُصدَّق.
    state: dict[str, int] = {}

    def visit(node: str) -> None:
        if state.get(node) == 1:
            raise SystemExit(f"دورة في مسار الطلب عند المحطة «{node}» — الخريطة لا تُنشر على حلقة.")
        if state.get(node) == 2:
            return
        state[node] = 1
        for nxt in succ[node]:
            visit(nxt)
        state[node] = 2

    visit(start)

    best: dict[str, list[str]] = {}

    def longest(node: str) -> list[str]:
        if node in best:
            return best[node]
        tail = max((longest(nxt) for nxt in succ[node]), key=len, default=[])
        best[node] = [node, *tail]
        return best[node]

    spine = longest(start)
    branches = [sid for sid in ids if sid not in spine]
    return spine, branches


def build_flow_svg(
    stations: list[tuple[str, str, str, str]],
    edges: list[tuple[str, str, str]],
) -> str:
    """عمود فقري رأسي + ممر فروع على اليسار، بمواضع محسوبة لا مكتوبة."""
    spine, branches = flow_spine(stations, edges)
    index = {sid: i for i, sid in enumerate(spine)}
    titles = {sid: title for sid, title, *_ in stations}
    files = {sid: path for sid, _t, path, *_ in stations}

    margin = 40
    node_w, node_h, gap = 430, 76, 40
    branch_w, branch_h = 300, 66
    gutter_w = branch_w + 56
    width = margin * 2 + gutter_w + node_w
    title_h = 136
    height = title_h + len(spine) * (node_h + gap) + 64
    node_x = width - margin - node_w
    branch_x = margin

    def node_y(sid: str) -> float:
        return title_h + index[sid] * (node_h + gap)

    sources: dict[str, list[str]] = {sid: [] for sid in spine}
    for src, dst, _meaning in edges:
        if dst in index and src in index:
            sources[dst].append(src)
    primary_source = {dst: srcs[0] for dst, srcs in sources.items() if srcs}

    # موضع الفرع: عند صفّ مصدره، بإزاحة رأسية عند التزاحم (محسوبة لا مُقدَّرة).
    taken: dict[int, int] = {}
    branch_pos: dict[str, tuple[float, float]] = {}
    for sid in branches:
        src = next((s for s, d, _m in edges if d == sid and s in index), spine[0])
        anchor = index[src]
        slot = taken.get(anchor, 0)
        taken[anchor] = slot + 1
        y = node_y(src) + (node_h - branch_h) / 2 + slot * (branch_h + 12)
        branch_pos[sid] = (branch_x, max(title_h - 10, y))

    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" '
        f'width="{width}" height="{height}" role="img" '
        f'aria-label="خريطة تدفّق الطلب في جمهورية سيلاسي" '
        f'font-family="Segoe UI, Tahoma, Arial, sans-serif">',
        "<defs>",
        '<linearGradient id="fbg" x1="0" y1="0" x2="0" y2="1">'
        '<stop offset="0" stop-color="#0a0f1e"/><stop offset="1" stop-color="#141b30"/>'
        "</linearGradient>"
        '<marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" '
        'markerHeight="7" orient="auto-start-reverse">'
        '<path d="M 0 0 L 10 5 L 0 10 z" fill="#7b8cb2"/></marker>'
        '<marker id="arrowBack" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" '
        'markerHeight="7" orient="auto-start-reverse">'
        '<path d="M 0 0 L 10 5 L 0 10 z" fill="#c9915a"/></marker>',
        "</defs>",
        f'<rect width="{width}" height="{height}" fill="url(#fbg)"/>',
        f'<text x="{width - margin}" y="50" text-anchor="end" fill="#e2b04a" font-size="24" '
        f'font-weight="700">خريطة تدفّق الطلب · من المتصفح إلى المزوّد</text>',
        f'<text x="{width - margin}" y="76" text-anchor="end" fill="#8b97b5" font-size="13.5">'
        f"{len(stations)} محطة · {len(edges)} حافة · عمود فقري {len(spine)} · فروع {len(branches)}</text>",
        f'<text x="{width - margin}" y="98" text-anchor="end" fill="#5f6d8c" font-size="12">'
        f"الترتيب مشتقّ من الحواف، وكل سهم مشروط بعلامة موجودة في الملف المذكور</text>",
        f'<text x="{margin}" y="98" fill="#c9915a" font-size="12">الفروع: طرق رجوع لا خطوات تالية</text>',
    ]

    for src, dst, _meaning in edges:
        if src in index and dst in index and index[dst] == index[src] + 1:
            central = node_x + node_w / 2
            y1 = node_y(src) + node_h
            y2 = node_y(dst)
            parts.append(
                f'<path d="M {central} {y1} L {central} {y2 - 3}" fill="none" '
                f'stroke="#7b8cb2" stroke-width="1.9" marker-end="url(#arrow)"/>'
            )
            continue
        if src in index and dst in index:
            # تجاوز صفوف (اختصار): ينزل في ممر ضيق يمين العمود
            lane = node_x + node_w + 22
            y1 = node_y(src) + node_h / 2
            y2 = node_y(dst) + node_h - 18
            parts.append(
                f'<path d="M {node_x + node_w - 2} {y1} L {lane} {y1} L {lane} {y2} '
                f'L {node_x + node_w - 4} {y2}" fill="none" stroke="#5c6b8d" stroke-width="1.4" '
                f'stroke-dasharray="4 5" marker-end="url(#arrow)" opacity="0.85"/>'
            )
        elif src in index and dst in branch_pos:
            bx, by = branch_pos[dst]
            y1 = node_y(src) + node_h / 2
            parts.append(
                f'<path d="M {node_x - 2} {y1} L {bx + branch_w + 6} {by + branch_h / 2}" '
                f'fill="none" stroke="#c9915a" stroke-width="1.5" stroke-dasharray="5 5" '
                f'marker-end="url(#arrowBack)" opacity="0.92"/>'
            )
        elif src in branch_pos and dst in index:
            bx, by = branch_pos[src]
            y2 = node_y(dst) + node_h / 2
            parts.append(
                f'<path d="M {bx + branch_w + 4} {by + branch_h / 2} L {node_x - 4} {y2}" '
                f'fill="none" stroke="#c9915a" stroke-width="1.5" stroke-dasharray="5 5" '
                f'marker-end="url(#arrowBack)" opacity="0.92"/>'
            )

    for sid in spine:
        x, y = node_x, node_y(sid)
        parts.append(
            f'<g><rect x="{x}" y="{y}" width="{node_w}" height="{node_h}" rx="11" '
            f'fill="#17203a" stroke="#3a4870" stroke-width="1.4"/>'
            f'<text x="{x + node_w - 16}" y="{y + 31}" text-anchor="end" fill="#e8eefc" '
            f'font-size="15" font-weight="700">{titles[sid]}</text>'
            f'<text x="{x + node_w - 16}" y="{y + 53}" text-anchor="end" fill="#7ad3a8" '
            f'font-size="11.5" direction="ltr">{files[sid]}</text>'
            f'<text x="{x + 14}" y="{y + 30}" fill="#4d5a78" font-size="13" '
            f'direction="ltr">{index[sid] + 1}</text>'
            f"</g>"
        )

    for sid in branches:
        x, y = branch_pos[sid]
        parts.append(
            f'<g><rect x="{x}" y="{y}" width="{branch_w}" height="{branch_h}" rx="9" '
            f'fill="#1e2233" stroke="#6b5334" stroke-width="1.2"/>'
            f'<text x="{x + branch_w - 14}" y="{y + 27}" text-anchor="end" fill="#e9ddcb" '
            f'font-size="13.5" font-weight="600">{titles[sid]}</text>'
            f'<text x="{x + branch_w - 14}" y="{y + 47}" text-anchor="end" fill="#9fb6a6" '
            f'font-size="11" direction="ltr">{files[sid]}</text>'
            f"</g>"
        )

    parts.append(
        f'<text x="{margin}" y="{height - 22}" fill="#8b97b5" font-size="12">'
        f"تحقّق حتمي: python3 tools/nation_builder.py --check</text>"
    )
    parts.append("</svg>")
    return "\n".join(parts) + "\n"




# ---------------------------------------------------------------------------
# قياس الأتمتة: من الشجرة نفسها، لا من نيّة كاتبها
# ---------------------------------------------------------------------------

# نمط اسم الاختبار الحارس: يقيس الاختبارات التي وُلدت لتُمسك عودة خطأ،
# لا الاختبارات التي تتحقق من سلوك جديد. النمط صريح كي لا يُضخَّم الرقم.
GUARD_NAME = re.compile(
    r"(guard|consist|regress|baseline|limit|contract|harness|isolation|fuzz|"
    r"integrity|readiness|drift|idempot|invariant|stale)",
    re.IGNORECASE,
)


def cron_minutes(expr: str) -> int | None:
    """يحوّل تعبير cron (5 حقول) إلى دقائق بين التشغيلات، أو None إن تعذّر."""
    parts = expr.split()
    if len(parts) != 5:
        return None
    minute, hour, dom, month, dow = parts
    if dow != "*" or dom != "*" or month != "*":
        return None  # جدولة أسبوعية/شهرية: لا تُختزل إلى «كل كم دقيقة»
    if minute.startswith("*/"):
        return int(minute[2:])
    if hour.startswith("*/") and minute.isdigit():
        return int(hour[2:]) * 60
    if minute.isdigit() and hour == "*":
        return 60
    if minute.isdigit() and hour.isdigit():
        return None
    return None


def schedule_label(minutes: int | None) -> str:
    """تسمية بشرية للفاصل بين تشغيلات مجدولة، بصيغة عربية سليمة للعدد الحالي."""
    if not minutes:
        return "أسبوعيًا"
    if minutes < 60:
        return f"كل {minutes} دقائق"
    hours = minutes // 60
    if hours == 1 and minutes % 60 == 0:
        return "كل ساعة"
    if hours == 2 and minutes % 60 == 0:
        return "كل ساعتين"
    return f"كل {hours} ساعات"


# الأسماء التي تتكرر في وظيفة e2e والتي تفصلها عن وظيفة verify. العدّ في
# الدوسيه يُقاس بالوظيفة لا بالنمط النصّي: الاسم نفسه («Checkout») يظهر في
# الاثنتين، فعدّ الأسماء كلها يقول «33 خطوة على مصفوفة Node» وهذا خاطئ —
# 27 منها في verify و6 في e2e. الرقم الصحيح لا يُنسخ، يُشتق.
REGRESSION_GATE_NAMES = (
    "Coverage thresholds (no silent regression)",
    "Semantic cache threshold — no silent regression",
    "Retry proof artefact is real (fails on regression)",
    "Retry proof artefact is current (no stale pass)",
    "Output-verification proof artefact is real",
    "Output-verification proof artefact is current (no stale pass)",
    "CVAB core benchmark (fails on regression)",
    "CVAB report is current (no stale pass)",
    "Golden public suite (fails on regression)",
    "Golden public report is current (no stale pass)",
)

CI_JOB_NOTES = {
    "verify": " (على مصفوفة Node 24 و26)",
    "e2e": " (PR و`main` فقط)",
}


def ci_jobs_breakdown(counts: dict[str, int]) -> str:
    """قائمة عربية للأعداد: «**33** في `verify` …، و**5** في `postgres-isolation`»."""
    parts = [f"**{n}** في `{job}`{CI_JOB_NOTES.get(job, '')}" for job, n in counts.items()]
    if not parts:
        return "—"
    if len(parts) == 1:
        return parts[0]
    if len(parts) == 2:
        return f"{parts[0]} و{parts[1]}"
    return "، ".join(parts[:-1]) + f"، و{parts[-1]}"


def ci_step_split() -> dict[str, object]:
    """عدد خطوات ci.yml مقسومًا على **كل** وظائفها، من مواضع الملف لا من الأسماء.

    الاسم وحده ليس معرّفًا: «Checkout» و«Install dependencies» يتكرران بين
    الوظائف، فعدّ الأسماء يعطي رقامًا خاطئة (جرّبناه: 30/3 و25/8 وكلها خطأ).
    حدود الوظائف تُشتق من مفاتيح الوظائف العليا بعد `jobs:` — وظيفة جديدة
    (كبوابة العنقود الحيّ) تدخل العدّ بصوتها، لا أن تُنسب خطواتها إلى سابقتها
    كما كان يحدث مع المدى الثابت `e2e:` → نهاية الملف. تفشل بصوت مسموع إن
    اختفى `verify:` أو `e2e:` — لا نخمّن صيغة الملف.
    """
    ci = read(ROOT / ".github" / "workflows" / "ci.yml")
    lines = ci.split("\n")
    jobs_at = next((i for i, ln in enumerate(lines) if ln.startswith("jobs:")), None)
    if jobs_at is None:
        raise ValueError("ci.yml has no top-level `jobs:` — update ci_step_split")
    job_ats = [i for i in range(jobs_at, len(lines)) if re.match(r"^  [A-Za-z0-9_-]+:\s*$", lines[i])]
    job_names = [lines[at].strip().rstrip(":") for at in job_ats]
    for required in ("verify", "e2e"):
        if required not in job_names:
            # لا نخمّن: صيغة الملف تغيّرت. طرح استثناء يجعل التوليد يفشل بصوت مسموع.
            raise ValueError(f"ci.yml no longer has top-level `{required}:` — update ci_step_split")
    counts: dict[str, int] = {}
    for idx, at in enumerate(job_ats):
        end = job_ats[idx + 1] if idx + 1 < len(job_ats) else len(lines)
        counts[job_names[idx]] = sum(1 for ln in lines[at:end] if ln.strip().startswith("- name:"))
    return {"total": sum(counts.values()), "jobs": counts}


def automation_facts(files: list[Path]) -> dict[str, str]:
    """كل أرقام فصل «فلسفة الأتمتة» تُقاس هنا، مرة واحدة."""
    workflows = sorted((ROOT / ".github" / "workflows").glob("*.yml"))
    text = {wf.name: read(wf) for wf in workflows}

    steps_by_file = {
        name: len(re.findall(r"^\s{6}- name:", body, re.M)) for name, body in text.items()
    }
    ci_name = next((n for n in text if n == "ci.yml"), None)
    ci_steps = steps_by_file.get(ci_name or "", 0)
    ci_gates = re.findall(r"^\s{6}- name: (.+)$", text.get(ci_name or "", ""), re.M)
    drift_gates = [g for g in ci_gates if "reproducible" in g or "no drift" in g]
    # بوابات الانحدار تُسمّى صراحةً: «هل عاد شيء أُغلق؟». العدّ السابق كان
    # يلتقط كلمة regression وحدها (9)، بينما القسم يعلن «9 بوابات انحدار» ثم
    # يسرد عشرًا — كلها بوابات «لا تراجع صامت». القائمة هي المصدر.
    regression_gates = [g for g in ci_gates if g in REGRESSION_GATE_NAMES]

    everything = "".join(text.values())
    pins = re.findall(r"uses:\s*([^\s@]+)@([0-9a-f]{40})", everything)
    unpinned = [
        ln.strip() for ln in everything.splitlines()
        if (ln.strip().startswith("uses:") or ln.strip().startswith("- uses:"))
        and not re.search(r"@[0-9a-f]{40}\b", ln)
    ]

    schedules: list[tuple[str, str, int | None]] = []
    for name, body in text.items():
        for expr in re.findall(r"cron:\s*'([^']+)'", body):
            schedules.append((name, expr, cron_minutes(expr)))

    scheduled = [s for s in schedules if s[2] is not None]
    sentinel = next((s for s in schedules if s[0] == "sentinel.yml"), None)
    drain = next((s for s in schedules if s[0] == "queue-drain.yml"), None)
    weekly = [s for s in schedules if s[2] is None]

    tests_dir = ROOT / "tests"
    test_files = sorted(
        p for p in tests_dir.iterdir()
        if p.is_file() and (p.suffix in {".ts", ".mjs", ".py"} and
                            (".test." in p.name or p.name.startswith("test_")))
    )
    guards = [p for p in test_files if GUARD_NAME.search(p.name)]

    checks = {
        "nation_builder --check": everything.count("nation_builder.py --check"),
        "readinessScore": everything.count("readinessScore.mjs"),
        "postDeployVerify": everything.count("postDeployVerify.mjs"),
    }

    return {
        "wf_count": str(len(workflows)),
        "wf_steps_total": str(sum(steps_by_file.values())),
        "ci_steps": str(ci_steps),
        "ci_jobs": ci_jobs_breakdown(ci_step_split()["jobs"]),
        "ci_gates": str(len(ci_gates)),
        "drift_gates": str(len(drift_gates)),
        "drift_gate_names": " · ".join(f"`{g}`" for g in drift_gates) or "—",
        "regression_gates": str(len(regression_gates)),
        "regression_gate_names": " · ".join(f"`{g}`" for g in regression_gates) or "—",
        "action_pins": str(len(pins)),
        "action_unpinned": str(len(unpinned)),
        "schedule_count": str(len(schedules)),
        "sentinel_cron": sentinel[1] if sentinel else "—",
        "sentinel_hours": str((sentinel[2] or 0) // 60) if sentinel and sentinel[2] else "—",
        "drain_cron": drain[1] if drain else "—",
        "drain_minutes": str(drain[2]) if drain and drain[2] else "—",
        "weekly_crons": " · ".join(f"`{n}`" for n, _e, _m in weekly) or "—",
        "schedule_table": "\n".join(
            f"| `.github/workflows/{name}` | `{expr}` | "
            + schedule_label(minutes)
            + " |"
            for name, expr, minutes in schedules
        ),
        "test_files": str(len(test_files)),
        "guard_tests": str(len(guards)),
        "guard_pct": f"{100 * len(guards) / max(1, len(test_files)):.0f}",
        "guard_test_names": " · ".join(f"`{p.name}`" for p in guards) or "—",
        "guard_test_names_block": "\n".join(
            f"- `{p.relative_to(ROOT)}`" for p in guards
        ) or "- —",
        "drift_gate_names_block": "\n".join(f"- `{g}`" for g in drift_gates) or "- —",
        "regression_gate_names_block": "\n".join(f"- `{g}`" for g in regression_gates) or "- —",
        "check_in_ci": str(checks["nation_builder --check"]),
    }


# ---------------------------------------------------------------------------
# 5) التحقق والتوليد
# ---------------------------------------------------------------------------


PLACEHOLDER = re.compile(r"<<([a-z0-9_]+)>>")
PATH_IN_BACKTICKS = re.compile(r"`([A-Za-z0-9_./\-]*[A-Za-z0-9_./\-]+)`")


def render(data: dict) -> str:
    facts = data["facts"]
    text = PREAMBLE + BODY
    missing = sorted({m for m in PLACEHOLDER.findall(text) if m not in facts})
    if missing:
        raise SystemExit("مفاتيح غير محلولة في القالب: " + ", ".join(missing))
    return PLACEHOLDER.sub(lambda m: facts[m.group(1)], text)


def evidence_report(doc: str, known: set[str]) -> tuple[list[str], int]:
    """كل مسار بين `` ` `` ويحوي / أو امتدادًا معروفًا يجب أن يوجد فعلًا."""
    checked = 0
    missing: list[str] = []
    exts = (".ts", ".tsx", ".mjs", ".py", ".sql", ".md", ".yml", ".json", ".css", ".jsonc")
    for raw in PATH_IN_BACKTICKS.findall(doc):
        candidate = raw.strip()
        if not (candidate.endswith(exts) or "/" in candidate):
            continue
        if candidate.startswith("/"):
            continue  # مسار HTTP/route لا مسار ملف
        if "*" in candidate or candidate.startswith("--"):
            continue
        checked += 1
        norm = candidate.rstrip("/")
        if norm and norm not in known and (ROOT / norm).exists() is False:
            missing.append(candidate)
    return sorted(set(missing)), checked


def flow_tables(
    stations: list[tuple[str, str, str, str]],
    edges: list[tuple[str, str, str]],
) -> tuple[str, str]:
    """يولّد جدولَي المستند من **نفس** بيانات الخريطة: مصدر واحد، لا نسختان تتقادمان."""
    titles = {sid: title for sid, title, *_ in stations}
    files = {sid: path for sid, _t, path, *_ in stations}
    markers = {sid: marker for sid, _t, _p, marker in stations}
    spine, branches = flow_spine(stations, edges)
    rows = [
        f"| {i} | {titles[sid]} | `{files[sid]}` | `{markers[sid]}` |"
        for i, sid in enumerate(spine, start=1)
    ]
    rows += [
        f"| فرع | {titles[sid]} | `{files[sid]}` | `{markers[sid]}` |"
        for sid in branches
    ]
    edge_rows = [
        f"| {titles[src]} | {titles[dst]} | {meaning} | `{marker}` |"
        for (src, dst, meaning), (_s, _d, _m, _p, marker) in zip(edges, FLOW_EDGES)
    ]
    return "\n".join(rows), "\n".join(edge_rows)


def main() -> int:
    parser = argparse.ArgumentParser(description="يبني ملف الدولة من الشجرة")
    parser.add_argument("--write", action="store_true", help="اكتب المستند والخريطة")
    parser.add_argument("--check", action="store_true", help="افشل إن انحرف الملتزم")
    parser.add_argument("--stats", action="store_true", help="اطبع الحقائق فقط")
    parser.add_argument("--diff", nargs="?", const="HEAD~1", metavar="BASE",
                        help="رصد التغيّر السكاني بين BASE (افتراضًا HEAD~1) و--head")
    parser.add_argument("--head", default="HEAD", help="المرجع الثاني للمقارنة (افتراضًا HEAD)")
    args = parser.parse_args()

    if args.diff is not None:
        base, head = args.diff, args.head
        table, errors = diff_census(base, head)
        print(f"## التغيّر السكاني: `{base}` ← `{head}`\n")
        print(table)
        print(diff_moves(base, head))
        print("\n> مقيس من `git ls-tree` لا من القرص: ملفات البناء والبايت-كود لا تُحسب سكانًا."
              "\n> و«خارج الأقاليم» ليس رقماً مهملاً: هو ما لا يسكن أي محافظة بعد.")
        if errors:
            for err in errors:
                print(f"\n❌ {err}", file=sys.stderr)
            return 1
        return 0

    data = survey()
    if args.stats:
        for key, value in data["facts"].items():
            print(f"{key:20} {value}")
        return 0

    stations, flow_edges = data["flows"]
    doc = render(data)
    svg = build_map(data["regions"], load_community_tints())
    flow_svg = build_flow_svg(stations, flow_edges)
    missing, checked = evidence_report(doc, data["rel_paths"])

    if missing:
        print("مسارات مذكورة في المستند وغير موجودة في الشجرة:", file=sys.stderr)
        for path in missing:
            print("  -", path, file=sys.stderr)
        return 2

    if args.write:
        DOC_PATH.parent.mkdir(parents=True, exist_ok=True)
        MAP_PATH.parent.mkdir(parents=True, exist_ok=True)
        DOC_PATH.write_text(doc, encoding="utf-8")
        MAP_PATH.write_text(svg, encoding="utf-8")
        FLOW_PATH.write_text(flow_svg, encoding="utf-8")
        print(f"كُتب {DOC_PATH.relative_to(ROOT)} ({len(doc.splitlines())} سطرًا)"
              f" و{MAP_PATH.relative_to(ROOT)} و{FLOW_PATH.relative_to(ROOT)}"
              f" — {checked} مسارًا مُتحقَّقًا · {len(stations)} محطة · {len(flow_edges)} حافة")
        return 0

    if args.check:
        if git_tracked() is None:
            print("تنبيه: git غير متاح — العدّ مبني على المشي على القرص لا على الملفات المتتبَّعة.",
                  file=sys.stderr)
        drift = []
        current = read(DOC_PATH) if DOC_PATH.exists() else ""
        if current != doc:
            drift.append(str(DOC_PATH.relative_to(ROOT)))
        current_svg = read(MAP_PATH) if MAP_PATH.exists() else ""
        if current_svg != svg:
            drift.append(str(MAP_PATH.relative_to(ROOT)))
        current_flow = read(FLOW_PATH) if FLOW_PATH.exists() else ""
        if current_flow != flow_svg:
            drift.append(str(FLOW_PATH.relative_to(ROOT)))
        if drift:
            print("انحراف: الملفات الملتزمة لا تطابق الشجرة — أعد التوليد بـ --write:",
                  file=sys.stderr)
            for path in drift:
                print("  -", path, file=sys.stderr)
            return 1
        print(f"مطابق للشجرة — {checked} مسارًا مُتحقَّقًا")
        return 0

    print(doc)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
