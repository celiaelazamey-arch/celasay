#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""rsa_lab.py — أدوات RSA بأقلّ اعتماد ممكن.

الدرس المرجعي: فيديو قناة **نواة** «القفل اللي حامي الإنترنت بيعدّ أيامه | يوم Q»
(https://www.youtube.com/watch?v=zS-S3KqLfJk).

لماذا هذا الملف بلا `sympy`؟
------------------------------
الحاجة الحقيقية هنا **تحليل عدد** و**أسّ معياري**، وكلاهما يُكتب في عشرين سطرًا.
إدخال مكتبة خارجية يجعل الأداة تعتمد على ما لا تحتاجه، ويكسر قاعدة «صفر شبكة،
صفر تكلفة» في هذا المستودع. خوارزمية **Quadratic Sieve** نفسها غير مُنفَّذة هنا
عن قصد: القفل الثالث يحتاجها، و`YAFU`/`msieve`/`CADO-NFS` أدوات مصمَّمة لها —
هذا الملف يقرأ ناتجها لا يبنيها.

الحدّ الصريح
-------------
التوليد والتحليل هنا **للتعلّم فقط**. مفاتيح الإنتاج تُولَّد بمكتبة مُصادَقة
(`openssl`, `cryptography`) لا بكود دراسي: الفرق بين «يعمل» و«آمن» في توليد
الأعداد الأولية هو الفرق بين عشوائية ضعيفة وعشوائية مُقاوَمة للتخمين.
"""

from __future__ import annotations

import hashlib
import math
import secrets
from dataclasses import dataclass

__all__ = [
    "RsaKey",
    "factorize",
    "build_key",
    "key_from_factors",
    "key_from_factors",
    "decrypt_int",
    "encrypt_int",
    "crt_combine",
    "solve_crt_residues",
    "extended_gcd",
    "mod_inverse",
    "decrypt_text",
    "ciphertext_fingerprint",
    "is_probable_prime",
    "generate_key",
    "audit_modulus",
    "verify_with_factors",
    "plaintext_from_int",
    "sha256_of_int",
    "fingerprint_note",
]


# --------------------------------------------------------------- arithmetic


def extended_gcd(a: int, b: int) -> tuple[int, int, int]:
    """خوارزمية إقليدس الممتدة: (g, x, y) بحيث a*x + b*y = g.

    هي أداة إيجاد المفتاح الخاص d وأيضًا دمج نظرية الباقي الصينية — ولذلك
    تُكتب مرة وتُستخدم في الموضعين بدل نسختين تنحرفان عن بعضهما.
    """
    old_r, r = a, b
    old_s, s = 1, 0
    old_t, t = 0, 1
    while r:
        q = old_r // r
        old_r, r = r, old_r - q * r
        old_s, s = s, old_s - q * s
        old_t, t = t, old_t - q * t
    # تطبيع الإشارة حتى يكون المعامل موجبًا دائمًا.
    if old_r < 0:
        return -old_r, -old_s, -old_t
    return old_r, old_s, old_t


def mod_inverse(a: int, m: int) -> int:
    """المعكوس الضربي لـ a بترديد m. يرفع ValueError إن لم يوجد.

    وجود المعكوس ليس تفصيلًا: هو الشرط الذي يجعل d موجودًا أصلًا. اختيار e غير
    أولي مع φ(n) يُنتج مفتاحًا لا يفكّ ما شفّره — عيب صامت لا يظهر إلا عند
    الاستخدام.
    """
    if m <= 0:
        raise ValueError("modulus must be positive")
    g, x, _ = extended_gcd(a % m, m)
    if g != 1:
        raise ValueError(f"no inverse: gcd({a}, {m}) = {g}")
    return x % m


def is_probable_prime(n: int, rounds: int = 32) -> bool:
    """اختبار Miller–Rabin. «محتمل» بالاسم لا بالتحفّظ: احتمال خطأ ≤ 4^-rounds."""
    if n < 2:
        return False
    small = (2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37)
    for p in small:
        if n % p == 0:
            return n == p
    d, s = n - 1, 0
    while d % 2 == 0:
        d //= 2
        s += 1
    for _ in range(rounds):
        a = secrets.randbelow(n - 3) + 2
        x = pow(a, d, n)
        if x in (1, n - 1):
            continue
        for _ in range(s - 1):
            x = pow(x, 2, n)
            if x == n - 1:
                break
        else:
            return False
    return True


def trial_divide(n: int, limit: int) -> int | None:
    """أصغر عامل لـ n ضمن [2, limit]، أو None.

    هنا **السلّم** الذي يفسّر الفيديو كله، وهو مرتّب في الكود بترتيب صعوبته:

    | حجم n | ما يكفيه | الوقت |
    |---|---|---|
    | ~10 خانات | تقسيم حتى الجذر | لحظات |
    | ~40 خانة | Pollard rho | ثوانٍ (القفل الثاني) |
    | ~100 خانة | QS / GNFS | ساعات على حاسوب شخصي (القفل الثالث) |
    | 617 خانة | لا شيء معروف اليوم (القفل الرابع) |

    الفرق ليس «تحسينًا» بل نموّ في التكلفة: التقسيم أُسّي في عدد الخانات
    (يجرّب ∼√n)، وrho ∼n^¼، وGNFS شبه أُسّي. كل قفزة في الحجم تحتاج
    **خوارزمية أخرى**، لا جهازًا أسرع.
    """
    if n % 2 == 0:
        return 2
    f = 3
    step = 2
    while f <= limit:
        if n % f == 0:
            return f
        f += step
    return None


def _pollard_rho(n: int, max_steps: int = 200_000) -> int | None:
    """Pollard rho: يجد عاملًا غير بديهي، بخطوات محدودة معلنة.

    لماذا يُذكر اسمه في الدرس؟ لأن القفل الثاني (٤٠ خانة) يُفتح في ثوانٍ
    **بهذه الخوارزمية بالتحديد** — لا بقوة الجهاز. نفس الحاسوب لا يكسر ٦١٧
    خانة، والسبب في المعادلة لا في العتاد.
    """
    if n % 2 == 0:
        return 2
    for c in (1, 3, 5, 7, 11):
        x = y = 2
        d = 1
        steps = 0
        while d == 1 and steps < max_steps:
            x = (x * x + c) % n
            y = (y * y + c) % n
            y = (y * y + c) % n
            d = math.gcd(abs(x - y), n)
            steps += 1
        if 1 < d < n:
            return d
    return None


def factor_list(n: int, small_limit: int = 100_000, max_steps: int = 200_000) -> list[int] | None:
    """يحلّل n إلى عوامله الأولية بالقوة الغاشمة + rho. None إن تجاوز الميزانية.

    الميزانية معلنة عن قصد: أداة تُرجع «فشل» أفضل من أداة تعلّق. وهي أيضًا
    الإجابة العملية عن سؤال «لماذا لا يكسر هذا الملف القفل الثالث؟» — لأن
    الميزانية تنتهي قبل أن ينتهي العدد.
    """
    if n < 2:
        return None
    factors: list[int] = []
    stack = [n]
    while stack:
        cur = stack.pop()
        if cur == 1:
            continue
        if is_probable_prime(cur):
            factors.append(cur)
            continue
        f = trial_divide(cur, small_limit)
        if f is None:
            f = _pollard_rho(cur, max_steps)
        if f is None or f in (1, cur):
            return None
        stack.append(f)
        stack.append(cur // f)
    return sorted(factors)


def factorize(n: int, limit: int = 100_000) -> tuple[int, int] | None:
    """يحلّل n إلى **عاملين** أوليين (حالة RSA). None إن فشل أو كان العدد غير ذلك.

    التوقيع مُقيَّد بعاملين لأن هذا كل ما يحتاجه RSA: الادّعاء بأن التحليل
    نجح ثم إرجاع ثلاثة عوامل أو عامل واحد كان سيُنتج «مفتاحًا» لا معنى له.
    """
    parts = factor_list(n, small_limit=limit)
    if not parts or len(parts) != 2:
        return None
    return (parts[0], parts[1])


# ---------------------------------------------------------------------- CRT


@dataclass(frozen=True)
class RsaKey:
    n: int
    e: int
    d: int
    p: int | None = None
    q: int | None = None

    def describe(self) -> str:
        phi = (self.p - 1) * (self.q - 1) if self.p and self.q else None
        bits = self.n.bit_length()
        return (
            f"n={self.n} ({bits} bit) · e={self.e} · d={self.d}"
            + (f" · p={self.p} · q={self.q} · φ={phi}" if phi else "")
        )


def key_from_factors(n: int, e: int, p: int, q: int) -> "RsaKey":
    """يبني المفتاح من عوامل **معروفة** بلا تحليل.

    العيب الذي أصلحه هذا: `verify` كانت تنادي `build_key`، و`build_key` تحلّل
    n من الصفر — فيُرفض قفل 40 خانة حتى لو قُدّمت له العوامل الصحيحة. البوابة
    كانت تطلب الدليل ثم ترفض استخدامه.

    العوامل تُتحقَّق هنا (p·q = n، كلاهما أولي) لأن الثقة في معامل قادم من
    خارج الكود ليست أساسًا كافيًا.
    """
    if p <= 1 or q <= 1:
        raise ValueError("factors must be greater than 1")
    if p * q != n:
        raise ValueError(f"p*q != n ({p}\u00d7{q} = {p * q}, not {n})")
    if p == q:
        raise ValueError("factors must be distinct for RSA")
    if not (is_probable_prime(p) and is_probable_prime(q)):
        raise ValueError("both factors must be prime")
    phi = (p - 1) * (q - 1)
    if e <= 1 or math.gcd(e, phi) != 1:
        raise ValueError(f"e={e} is not coprime with \u03c6={phi}; no private key exists")
    return RsaKey(n=n, e=e, d=mod_inverse(e, phi), p=p, q=q)



def build_key(n: int, e: int) -> RsaKey:
    """يبني المفتاح الخاص من (n, e) بعد تحليل n — أي يكسر المفتاح.

    نقطة الدرس: المفتاح **العام** هو (n, e). كل ما في المفتاح الخاص مشتق من
    تحليل n. لذلك «كسّر RSA» تعني جملةً واحدة: **حلّل n**. لا ثغرة في الأسّ
    ولا في الصيغة؛ الصعوبة كلها في التحليل.
    """
    if e <= 1:
        raise ValueError("e must be greater than 1")
    factors = factorize(n)
    if not factors:
        # رسالة الفشل يجب أن تقول **ما العمل**، لا أن تقول «فشل» فقط.
        # القياس في docs/RSA-LOCK-LAB-AR.md يضع سقف هذه الأداة عند ~28 خانة
        # (بايثون بيْثون، بلا اعتماديات). فوقه يحتاج التحليل QS/GNFS.
        raise ValueError(
            f"could not factor n={n} ({len(str(n))} digits) — beyond this tool's "
            f"measured ceiling (~28 digits in pure Python). Use CADO-NFS / msieve / "
            f"YAFU for larger inputs; see docs/RSA-LOCK-LAB-AR.md"
        )
    p, q = factors
    if p * q != n:
        raise ValueError("factorization is inconsistent")
    phi = (p - 1) * (q - 1)
    if math.gcd(e, phi) != 1:
        raise ValueError(f"e={e} is not coprime with φ={phi}; no private key exists")
    d = mod_inverse(e, phi)
    return RsaKey(n=n, e=e, d=d, p=p, q=q)


def crt_combine(r1: int, m1: int, r2: int, m2: int) -> tuple[int, int, int]:
    """يجمع باقيين إلى باقٍ واحد بترديد m1*m2.

    يُرجع (x, k, m) بحيث x = r2 + k*m2 بترديد m1*m2 — وهو **الشكل القابل
    للتحقق يدويًا**: القارئ يرى k بعينه بدل أن يثق برقم سحري.

    الشرط: gcd(m1, m2) = 1. الشرط ليس شكليًا؛ بدونه الحل قد لا يوجد أصلًا.
    """
    if math.gcd(m1, m2) != 1:
        raise ValueError("moduli must be coprime for CRT")
    # x ≡ r1 (mod m1) و x = r2 + k*m2  ⇒  r2 + k*m2 ≡ r1 (mod m1)
    # ⇒ k ≡ (r1 - r2) * m2⁻¹ (mod m1)
    k = ((r1 - r2) * mod_inverse(m2, m1)) % m1
    modulus = m1 * m2
    return (r2 + k * m2) % modulus, k, modulus


def solve_crt_residues(
    n: int, e: int, c: int, p: int, q: int, *, want_k: bool = False
) -> dict:
    """فك التشفير بمسار نظرية الباقي الصينية، مع كشف كل خطوة.

    هذا هو «الحل بورقة وقلم» في الدرس: بدل حساب c^d mod n (رقم ضخم)، نحسب
    الباقي على p وعلى q ثم نجمعهما. المرشّح الحقيقي هو التحقق النهائي:
    m^e mod n يجب أن يساوي c. بدون هذا التحقق، الحل مجرد ادّعاء.
    """
    d = mod_inverse(e, (p - 1) * (q - 1))
    r1 = pow(c, d, p)
    r2 = pow(c, d, q)
    m, k, modulus = crt_combine(r1, p, r2, q)
    out = {
        "d": d,
        "r1": r1,
        "r2": r2,
        "k": k,
        "m": m,
        "modulus": modulus,
        "verified": pow(m, e, n) == c,
        "direct": pow(c, d, n),
    }
    if not want_k:
        out.pop("k")
    return out


# ------------------------------------------------------------------- cipher


def encrypt_int(m: int, key: RsaKey) -> int:
    if not 0 <= m < key.n:
        raise ValueError("message integer must satisfy 0 <= m < n")
    return pow(m, key.e, key.n)


def decrypt_int(c: int, key: RsaKey) -> int:
    if not 0 <= c < key.n:
        raise ValueError("ciphertext integer must satisfy 0 <= c < n")
    return pow(c, key.d, key.n)


# --------------------------------------------------------------- text mode


def decrypt_text(ciphertext: str, key: RsaKey) -> str:
    """يفكّ نصًّا مشفّرًا بترميز «كل قيمة = بايت واحد» للملفات الصغيرة.

    الشكل: أعداد مفصولة بمسافات، كل واحد < n. هذا الترميز **غير آمن** لأي
    رسالة أطول من بايت: تكرار نفس الحرف يُنتج نفس الرقم، فيتسرّب النمط بلا
    فكّ أصلاً. لذلك هذه الأداة تعلن **بصمة** الناتج بدل اكتفائها بالادّعاء.
    """
    values = [int(tok) for tok in ciphertext.split()]
    out = bytes(decrypt_int(v, key) for v in values)
    try:
        return out.decode("utf-8")
    except UnicodeDecodeError as exc:  # pragma: no cover - رسالة تشخيص واضحة
        raise ValueError(f"decrypted bytes are not valid UTF-8: {exc}") from exc


def ciphertext_fingerprint(text: str) -> str:
    """بصمة SHA-256 للشكل القياسي للنص المشفّر.

    تُحسب على الأعداد المضغوطة بمسافة واحدة وبعدها سطر جديد. البصمة على
    الشكل الخام كانت ستفشل من فروق تنسيق لا معنى لها (سطر جديد في النهاية،
    مسافتان بين رقمين) — وهي أخطاء تُضيع وقتًا ولا تشير إلى عيب حقيقي.
    """
    canonical = " ".join(str(int(tok)) for tok in text.split()) + "\n"
    return hashlib.sha256(canonical.encode("ascii")).hexdigest()


# ------------------------------------------------------------ audit / verify


def audit_modulus(n: int, e: int, c: int, claimed_digits: int | None = None) -> dict:
    """يفحص **الشكل** فقط: هل هذه المعطيات معطى RSA صالح؟

    ما يثبته هذا الفحص: الحجم، العلاقة c<n، أن n ليس أوليًا، وأن e متوافق
    مع n. ما **لا** يثبته: أن p,q موجودان بالبنية المفترضة، ولا أي شيء عن
    الجواب. الفرق بين «البيانات متسقة» و«القفل حُلّ» هو الفرق الذي يمنع
    إعلان نجاح كاذب.
    """
    return {
        "digits": len(str(n)),
        "claimed_digits_match": claimed_digits is None or len(str(n)) == claimed_digits,
        "bits": n.bit_length(),
        "c_less_than_n": c < n,
        "n_odd": n % 2 == 1,
        "gcd_e_n_is_one": math.gcd(e, n) == 1,
        "n_not_prime": not is_probable_prime(n),
        "small_factor": trial_divide(n, 1_000_000),
        "solvable_by_this_tool": factorize(n) is not None,
    }


def verify_with_factors(n: int, e: int, c: int, p: int, q: int) -> dict:
    """يفتح القفل **فقط** عند توفّر العاملين p,q.

    هذه هي البوابة التي يصحّ بناؤها قبل توفّر p,q: تقبل العوامل وتتحقق منها،
    وترفض أي زوج لا يعيد c. لا مسار آخر: بلا p,q لا يوجد d، وبلا d لا يوجد
    إثبات. أي «تحقق» آخر (مثل البصمة) لا يمسّ الرسالة أصلًا.
    """
    # لا إعادة تحليل: العوامل هي الدليل، وتُستخدم كما هي بعد التحقق منها.
    key = key_from_factors(n, e, p, q)
    m = decrypt_int(c, key)
    return {
        "p": p, "q": q, "phi": (p - 1) * (q - 1), "d": key.d,
        "m": m, "verified": encrypt_int(m, key) == c,
    }


def plaintext_from_int(m: int) -> str:
    """يفكّ العدد m إلى نص UTF-8 بأقصر تمثيل بايتي.

    هذا هو الترميز الذي يستخدمه التحدي: الرسالة نص عربي (بايتات UTF-8)
    قُرئت كعدد صحيح ثم شُفّرت. عكسها هو `int.to_bytes` بأقل طول ممكن — لا
    بعدد ثابت، لأن الطول الثابت يُنتج أصفارًا في المقدمة تُفسد البايت الأول.
    """
    if m < 0:
        raise ValueError("message integer must be non-negative")
    length = max(1, (m.bit_length() + 7) // 8)
    raw = m.to_bytes(length, "big")
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ValueError(f"plaintext bytes are not valid UTF-8: {exc}") from exc


def sha256_of_int(m: int) -> str:
    """SHA-256 لبايتات m — الشكل الذي يطابق بصمات التحدي.

    القياس على القفل الثاني أثبت أن البصمة المعلنة = بصمة **النص الصريح**
    كبايتات، لا بصمة النص المشفّر. هذه الدالة تجعل التحقق ممكنًا بلا كشف
    الرسالة في السجلات.
    """
    length = max(1, (m.bit_length() + 7) // 8)
    return hashlib.sha256(m.to_bytes(length, "big")).hexdigest()


def fingerprint_note(ciphertext: str, claimed_sha256: str) -> dict:
    """هل البصمة المعلنة = بصمة النص المشفّر كما نكتبه؟

    إن لم تكن، فالأرجح أنها بصمة **النص الصريح** (الجواب) — تصميم تحقّق
    يُثبت الحل دون كشفه. في هذه الحالة البصمة **لا تُغني عن العوامل**: لا
    توجد طريقة لاستنتاج m من بصمة m دون عكس SHA-256.
    """
    actual = ciphertext_fingerprint(ciphertext)
    return {
        "claimed": claimed_sha256.lower(),
        "actual_ciphertext_sha256": actual,
        "matches_ciphertext": actual == claimed_sha256.lower(),
        "verdict": (
            "البصمة تطابق النص المشفّر: يمكن التحقق دون فكّ."
            if actual == claimed_sha256.lower()
            else "البصمة لا تطابق النص المشفّر؛ الأرجح أنها للنص الصريح — وتحتاج العوامل للتحقق."
        ),
    }


def generate_key(bits: int = 1024) -> RsaKey:
    """توليد مفتاح تعليمي. `bits` عدد خانات المعامل n.

    تحذير مكتوب في الكود لا في التوثيق فقط: 1024 بت دون المستوى المطلوب
    اليوم (2048 حدّ أدنى شائع). هذه دالة تعليمية.
    """
    if bits < 64:
        raise ValueError("bits must be at least 64")
    half = bits // 2

    def prime_with_bits(k: int) -> int:
        while True:
            candidate = secrets.randbits(k) | (1 << (k - 1)) | 1
            if is_probable_prime(candidate):
                return candidate

    while True:
        p = prime_with_bits(half)
        q = prime_with_bits(bits - half)
        n = p * q
        phi = (p - 1) * (q - 1)
        e = 65537
        if n.bit_length() == bits and math.gcd(e, phi) == 1:
            return RsaKey(n=n, e=e, d=mod_inverse(e, phi), p=p, q=q)
