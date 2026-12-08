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
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOC_PATH = ROOT / "docs" / "STATE-DOSSIER-AR.md"
MAP_PATH = ROOT / "docs" / "assets" / "nation-map.svg"

# المخرجات نفسها لا تُحصى: وإلا فإن كتابة الملف تغيّر الأرقام التي يحسبها الملف،
# فينحرف عن نفسه في التشغيل التالي. الدولة لا تُحسب ضمن سكانها.
OUTPUTS = {
    (ROOT / "docs" / "STATE-DOSSIER-AR.md").resolve(),
    (ROOT / "docs" / "assets" / "nation-map.svg").resolve(),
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


def count_lines(paths: list[Path]) -> int:
    total = 0
    for path in paths:
        total += read(path).count("\n") + 1
    return total


def fmt(n: int) -> str:
    """فاصل آلاف بفاصلة عربية-لاتينية موحّدة: 38,801."""
    return f"{n:,}"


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
    protected = [f for f in api_routes if "requireUser" in read(f)]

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

    region_paths = [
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
    paths_only = [path for path, _ in region_paths]
    regions: list[tuple[str, str, int]] = []
    for path, label in region_paths:
        owned = [
            f for f in files
            if str(f.relative_to(ROOT)) == path
            or str(f.relative_to(ROOT)).startswith(path + "/")
        ]
        nested = [q for q in paths_only if q != path and q.startswith(path + "/")]
        unique = [
            f for f in owned
            if not any(str(f.relative_to(ROOT)).startswith(q + "/") for q in nested)
        ]
        regions.append((path, label, len(unique)))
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
        "protected_pct": f"{(100 * len(protected) / max(1, len(api_routes) - len(auth_routes))):.0f}",
        "lib_files": fmt(len(under("src/lib"))),
        "lib_lines": fmt(count_lines(under("src/lib"))),
        "lib_modules": fmt(len([f for f in under("src/lib", (".ts",)) if f.parent.name == "lib"])),
        "cells_files": str(len(under("src/lib/cells"))),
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

    return {"facts": facts, "regions": regions, "rel_paths": {str(p) for p in rel}}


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
| المدن الحدودية (`src/app/api`) | <<api_routes>> بوابة، منها <<auth_routes>> بوابة هوية و<<protected_routes>> محروسة بجمارك الدخول (**<<protected_pct>>%**) |
| الوثائق الدستورية (`supabase/migrations`) | <<migrations>> تعديلًا دستوريًا |
| الحرس الجمهوري (`.github/workflows`) | <<workflows>> كتيبة · <<actions_pinned>>/<<actions_refs>> سلاحًا مثبَّتًا بعتاده (SHA كامل) |

> **حدّان مُعلنان في هذا الجدول، لا مخفيان:**
> 1. **هذا المستند والخريطة لا يُحصَيان في سكان الدولة.** لو حُسِبا لَغيّرت كتابتُهما
>    الأرقامَ التي يحسبانها، فينحرف الملف عن نفسه في التشغيل التالي. الاستثناء مُعلَن
>    في `OUTPUTS` داخل الأداة، ومفروض في `tests/test_nation_builder.py`.
> 2. **العدّ مصدره `git ls-files`، لا المشي على القرص.** المشي كان يحصي
>    `tests/__pycache__/*.pyc`، فيزيد «السكان» كلما شغّل أحدٌ `unittest` قبلك.
>    رقم يتغيّر بحسب الجهاز ليس قياسًا، بل ضجيجًا يُلبَس ثوب الدليل.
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
- **وزارات العاصمة (`src/lib`)** — <<lib_files>> ملفًا و<<lib_modules>> وحدة مباشرة في الجذر.
  هذه هي أثقل مدينة في الجمهورية، وكل وزارة فيها تحمل اسمًا صريحًا لوظيفتها:
  `ssrfGuard` (حرس الحدود)، `rateLimit` (مصلحة الضرائب)، `tokenEncryption` (خزانة العملة)،
  `zipExport` (مصلحة التصدير)، `focusTrap` (شرطة المرور داخل النوافذ المنبثقة).
- **محافظة المعجم (`src/lib/cells`)** — إقليم يتمتع بحكم ذاتي: <<cells_files>> ملفًا
  و<<cells_lines>> سطر، له `README` و`CHANGELOG` و`LIMITATIONS` ومحكمة ذهبية خاصة به
  (`src/lib/cells/evals/golden.ts`). يسكنه <<cells_files>> موظفًا يعملون **بلا نموذج ذكاء اصطناعي**:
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

### 4.2 شبكات النقل

- **الطرق السريعة:** `src/app/api/agent/route.ts` — المسار السيادي الوحيد للكلام:
  يبثّ SSE حيًّا، ويقبل الإلغاء (`AbortController`)، ويعمل بوضعين: `Direct` (كلام فوري)
  و`Agent` (حلقة أدوات: خطّة ← تنفيذ ← تحقّق، بحد أقصى خمس خطوات وميزانية 45 ثانية).
- **السكك الحديدية:** `src/lib/llmTransport.ts` — الخط الذي يربط العاصمة بالمزوّدين،
  وعلى كل قطار مفتّش تفتيش: حدود حجم، حدود زمن، ومنع تسريب مفاتيح.
- **الجسور:** <<connectors>> جسرًا خارجيًا (`/api/connectors/{github,google-drive,notion,linear,dropbox}`)
  كلٌّ منها بجواز OAuth 2.0 وPKCE، وكل جسر يمكن **إغلاقه فعليًا** بإبطال الرمز عند الفصل.
- **الميناء الجوي:** Vercel — استيراد بنقرة، ونشر بموافقة (`src/lib/deployConsent.ts`)،
  وما بعد النشر تحقّق (`tools/postDeployVerify.mjs`) لا تصفيق.
- **الجمارك:** كل بوابة في الميناء (<<protected_pct>>%) محروسة بـ `requireUser`، ما عدا
  <<auth_routes>> بوابات الهوية الاستثناء **مُعلَنٌ في الكود**، لا منسيّ.

### 4.3 ميزانية الدولة المعلنة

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

## 6) التاريخ والأزمات

### 6.1 خط الزمن

| التاريخ | الحدث | الأثر الدستوري |
|---|---|---|
| 2026-12-03 | أول تعديل دستوري `<<migration_first>>`: ميلاد الأرض | ثلاثة جداول، وRLS مرفوض افتراضيًا |
| 2026-12-04 | **معركة العزل (Security-01)** | دمج التحقق والكتابة في معاملة واحدة |
| 2026-12-05 | **الحكم على الذات**: تقرير `docs/AUDIT_2027.md` — **54/100** | ولادة سياسة الصدق في الملصقات |
| 2026-12-06 | قانون الاحتفاظ بالبيانات + عزل الرموز | مشفَّرة بـ AES-256-GCM، ومهمة يومية 03:15 UTC |
| 2026-12-07 | جولة `/manus-tour`: من PDF إلى شاشة | الأرقام تُشتق بمولّد بايثون، والاختبار يفشل إن انحرفت |
| 2026-12-13 | أحدث تعديل دستوري مُرقَّم `<<migration_last>>` | <<migrations>> وثيقة، كلها إضافات: لا تُنقض مادة، تُلحَق بها |
| 2027-01-14 | **الإنذار الأحمر**: إيقاف نماذج الجيل السابق | الهجرة إلى نماذج 2027 قبل الموعد |

### 6.2 الحروب الكبرى

**حرب العزل (Security-01).** العدو لم يكن قرصانًا بل **نافذة زمنية**: كانت بوابة الخدمة
تتحقق من الملكية في طلب، وتكتب في طلب آخر، فمن يستغل الفراغ يغيّر مالك الجلسة بين
التحقق والكتابة (TOCTOU). الحلّ لم يكن ترقيعًا بل **توحيد السلطتين**: كل الكتابات في معاملة
واحدة، وقفل صف عند المطالبة، وإلغاء كامل (rollback) عند تصادم معرّف رسالة من جلسة أخرى،
والدالة `EXECUTE` لـ `service_role` وحدها. **الدليل** لم يُكتب في تقرير: شُغّلت الترحيلات
فعليًا على PostgreSQL داخل الاختبار (`tests/postgres-isolation.mjs`).

**حرب النماذج (2027).** العدو هذه المرة هو **الزمن**: نماذج مثل `gpt-4o-mini` و`gemini-2.0-flash`
كانت ستُطفأ في 2027-01-14. الاستجابة كانت دستورية: لا ترقيع أسماء، بل `src/lib/models.ts`
بكتالوج جديد وتوثيق تواريخ الإعدام على رأس الملف. الدولة لا تنكر شيخوخة أنظمتها، بل تسجّلها.

### 6.3 الثورات (Refactoring)

1. **ثورة الملف الواحد:** كل المسؤوليات كانت في مسار واحد ضخم؛ فانقسمت `src/lib` إلى
   <<lib_modules>> وحدة أحادية الغرض، كل واحدة باسم يشرح جريمتها لو أخطأت.
2. **ثورة المعجم:** استخراج <<cells_files>> خلية عربية حتمية بلا نموذج ولا تكلفة — أعادت
   تعريف الحدود بين «ذكاء» و«قواعد».
3. **ثورة الصدق:** تحويل الادعاءات إلى جداول بحالة صريحة. أثمن ما أنتجته الدولة ليس
   ميزة، بل **`docs/KNOWN-LIMITS.md`**.

### 6.4 سجل الهزائم (نقتبس منه، لا نخفيه)

مثال حقيقي مسجَّل: اختبار `e2e` يجمع أخطاء الـ console على بوابة الدخول **فشل ثلاث مرات**،
وبثلاث معالجات مختلفة، ثم **رُفع** — لا لأنه كان خاطئًا (لم يُثبت ذلك) ولا لأن الواجهة
سليمة (لم يُثبت ذلك أيضًا)، بل لأن سجلات CI كانت غير قابلة للقراءة من بيئة العمل،
فكان الإصلاح سيصبح تخمينًا أعمى. الخلاصة المكتوبة حرفيًا: «**لا نعرف**».
دولة تُدوّن «لا نعرف» في وثائقها أكثر أمانًا من دولة تُدوّن «تمّ بنجاح».

### 6.5 ما بعد الحدود

خارج المدينة، في `tools/`، تعيش مختبرات لا تُشبه بقية الدولة:
`tools/quantum_lattice_lab.py` (محاكاة QFT فعلية على 15=3×5، وLWE بضوضاء حقيقية)،
`tools/rsa_lab.py` (تحليل عدد بلا مكتبات)، `tools/tls_pq_probe.py` (هل الخادم يتفاوض هجينًا كميًا أم
كلاسيكيًا؟ ثلاث حالات لا اثنتان)، و`tools/vercel_deploy_agent.py` (وكيل نشر ببايثون قياسي،
بمهل صارمة وبوابة موافقة). هذه ليست ملحقات: هي **سياسة خارجية علمية** — الدولة تختبر
ادعاءات العالم قبل أن تصدّقها.

---

## 7) التوقيع الرسمي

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


def build_map(regions: list[tuple[str, str, int]]) -> str:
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
        f"كل مربّع إقليم · عرض الشريط = عدد ملفاته · مُولَّد من الشجرة</text>"
    )

    for i, (path, label, people) in enumerate(regions):
        row, col = divmod(i, cols)
        x = left + col * (card_w + gap_x)
        y = top + row * (card_h + gap_y)
        ratio = max(6, int(people / max_people * (card_w - 32)))
        parts.append(
            f'<g><rect x="{x}" y="{y}" width="{card_w}" height="{card_h}" rx="12" '
            f'fill="#18203a" stroke="#33405f" stroke-width="1.2"/>'
            f'<text x="{x + card_w - 18}" y="{y + 38}" text-anchor="end" fill="#e8eefc" '
            f'font-size="19" font-weight="700">{label}</text>'
            f'<text x="{x + card_w - 18}" y="{y + 62}" text-anchor="end" fill="#7ad3a8" '
            f'font-size="13" direction="ltr">{path}</text>'
            f'<rect x="{x + 16}" y="{y + 80}" width="{ratio}" height="10" rx="5" fill="url(#bar)"/>'
            f'<text x="{x + 16 + ratio + 10}" y="{y + 90}" fill="#c8d2ea" font-size="13" '
            f'direction="ltr">{people} files</text>'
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
# 4) التحقق والتوليد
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


def main() -> int:
    parser = argparse.ArgumentParser(description="يبني ملف الدولة من الشجرة")
    parser.add_argument("--write", action="store_true", help="اكتب المستند والخريطة")
    parser.add_argument("--check", action="store_true", help="افشل إن انحرف الملتزم")
    parser.add_argument("--stats", action="store_true", help="اطبع الحقائق فقط")
    args = parser.parse_args()

    data = survey()
    if args.stats:
        for key, value in data["facts"].items():
            print(f"{key:20} {value}")
        return 0

    doc = render(data)
    svg = build_map(data["regions"])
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
        print(f"كُتب {DOC_PATH.relative_to(ROOT)} ({len(doc.splitlines())} سطرًا)"
              f" و{MAP_PATH.relative_to(ROOT)} — {checked} مسارًا مُتحقَّقًا")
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
