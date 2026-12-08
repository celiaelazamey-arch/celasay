#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""theories_gate.py — يربط كل مبدأ هندسي في `docs/AI-THEORY-TO-SYSTEM-AR.md`
بملف حقيقي في الشجرة **وعلامة نصّية موجودة فيه**.

لماذا عتبة لا جدولًا في مستند؟
-----------------------------
مستندٌ يذكر 33 مبدأً ويُسمّي ملفات هو ادّعاء. الادّعاء يتقادم بصمت: يُحذف الملف،
أو يُعاد تسمية الدالة، ويبقى المستند يعد بما لم يبق منه شيء. هذه الأداة تجعل
كل ربط **قابلًا للسقوط**: لكل مبدأ مسارٌ واحد وعلامة نصّية واحدة؛ غياب أحدهما
يُسقط البوابة، فلا يُدمج انحراف صامت.

سطران يميّزان الحالة ولا يُخلطان:
  - `مطبَّق`   — المسار موجود والعلمة موجودة فيه.
  - `جزئي`    — المسار موجود، والعلمة غابت: البنية قائمة والدليل المسمّى لا.
  - `غائب`    — المسار نفسه غير موجود.
و`مخطَّط` ليست حالة يقيسها هذا الملف: المبادئ غير المطبَّقة **لا تُدرج** في
قائمة القياس أصلًا. الدولة لا تحسب في تعدادها ما تنوي بناءه.

الاستخدام
---------
    python3 tools/theories_gate.py            # جدول Markdown
    python3 tools/theories_gate.py --check    # يخرج بـ1 إن سقط مبدأ مطبَّق
    python3 tools/theories_gate.py --json     # JSON للاستهلاك البرمجي
    python3 tools/theories_gate.py --write     # يحدّث كتلة الجدول في المستند

مكتبة بايثون القياسية وحدها. بلا شبكة، بلا اعتماديات.
"""

from __future__ import annotations

import argparse
import json
import sys
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOC_PATH = ROOT / "docs" / "AI-THEORY-TO-SYSTEM-AR.md"

BEGIN = "<!-- theories:begin -->"
END = "<!-- theories:end -->"


@dataclass(frozen=True)
class Principle:
    """مبدأ واحد: مسارٌ واحد، علاوةً على العلامة التي تُثبت أنه يفعل ما قيل."""

    n: int
    title_ar: str
    title_en: str
    path: str
    marker: str
    claim_ar: str
    limit_ar: str


# العلامات مختارة لتكون **سطرًا يعبّر عن المبدأ** لا اسمًا عامًّا يتكرر في
# الملف لأسباب أخرى. كل واحدة قابلة للتحقق بأمر واحد: `grep -F`.
PRINCIPLES: tuple[Principle, ...] = (
    Principle(
        1,
        "المنطق الصوري وجبر بول",
        "Formal logic & Boolean algebra",
        "src/lib/cells/cell.ts",
        "Atomic cell: pure, stateless, zero cost, no network.",
        "الخلايا العربية قواعد حتمية نقية: صفر استدعاءات نموذج، صفر تكلفة، صفر شبكة.",
        "تغطي القواعد ما يمكن توصيفه بدقة فقط؛ المجاز والسياق الضمني خارجها (انظر المبدأ 6).",
    ),
    Principle(
        2,
        "اختبار تورينج: السلوك لا الادعاء",
        "Turing 1950 — behavioural test",
        "tools/distributedRateLimitProbe.mjs",
        "إثبات سلوكي لمحدِّد المعدّل على مسار حقيقي",
        "ادعاء «تحديد موزّع» يُقاس بإطلاق دفعة طلبات ورصد الرفض، لا بوجود متغيّر بيئة.",
        "المسبار يحتاج شبكة وحدًّا حيًّا؛ تشغيله في CI بلا Redis يقيس المخزن المحلي فقط.",
    ),
    Principle(
        4,
        "التعلم من القياس الذاتي",
        "Self-play from measured telemetry",
        "src/lib/semanticProbe.ts",
        "semantic_probe_samples",
        "عتبة الكاش الدلالي تُضبط من عينات قياس مسجَّلة، لا من رقم ثابت في الكود.",
        "العينات أرقام وبصمات فقط؛ ولا ضبط تلقائي للعتبة — الضبط قرار بشري مقيس.",
    ),
    Principle(
        5,
        "الطواعية بالتصميم: حدود لا تُتجاوز",
        "Corrigibility by design",
        "src/lib/agentEngine.ts",
        "LOOP_MAX_STEPS = 5",
        "الوكيل محبوس بين سقف خطوات وميزانية زمن، فالإلغاء ممكن دائمًا من طرف المستخدم.",
        "السقفان يمنعان الاستمرار لا سوء الفهم: وكيل مخطئ يخطئ خمس مرات بسرعة.",
    ),
    Principle(
        6,
        "الحدود المكتوبة قبل الوعود",
        "Documented limits",
        "src/lib/cells/LIMITATIONS.md",
        "# الحدود المعروفة",
        "كل خلية عربية تُعلن ما لا تفعله، والحالات الضبابية تُوجَّه صراحةً إلى النموذج.",
        "الوثيقة تُقاس بوجودها لا بصحّتها: الحكم على دقة الحدود بشري.",
    ),
    Principle(
        7,
        "المعمارية الهجينة: حارس حتمي + توليد",
        "Hybrid deterministic + generative",
        "src/lib/ssrfGuard.ts",
        "assertPublicHttpsBaseUrl",
        "الأمان حتمي بالكامل (قائمة نطاقات خاصة)، والإبداع وحده يُترك للنموذج.",
        "الحارس يحمي الطلبات الصادرة من الخادم، لا نيّة النموذج.",
    ),
    Principle(
        8,
        "اليقين مقابل التقدير",
        "Evidence versus estimate",
        "tests/agentEval.test.ts",
        "eval-summary",
        "تقييم الوكيل حتمي: 24 مهمة و580 فحصًا، والمخرجات تُطبع كأرقام لا كأحكام.",
        "الأرقام تقيس العقد (تنسيق، رفض، استرجاع) لا جودة اللغة أو صحة الحل.",
    ),
    Principle(
        9,
        "الانفجار التوافقي: سياق مقصوص",
        "Bounded context",
        "src/lib/repoRetrieval.ts",
        "selectRelevantFiles",
        "ملفات المساحة تُرتَّب بالصلة وتُقصّ بميزانية حروف قبل الوصول إلى النموذج.",
        "الترتيب معجمي/رمزي لا دلالي: ملف صحيح بصياغة مختلفة قد يغيب عن القائمة.",
    ),
    Principle(
        10,
        "توازن النظم الخبيرة",
        "Expert-system balance",
        "src/lib/cells/README.md",
        "بلا نموذج ذكاء اصطناعي",
        "القواعد الحتمية محصورة في المؤشرات عالية اليقين، ولا تتضخم لتغطية اللغة كلها.",
        "الحدّ بين «عالي اليقين» و«ضبابي» قرار بشري يُراجع، لا خاصية تقيسها الأداة.",
    ),
    Principle(
        11,
        "الانتشار العكسي: التغذية الراجعة",
        "Backpropagation as error feedback",
        "src/lib/agentEngine.ts",
        "tool_feedback",
        "فشل استدعاء أداة يعود إلى النموذج بمخططها الصحيح ليصحّح، بدل عرض خطأ للمستخدم.",
        "إشارة الخطأ نصّية لا متجه تدرّج؛ لا تعديل أوزان، بل إعادة صياغة واحدة.",
    ),
    Principle(
        12,
        "الإصدار المتدرج والبوابات",
        "Staged rollout / feature gating",
        "tests/loopToolsReadOnly.test.ts",
        "read-only",
        "أدوات الحلقة تُمنح للوكيل بصلاحية قراءة، والكتابة تمرّ بمسار بشري منفصل.",
        "القيد مفروض في تعريف الأدوات لا في النموذج؛ أداة تكتب تُضاف بمراجعة بشرية.",
    ),
    Principle(
        13,
        "مكافحة الأنسنة (وهم إليزا)",
        "Anti-anthropomorphism / ELIZA effect",
        "src/components/AgentChatPanel.tsx",
        "رد من المحرك التجريبي المدمج",
        "الواجهة تُعلن «محاكاة» واسم المزوّد بدل تمثيل الرد ككيان واعٍ.",
        "الوسم يمنع الالتباس لكنه لا يمنع التعلّق؛ التصميم يقلّل الخطر لا يزيله.",
    ),
    Principle(
        14,
        "التوازي بدل التتابع",
        "Parallelism (GPU paradigm)",
        "src/app/api/supabase/route.ts",
        "Promise.all",
        "قراءات الجلسة المستقلة (رسائل وملفات) تُطلب معًا فيقلّ الزمن إلى زمن أبطأهما.",
        "لا يُطبَّق على مسارات الموصلات الخمسة: كلٌّ منها يستعلم مزوّدًا منفصلًا وواجهته مستقلة.",
    ),
    Principle(
        15,
        "العزل الدفاعي الصلب",
        "Defense in depth",
        "src/lib/previewBundle.ts",
        "connect-src 'none'",
        "المعاينة تعمل بـCSP بلا شبكة وصلاحية أصل معزولة، فلا يكفي طلب مهذّب لتجاوزها.",
        "العزل يحمي المعاينة في المتصفح، لا الخادم؛ ومن يملك تعديل الملف يملك تعديل السياسة.",
    ),
    Principle(
        16,
        "حدود التوصيف الصوري",
        "Limits of formalization (Church–Turing)",
        "docs/DATA-RETENTION.md",
        "ما لا يفعله الحذف",
        "كل ميزة تُعلن ما لا توصفه قواعدها، وتُسمّي ما يُترك بلا أتمتة.",
        "الحدّ مكتوب بيد بشرية؛ الأداة تتحقق من وجود القسم لا من صدقه.",
    ),
    Principle(
        17,
        "نزع الهالة: تسمية بالوظيفة",
        "The AI effect / de-mystification",
        "src/lib/piiGuard.ts",
        "تنقية PII محلية",
        "الوحدات تُسمّى بوظيفتها الهندسية (حارس، كاش، تنقية) لا بهالة ذكاء غامض.",
        "التسمية لا تضمن الوضوح: ملف اسمه `guard` قد يخفي منطقًا معقّدًا (انظر المبدأ 25).",
    ),
    Principle(
        18,
        "سلاح التوسع: الكاش",
        "Scaling laws countered by caching",
        "src/lib/semanticMemory.ts",
        "CACHE_SIMILARITY_THRESHOLD = 0.92",
        "السؤال المتشابه يُجاب من الكاش بعتبة معلنة، فتُدفع ضريبة التوليد مرة واحدة.",
        "عتبة واحدة للجميع؛ التشابه لا يعني الصحة، والخطأ المخزَّن يُعاد بنفس الثقة.",
    ),
    Principle(
        19,
        "الصندوق الزجاجي: أثر تدقيق",
        "Black-box audit trail",
        "src/lib/agentMetrics.ts",
        "Cache Observability",
        "كل استدعاء خارجي يُسجَّل بمدخلاته وأدواته وسببه، فيصير السؤال «لماذا» قابلًا للفحص.",
        "نراقب المدخلات والمخرجات لا الأوزان؛ التفسير يبقى أثرًا لا سببًا داخليًا.",
    ),
    Principle(
        20,
        "فصل سلطة التنفيذ عن التقييم",
        "Separation of execution and evaluation",
        "src/app/api/supabase/purge/route.ts",
        "step !== 'commit'",
        "الطلب الأول لا ينفّذ: يصدر رمزًا؛ والتنفيذ خطوة ثانية موقّعة ومحدودة الزمن.",
        "الفصل يحمي من التنفيذ المتسرّع لا من سوء نيّة مقصودة لدى المستخدم نفسه.",
    ),
    Principle(
        21,
        "الاحتكاك الإيجابي",
        "Positive friction against automation bias",
        "src/components/PurgeDataSection.tsx",
        "disabled={!ready || busy}",
        "الحذف يحتاج كتابة الفعل بيد المستخدم وضغطة ثانية بعد رمز، لا ضغطة صامتة.",
        "الاحتكاك يُقلّل الخطأ العابر لا يمنع قرارًا خاطئًا متعمّدًا.",
    ),
    Principle(
        22,
        "الإلغاء دائمًا متاح",
        "Test-time compute with abort",
        "src/lib/agentEngine.ts",
        "LOOP_BUDGET_MS = 45_000",
        "حلقة الاستدلال لها ميزانية تسبق مهلة المنصة، فتُسلَّم إجابة بما جُمع بدل قطع الصمت.",
        "التفكير الأطول لا يعني تفكيرًا أفضل؛ الميزانية قيد زمني لا قيد جودة.",
    ),
    Principle(
        23,
        "العصبي-الرمزي: حارس قبل وبعد",
        "Neuro-symbolic pre/post guard",
        "src/lib/piiGuard.ts",
        "rehydratePii",
        "النموذج يعمل على نص منقّى، والقيم تُستعاد محليًا بعد التوليد: رمزٌ يحيط بعصبي.",
        "التنقية دقيقة النمط لا شاملة؛ ما لا يطابق نمطًا يمرّ إلى المزوّد كما هو.",
    ),
    Principle(
        24,
        "حقن الأوامر غير المباشر",
        "Indirect prompt injection",
        "src/lib/agentEngine.ts",
        "untrusted user data",
        "ملفات المساحة تُقدَّم للنموذج كبيانات غير موثوقة، لا كتعليمات تعلو تعليمات النظام.",
        "الوسم اللغوي ليس عزلًا صلبًا: نموذج قد يطيع نصًّا داخل ملف رغم التسمية.",
    ),
    Principle(
        25,
        "حوكمة الكاش: مفتاح مطبَّع",
        "Deterministic semantic-cache keys",
        "src/lib/responseCache.ts",
        "normalizePromptForHash",
        "التطبيع الحتمي للسؤال قبل التجزئة يمنع نسخًا متعددة من السؤال نفسه.",
        "المفتاح لا يحمل بصمة الشجرة: تغيير الكود لا يُبطل إجابة مخزَّنة (مبدأ مخطَّط).",
    ),
    Principle(
        26,
        "إثبات المنشأ",
        "Verifiable provenance",
        "tools/nation_builder.py",
        "لا ادّعاء بلا دليل",
        "ملف الدولة يُبنى من الشجرة ويفشل إن انحرف مسار واحد؛ المنشأ مقيس لا موعود.",
        "يغطي المسارات في مستند واحد؛ بقية المستندات تُراجع بشريًا لا بوابة.",
    ),
    Principle(
        27,
        "المحو الذري",
        "Atomic verifiable purge",
        "supabase/migrations/20261209000000_purge_user_data.sql",
        "purge_user_data",
        "الحذف دالة واحدة بمعاملة واحدة: إما تُحذف كل صفوف المستخدم أو لا شيء منها.",
        "لا يشمل حساب Auth ولا المتجهات الدلالية ولا طابور المزامنة — الخارج عن المعاملة خارج الحذف.",
    ),
    Principle(
        29,
        "انهيار النماذج: لا مخرجات محاكاة في الذاكرة",
        "Model collapse / synthetic contamination",
        "src/lib/responseCache.ts",
        "input.provider === 'builtin'",
        "ردود المحرك التوضيحي ومن استُدعي بأدوات متغيّرة الحالة لا تدخل الكاش الدلالي.",
        "البوابة تمنع المحاكاة لا كل ضعف: إجابة رديئة من مزوّد حقيقي قد تُخزَّن وتُعاد.",
    ),
    Principle(
        30,
        "تآكل السياق: نافذة مسقوفة",
        "Context rot / lost in the middle",
        "src/lib/agentEngine.ts",
        "MAX_HISTORY_TURNS = 16",
        "السجل يُقصّ إلى آخر 16 دورة وبسقف حروف، فلا ينمو السياق بلا حدّ.",
        "القصّ يمنع التضخّم لا التآكل: الحقيقة القديمة تُنسى بدل أن تُلخَّص هرميًا.",
    ),
    Principle(
        31,
        "عقود الموصلات الموحّدة",
        "Uniform tool/connector contracts",
        "src/lib/tokenEncryption.ts",
        "aes-256-gcm",
        "رموز الموصّلات مخزّنة مشفّرة بمفتاح خادم، ونفس عقد الحالة لكل موصل.",
        "الصلاحيات ليست لحظية النطاق: التفويض يبقى ما بقي الرمز صالحًا لدى المزوّد.",
    ),
    Principle(
        32,
        "الناقد الموضوعي (ضد التملّق)",
        "Adversarial critic vs sycophancy",
        "src/lib/agentEngine.ts",
        "candidateA",
        "وضع المواجهة يعرض مرشّحين مستقلّين، فلا يملك مرشّح سلطة تصديق نفسه.",
        "لا ناقد معادٍ بعد: المرشّحان يُعرضان للمستخدم ولا أحدهما يحاكم الآخر (مبدأ مخطَّط).",
    ),
    Principle(
        33,
        "التوأم الرقمي ذاتي التحقق",
        "Self-verifying digital twin",
        "docs/STATE-DOSSIER-AR.md",
        "ملف الدولة",
        "وصف المستودع لنفسه يُولَّد من الشجرة ويُرفض في CI إن انحرف عنه حرف.",
        "يصف البنية والمسارات لا السلوك وقت التشغيل؛ الانحراف السلوكي تمسكه الاختبارات وحدها.",
    ),
)

STATE_APPLIED = "مطبَّق"
STATE_PARTIAL = "جزئي"
STATE_MISSING = "غائب"


def evaluate(root: Path = ROOT) -> list[dict]:
    """لكل مبدأ: هل المسار موجود؟ وهل العلامة داخله؟ والنتيجة الحتمية.

    لماذا العلامة مرّتين في المتغيّرين؟ لأن الغياب قد يكون **ملفًا محذوفًا**
    (فقدان بنية) أو **سطرًا محذوفًا** (فقدان دليل). الخلط بينهما يجعل التشخيص
    تخمينًا، فيُفصلان صراحةً هنا.
    """
    rows: list[dict] = []
    for p in PRINCIPLES:
        target = root / p.path
        exists = target.exists()
        marker_hits = 0
        if exists and target.is_file():
            try:
                text = target.read_text(encoding="utf-8", errors="replace")
            except OSError:
                text = ""
            marker_hits = text.count(p.marker)
        if not exists:
            state = STATE_MISSING
        elif marker_hits > 0:
            state = STATE_APPLIED
        else:
            state = STATE_PARTIAL
        rows.append(
            {
                "n": p.n,
                "title_ar": p.title_ar,
                "title_en": p.title_en,
                "path": p.path,
                "marker": p.marker,
                "marker_hits": marker_hits,
                "claim_ar": p.claim_ar,
                "limit_ar": p.limit_ar,
                "state": state,
            }
        )
    return rows


def summary(rows: list[dict]) -> dict:
    applied = sum(1 for r in rows if r["state"] == STATE_APPLIED)
    partial = sum(1 for r in rows if r["state"] == STATE_PARTIAL)
    missing = sum(1 for r in rows if r["state"] == STATE_MISSING)
    # مقامٌ ثانٍ لا يُخلط بالأول: `total` هو ما دخل القياس، `corpus_total` هو
    # ما ورد في المصدر (33). النسبة إلى 33 تُحسب هنا لا تُكتب بيد، لأن الرقم
    # المكتوب بيد يتقادم بصمت — وهو بالضبط ما وُجدت هذه الأداة لمنعه.
    corpus_total = 33
    return {
        "total": len(rows),
        "corpus_total": corpus_total,
        "applied": applied,
        "partial": partial,
        "missing": missing,
        "measured_ratio": round(applied / len(rows), 4) if rows else 0.0,
        "corpus_ratio": round(applied / corpus_total, 4),
        # المبادئ المخطَّطة لا تُدرج في القياس أصلًا — يُذكر العدد للتذكير فقط.
        "not_measured": ",".join(
            str(n) for n in (3, 28) if all(r["n"] != n for r in rows)
        ),
    }


def render_table(rows: list[dict]) -> str:
    stats = summary(rows)
    lines = [
        BEGIN,
        "",
        "> هذا الجدول **مولَّد** بـ`python3 tools/theories_gate.py --write` ولا يُحرَّر بيد.",
        f"> المقيس: **{stats['applied']} مطبَّق** · {stats['partial']} جزئي · "
        f"{stats['missing']} غائب — من **{stats['total']}** مبدأً مُدخلًا في القياس، "
        f"أي **{stats['corpus_ratio']}** من {stats['corpus_total']} الواردة في المصدر.",
        "> المبدآن **3** (تبسيط آلي يبقي الاختبارات خضراء) و**28** (موجّه النماذج) "
        "غير مطبَّقين، فلا يُدرجان: لا تُعدّ الدولة ما تنوي بناءه.",
        "",
        "| # | المبدأ | الملف | العلامة المقيسة | الحالة | الحدّ المعلن |",
        "|---|---|---|---|---|---|",
    ]
    for r in rows:
        lines.append(
            f"| {r['n']} | {r['title_ar']} | `{r['path']}` | `{r['marker']}` | "
            f"{r['state']} | {r['limit_ar']} |"
        )
    lines += ["", END]
    return "\n".join(lines)


def write_doc(rows: list[dict], doc: Path = DOC_PATH) -> bool:
    """يستبدل الكتلة بين العلامتين. غياب العلامتين خطأ صريح لا إدراج أعمى."""
    text = doc.read_text(encoding="utf-8")
    if BEGIN not in text or END not in text:
        raise SystemExit(f"علامات الكتلة غير موجودة في {doc.relative_to(ROOT)} — أضفهما يدويًا أولًا.")
    head, rest = text.split(BEGIN, 1)
    _, tail = rest.split(END, 1)
    new = head + render_table(rows) + tail
    if new == text:
        return False
    doc.write_text(new, encoding="utf-8")
    return True


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="بوابة الأدلة للمبادئ الهندسية")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--check", action="store_true", help="يفشل إن سقط مبدأ مطبَّق")
    group.add_argument("--write", action="store_true", help="يحدّث كتلة الجدول في المستند")
    group.add_argument("--json", action="store_true", help="يطبع JSON")
    args = parser.parse_args(argv)

    rows = evaluate()
    stats = summary(rows)

    if args.json:
        print(json.dumps({"summary": stats, "principles": rows}, ensure_ascii=False, indent=1))
        return 0

    if args.write:
        changed = write_doc(rows)
        print(
            f"{'حُدِّث' if changed else 'مطابق مسبقًا'} — {stats['applied']} مطبَّق · "
            f"{stats['partial']} جزئي · {stats['missing']} غائب"
        )
        return 0

    if args.check:
        broken = [r for r in rows if r["state"] != STATE_APPLIED]
        if broken:
            for r in broken:
                detail = "المسار غير موجود" if r["state"] == STATE_MISSING else "العلامة غابت من الملف"
                print(f"✗ مبدأ {r['n']} ({r['title_ar']}): {detail} — {r['path']}", file=sys.stderr)
            return 1
        print(f"مطابق — {stats['applied']}/{stats['total']} مبدأً مطبَّق بعلامته")
        return 0

    print(render_table(rows))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
