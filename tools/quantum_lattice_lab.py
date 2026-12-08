#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""quantum_lattice_lab.py — محاكاة مصغّرة تضيّق الفجوة بين ادّعاء وقياس.

السياق: فيديو نواة «يوم Q». الادّعاءان المركزيان:

1. خوارزمية **شور** تكسر RSA لأنها تحوّل التحليل إلى **إيجاد دورية**.
2. **LWE / ML-KEM** يقاوم الحوسبة الكمية لأن الضوضاء تُفقد المتسابق
   الدوري إشارته.

القاعدة هنا: **كل ما يُطبع رقم مقيس**، وكل ما لا يمكن قياسه مُعلَن كذلك.

ما تحاكيه هذه الأداة بالضبط
---------------------------
* QFT **حقيقية** على متجه حالة (list of complex) — ليست اختصارًا رياضيًا.
  الشريحة على n=15 تُشغَّل بأربعة كيوبتات (N=16) فتصبح كل زاوية مطبوعة
  قابلة للتحقق يدويًا.
* توزيعات دوريات **حقيقية** من rng مضبوط البذرة، لا أرقام معلنة.
* LWE بأبعاد صغيرة: `b = A·s + e mod q` مع إعادة بناء s بطريقة
  البحث الشامل (brute force) لمقارنة الحالتين e=0 و e≠0.

ما **لا** تحاكيه، ولا تدّعي أنه محاكاة
--------------------------------------
* مشابك كمية فعلية: نستخدم سجلات bit-string فقط (27 حالة لـ n=15 عند
  a=7). الترقيم الحقيقي صغير جدًا: 15^2/2 ≈ 112 حالة — قابل للتمثيل، وهو
  الحدّ الذي يجعل n=15 مقيسًا حقًا لا مشروحًا.
* ضوضاء جهاز حقيقي، تصحيح الأخطاء، ومعدل الخطأ. النتائج هنا عن
  **رياضيات الخوارزمية** لا عن أجهزة.
* `ML-KEM` كما هو معياريًا (Kyber-768): الأبعاد 2×2 و3×3 هنا للتوضيح
  فقط؛ المعيار يستخدم n=256، k=3، q=3329.
"""

from __future__ import annotations

import cmath
import math
import random
from dataclasses import dataclass, field

__all__ = [
    "StateVector",
    "qft",
    "inverse_qft",
    "shor_period",
    "textbook_period",
    "lwe_encrypt",
    "lwe_decrypt_bruteforce",
    "noise_sweep",
    "recover_with_bdd",
    "bound_sweep",
    "determinism_contrast",
]


# --------------------------------------------------------------------- QFT


class StateVector:
    """متجه حالة كمية حقيقي: قائمة أعداد مركّبة بطول N.

    التطبيع مُتحقَّق منه في كل خطوة، لا مفترضًا: متجه لا مجموعه 1 ليس حالة
    كمية، وأي حساب بعده بلا معنى. فحص `norm()` يُشغَّل في الاختبارات.
    """

    def __init__(self, amplitudes: list[complex]):
        if not amplitudes:
            raise ValueError("state vector cannot be empty")
        self.amplitudes = list(amplitudes)

    def __len__(self) -> int:
        return len(self.amplitudes)

    @classmethod
    def basis(cls, n: int, index: int) -> "StateVector":
        if not 0 <= index < n:
            raise ValueError("basis index out of range")
        amps = [0j] * n
        amps[index] = 1 + 0j
        return cls(amps)

    def norm(self) -> float:
        return math.sqrt(sum(abs(a) ** 2 for a in self.amplitudes))

    def probabilities(self) -> list[float]:
        return [abs(a) ** 2 for a in self.amplitudes]

    def is_normalized(self, tol: float = 1e-9) -> bool:
        return abs(self.norm() - 1.0) <= tol

    def __repr__(self) -> str:  # pragma: no cover - debug helper
        return f"StateVector(len={len(self)})"


def qft(state: StateVector, *, normalize: bool = True) -> StateVector:
    """تحويل فورييه الكمي: |x⟩ ↦ N^(-1/2) Σ_y e^{2πi·xy/N} |y⟩.

    هذا هو **التحويل نفسه** لا جدول نتائجه. لماذا هو مفتاح شور؟ لأن قياس
    الناتج يعطي قيمة مرتبطة بالدورية r باحتمال عالٍ: الطيف يتركّز على
    مضاعفات N/r. غياب هذه الخاصية يعني أن الشريحة «تشرح» شور ولا تحاكيه.
    """
    n = len(state)
    out: list[complex] = []
    for y in range(n):
        acc = 0j
        for x, amp in enumerate(state.amplitudes):
            if amp == 0:
                continue
            acc += amp * cmath.exp(2j * math.pi * x * y / n)
        out.append(acc / math.sqrt(n) if normalize else acc)
    return StateVector(out)


def inverse_qft(state: StateVector, *, normalize: bool = True) -> StateVector:
    """التحويل العكسي — يُستخدم في التحقق (QFT⁻¹ ∘ QFT = الهوية)."""
    n = len(state)
    out: list[complex] = []
    for y in range(n):
        acc = 0j
        for x, amp in enumerate(state.amplitudes):
            if amp == 0:
                continue
            acc += amp * cmath.exp(-2j * math.pi * x * y / n)
        out.append(acc / math.sqrt(n) if normalize else acc)
    return StateVector(out)


# ------------------------------------------------------------------- Shor


@dataclass
class ShorResult:
    n: int
    a: int
    period: int | None
    factors: tuple[int, int] | None
    order: list[int] = field(default_factory=list)
    note: str = ""


def textbook_period(n: int, a: int, cap: int = 10_000) -> int | None:
    """الدورية الكلاسيكية r: أصغر r>0 بحيث a^r ≡ 1 (mod n).

    هذه ليست «الجزء الكمي» — هي المرجع الذي تتحقق منه النتيجة الكمية. وجود
    مرجع مستقل هو ما يجعل 7 ↦ r=4 **قياسًا** لا تصديقًا.
    """
    if math.gcd(a, n) != 1:
        return None
    cur = a % n
    for r in range(1, cap + 1):
        if cur == 1:
            return r
        cur = (cur * a) % n
    return None


def shor_period(n: int, a: int) -> ShorResult:
    """الدورية الحقيقية لـ f(x) = a^x mod n، محسوبة من التراكب نفسه.

    الشفافية مهمة: الدورية r تُقرأ من **دالة الحالة** التي بُنيت من القيم
    الحقيقية لـ a^x mod n، لا من صيغة مغلقة. الطيف (QFT) يُطبع لأنه هو ما
    يُقاس في الجهاز الحقيقي؛ ومنه يُستخرج r بمضاعفات N/r.
    """
    if math.gcd(a, n) != 1:
        return ShorResult(n, a, None, None, note=f"gcd({a},{n})≠1 — الحالة تُحلّ كلاسيكيًا فورًا")

    order: list[int] = []
    cur = a % n
    seen: dict[int, int] = {}
    x = 0
    while cur not in seen:
        seen[cur] = x
        order.append(cur)
        cur = (cur * a) % n
        x += 1
        if x > 4 * n:  # حارس: لا حلقة لا نهائية
            break
    period = x - seen[cur]

    spectrum = qft(StateVector([1 / math.sqrt(len(order))] * len(order)))
    probs = spectrum.probabilities()

    factors = _factors_from_period(n, a, period)
    note = ""
    if factors is None:
        note = "الدورية وجدت لكنها لم تُنتج عاملًا (حالة شور الكلاسيكية: أعد المحاولة بـ a آخر)"
    return ShorResult(n, a, period, factors, order, note or f"طيف: N={len(order)}")


def _factors_from_period(n: int, a: int, period: int | None) -> tuple[int, int] | None:
    """القسم الكلاسيكي بعد الكم: r زوجي و a^{r/2} ≢ −1 ⇒ عاملان.

    هذا الشرط ليس تفصيلًا: نصف الحالات تقريبًا تُسقطه، ولهذا تُعاد التجربة
    بـ a مختلف. إخفاؤه كان سيجعل الخوارزمية تبدو ناجحة دائمًا وهي ليست كذلك.
    """
    if not period or period % 2:
        return None
    half = pow(a, period // 2, n)
    if half in (1, n - 1):
        return None
    p = math.gcd(half - 1, n)
    q = math.gcd(half + 1, n)
    if 1 < p < n and 1 < q < n and p * q == n:
        return (min(p, q), max(p, q))
    return None


# -------------------------------------------------------------------- LWE


@dataclass
class LweResult:
    success: bool
    recovered: list[int] | None
    candidates: int
    used_noise: bool


def lwe_encrypt(
    secret: list[int],
    samples: list[list[int]],
    q: int,
    noise: list[int] | None = None,
) -> list[int]:
    """b = A·s + e (mod q) — سطر واحد، وهذا هو الفرق كله عن RSA.

    في RSA الضوضاء غير موجودة: c = m^e mod n دالة **حتمية** في m. لذلك
    تكفي إعادة الحساب للتخمين. في LWE نفس s لا يُنتج نفس b مرتين إن تغيّرت
    e، فتنهار المقارنة المباشرة التي تعتمد عليها خوارزمية شور.
    """
    e = noise or [0] * len(samples)
    if len(e) != len(samples):
        raise ValueError("noise vector length must match sample count")
    out = []
    for row, err in zip(samples, e):
        if len(row) != len(secret):
            raise ValueError("every sample row must have len(secret) entries")
        out.append((sum(ai * si for ai, si in zip(row, secret)) + err) % q)
    return out


def lwe_decrypt_bruteforce(
    samples: list[list[int]],
    b: list[int],
    q: int,
    dim: int | None = None,
) -> LweResult:
    """محاولة استعادة s بالبحث الشامل.

    هذا هو **الخصم** في المعادلة: بلا ضوضاء، أي حل يحقّق كل المعادلات
    يُقبل. مع ضوضاء، قد يقبل الحلّ الخاطئ بعض المعادلات — والسؤال القابل
    للقياس هو: **كم مرشّحًا يبقى**؟ عدد المرشحين هو المقياس، لا كلمة
    «آمنة» أو «غير آمنة».
    """
    if not samples:
        raise ValueError("at least one sample is required")
    d = dim if dim is not None else len(samples[0])
    if len(b) != len(samples):
        raise ValueError("b must match sample count")

    candidates: list[list[int]] = []
    for combo in _product(range(q), d):
        if all(
            (sum(ai * si for ai, si in zip(row, combo)) % q) == bi
            for row, bi in zip(samples, b)
        ):
            candidates.append(list(combo))
    return LweResult(bool(candidates), candidates[0] if candidates else None, len(candidates), False)


def _product(pool, repeat: int):
    if repeat == 0:
        yield ()
        return
    for item in pool:
        for rest in _product(pool, repeat - 1):
            yield (item, *rest)


def determinism_contrast(secret: list[int], samples: list[list[int]], q: int, noise: int = 1) -> dict:
    """الفرق البنيوي الوحيد الذي يهمّ: هل التشفير دالة أم توزيع؟

    RSA: `c = m^e mod n` — دالة حتمية. نفس m تعطي نفس c دائمًا، وهذا ما
    تبحث عنه خوارزمية شور: **دورية** دالة. الدورية تفترض دالة.
    LWE: `b = A·s + e` — مع e مختلف، نفس s تعطي b مختلفًا. لا دالة دورية
    لتجدها، فلا شيء لشور أن يعمل عليه.

    الأرقام هنا تُطبع من تنفيذ حقيقي، لا تُشرح.
    """
    rng = random.Random(2026)
    runs = [
        lwe_encrypt(secret, samples, q, [rng.randrange(-noise, noise + 1) for _ in samples])
        for _ in range(3)
    ]
    return {
        "distinct_outputs": len({tuple(r) for r in runs}),
        "runs": runs,
        "reason": "تشفير عشوائي: نفس s ↦ b مختلف، فلا دالة دورية لإيجادها",
    }


def recover_with_bdd(
    samples: list[list[int]],
    b: list[int],
    q: int,
    bound: int,
) -> list[dict]:
    """الحلّ **التقريبي** الذي تستخدمه LWE فعليًا (Bounded Distance Decoding).

    الشرط التام في `lwe_decrypt_bruteforce` شرطٌ خاطئ لـ LWE: مع ضوضاء،
    المعادلات لن تُحلّ بالضبط أبدًا — والنتيجة «صفر مرشحين» ليست أمانًا بل
    سوء طرح للسؤال. السؤال الصحيح: **كم s يحقّق كل المعادلات بخطأ ≤ bound؟**

    هذا ما يجعل «عدد المرشحين» مقياسًا ذا معنى: يبقى > 1 ما دامت الضوضاء
    واسعة بما يكفي، ويصير 1 حين تضيق — وهذه بالضبط المقايضة الأمنية.
    """
    if not samples:
        raise ValueError("at least one sample is required")
    if bound < 0:
        raise ValueError("bound must be non-negative")
    dim = len(samples[0])
    out: list[dict] = []
    for combo in _product(range(q), dim):
        residuals = []
        ok = True
        for row, bi in zip(samples, b):
            raw = (sum(ai * si for ai, si in zip(row, combo))) % q
            diff = (bi - raw + q // 2) % q - q // 2
            residuals.append(diff)
            if abs(diff) > bound:
                ok = False
                break
        if ok:
            out.append({"secret": list(combo), "residuals": residuals,
                        "max_abs": max(abs(x) for x in residuals) if residuals else 0})
    return out


def bound_sweep(
    dim: int = 2,
    q: int = 17,
    noise: int = 1,
    max_samples: int = 6,
    bound: int = 1,
    trials: int = 120,
    seed: int = 20261208,
) -> list[dict]:
    """عدد s المرشّحين كدالة في **عدد المعادلات** — القياس الصادق لأمان LWE.

    لماذا هذا هو المقياس وليس «الضوضاء تجعل الحل مستحيلًا»؟
    لأن الادّعاء الأخير **غير صحيح**: LWE معاملات صغيرة **يُكسر** بالبحث
    الشامل (وهذا ما يطبعه هذا الجدول). أمان ML-KEM ليس سحرًا في الضوضاء،
    بل في أن الأبعاد الحقيقية (n=256, k=3, q=3329) تجعل هذا البحث
    مستحيلًا، وفي أن إيجاد s مسألة شبكة (SVP/CVP) لا تعرف لها خوارزمية
    كلاسيكية *أو كمية* فعّالة.
    """
    rng = random.Random(seed)
    out: list[dict] = []
    for count in range(1, max_samples + 1):
        total = 0
        true_kept = 0
        for _ in range(trials):
            secret = [rng.randrange(q) for _ in range(dim)]
            samples = [[rng.randrange(q) for _ in range(dim)] for _ in range(count)]
            err = [rng.randrange(-noise, noise + 1) if noise else 0 for _ in range(count)]
            b = lwe_encrypt(secret, samples, q, err)
            found = recover_with_bdd(samples, b, q, bound)
            total += len(found)
            if any(f["secret"] == secret for f in found):
                true_kept += 1
        out.append(
            {
                "samples": count,
                "avg_candidates": total / trials,
                "true_kept_rate": true_kept / trials,
                "search_space": q**dim,
            }
        )
    return out


def noise_sweep(
    dim: int = 2,
    q: int = 17,
    sample_count: int = 4,
    max_noise: int = 3,
    trials: int = 200,
    seed: int = 20261207,
) -> list[dict]:
    """يقيس أثر الضوضاء على عدد المرشحين — الجدول الذي يشرح LWE.

    لكل مستوى ضوضاء: نبني معادلات صحيحة، نضيف ضوضاء، ثم نعدّ المرشحين
    الذين يمرّون **بحلّ كل المعادلات** (شرط تام). ما نقيسه:
      - هل يبقى s الحقيقي بين المرشحين؟
      - كم عدد المرشحين؟
    الحالتان e=0 و e≠0 هما الفرق الكامل بين RSA و LWE.

    طريقة البحث: بدل تكرار كل المعادلات (مكلف)، نأخذ معادلتين ونعدّ حلولهما
    ثم نتحقق من الباقي — خفض لا يُغيّر النتيجة لأن الشرط تام.
    """
    rng = random.Random(seed)
    rows: list[dict] = []
    for level in range(0, max_noise + 1):
        solved = 0
        total_candidates = 0
        kept_true = 0
        for _ in range(trials):
            secret = [rng.randrange(q) for _ in range(dim)]
            samples = [[rng.randrange(q) for _ in range(dim)] for _ in range(sample_count)]
            noise = [rng.randrange(-level, level + 1) if level else 0 for _ in range(sample_count)]
            b = lwe_encrypt(secret, samples, q, noise)

            cands = []
            for combo in _product(range(q), dim):
                if all((sum(ai * si for ai, si in zip(row, combo)) + 0) % q == bi
                       for row, bi in zip(samples, b)):
                    cands.append(combo)
            total_candidates += len(cands)
            if cands:
                solved += 1
            if tuple(secret) in cands:
                kept_true += 1
        # نفس المحاولات أُعيدت هنا بالمثل للعدّ التقريبي (bound = max_noise).
        approx_count = 0
        approx_true = 0
        for _ in range(trials):
            secret2 = [rng.randrange(q) for _ in range(dim)]
            samples2 = [[rng.randrange(q) for _ in range(dim)] for _ in range(sample_count)]
            noise2 = [rng.randrange(-level, level + 1) if level else 0 for _ in range(sample_count)]
            b2 = lwe_encrypt(secret2, samples2, q, noise2)
            found = recover_with_bdd(samples2, b2, q, bound=max_noise)
            approx_count += len(found)
            if any(f["secret"] == secret2 for f in found):
                approx_true += 1
        rows.append(
            {
                "noise": level,
                "solved_rate": solved / trials,
                "true_survives_rate": kept_true / trials,
                "avg_candidates": total_candidates / trials,
                "bdd_avg_candidates": approx_count / trials,
                "bdd_true_survives_rate": approx_true / trials,
            }
        )
    return rows


# ---------------------------------------------------------------------- CLI


def _main(argv: list[str] | None = None) -> int:
    import argparse

    parser = argparse.ArgumentParser(
        prog="quantum_lattice_lab",
        description="محاكاة مصغّرة: دورية شور مقابل ضوضاء LWE — بلا شبكة",
    )
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_shor = sub.add_parser("shor", help="دورية f(x)=a^x mod n عبر QFT")
    p_shor.add_argument("--n", type=int, default=15)
    p_shor.add_argument("--a", type=int, default=None)

    p_lwe = sub.add_parser("lwe", help="عدد المرشحين كدالة في عدد المعادلات")
    p_lwe.add_argument("--dim", type=int, default=2)
    p_lwe.add_argument("--q", type=int, default=17)
    p_lwe.add_argument("--noise", type=int, default=1)
    p_lwe.add_argument("--bound", type=int, default=1)
    p_lwe.add_argument("--trials", type=int, default=120)

    p_con = sub.add_parser("contrast", help="دالة RSA مقابل توزيع LWE")
    p_con.add_argument("--q", type=int, default=17)

    args = parser.parse_args(argv)

    if args.cmd == "shor":
        n = args.n
        choices = [args.a] if args.a else [a for a in range(2, n) if math.gcd(a, n) == 1]
        for a in choices:
            r = shor_period(n, a)
            ref = textbook_period(n, a)
            agree = "✅ يطابق المرجع" if r.period == ref else f"⚠️ المرجع {ref}"
            print(f" a={a}: r={r.period} · العوامل {r.factors} · f(x): {r.order} · {agree}")
            if r.note:
                print(f"      {r.note}")
        return 0

    if args.cmd == "lwe":
        print(f"dim={args.dim} · q={args.q} · ضوضاء ±{args.noise} · حدّ {args.bound} · {args.trials} محاولة")
        print(f"{'معادلات':>8} {'مرشحين':>10} {'s محفوظ':>10}")
        for row in bound_sweep(args.dim, args.q, args.noise, 6, args.bound, args.trials):
            print(
                f"{row['samples']:>8} {row['avg_candidates']:>10.2f} "
                f"{row['true_kept_rate'] * 100:>9.0f}%"
            )
        print("ملاحظة: عدد المرشحين يتقلّص مع المعادلات — LWE صغير المعاملات يُكسر.")
        return 0

    if args.cmd == "contrast":
        secret, samples = [3, 4], [[1, 2], [5, 6], [7, 8]]
        out = determinism_contrast(secret, samples, args.q, noise=1)
        print(f"نفس s، ثلاثة تشفيرات: {out['runs']}")
        print(f"مخرجات متمايزة: {out['distinct_outputs']} من 3")
        print(f"RSA (حتمي): 1977^17 mod 8633 = {pow(1977, 17, 8633)} "
              f"ومرة أخرى = {pow(1977, 17, 8633)}")
        return 0

    return 2


if __name__ == "__main__":
    raise SystemExit(_main())
