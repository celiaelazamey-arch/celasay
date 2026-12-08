#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""tls_pq_probe.py — يقيس مجموعة تبادل المفاتيح التي يُفاوض عليها خادم TLS.

الغرض: الإجابة عن سؤال واحد بدليل لا باقتباس — «هل تبادل المفاتيح على هذا
النطاق هجين ما بعد كمي (`X25519MLKEM768`) أم `X25519` التقليدي؟»

كيف يعمل
--------
يستدعي `openssl s_client` (قراءة فقط: مصافحة ثم إغلاق، بلا أي طلب HTTP)
ويقرأ منه سطرين:

  `Server Temp Key:` — المجموعة التي **اتفق عليها الطرفان فعليًا**.
  `Cipher is`        — مجموعة التشفير.

أحكام صريحة وثلاث حالات (لا اثنتان)
------------------------------------
* `PQ_HYBRID`      — المجموعة تحتوي `MLKEM`/`KYBER`: تبادل هجين.
* `CLASSICAL_ONLY` — المجموعة `X25519` أو `P-256` وحدها: **لا** حماية كمّية.
* `UNREACHABLE`    — لا مصافحة (حجب شبكة أو خادم ميت). هذا **ليس** نتيجة
  أمنية، وأي أداة تخلط بينه وبين `CLASSICAL_ONLY` تكذب على مستخدمها.

وهنا تكمن النقطة الحاسمة: `openssl 3.0` **لا يدعم** `X25519MLKEM768` في
مجموعاته أصلًا. لذلك لو ردّ الخادم `SERVER_KEY_SHARE_PQ` فسيرفض العميل
المصافحة أو يتراجع إلى مجموعة أخرى — والفرق بين «الخادم لا يدعم» و«عميلي
لا يدعم» لا يظهر في الأسطر النهائية. الأداة تتحقق من قدرة OpenSSL نفسها
أولًا وتعلنها، لأن فحصًا بعميل أعمى ليس فحصًا.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys

__all__ = ["inspect_openssl", "probe_host", "PQ_ALIASES"]

PQ_ALIASES = ("mlkem", "kyber", "x25519mlkem768", "x25519kyber768")

# المجموعات التقليدية التي قد تظهر — تُذكر للتمييز لا للاعتماد عليها.
CLASSICAL = ("x25519", "x448", "p-256", "p-384", "p-521", "secp256r1", "secp384r1")


def inspect_openssl() -> dict:
    """ما الذي يدعمه العميل المحلي فعلًا؟

    تُنفَّذ أولًا لأن نتيجتها تُغيّر تفسير كل ما بعدها. عميل بلا MLKEM
    سيُظهر `X25519` حتى لو كان الخادم يدعم الهجين — والخلط بين الحالتين هو
    أشهر خطأ في هذا النوع من الفحوص.
    """
    path = shutil.which("openssl")
    if not path:
        return {"available": False, "version": None, "supports_mlkem": None, "groups": []}
    try:
        version = subprocess.run(
            [path, "version"], capture_output=True, text=True, timeout=15
        ).stdout.strip()
        listed = subprocess.run(
            [path, "list", "-key-exchange-algorithms"],
            capture_output=True, text=True, timeout=15,
        ).stdout
    except (OSError, subprocess.SubprocessError) as exc:  # pragma: no cover
        return {"available": False, "version": None, "supports_mlkem": None, "error": str(exc),
                "groups": []}
    groups = [
        m.group(1) for m in re.finditer(r"\{\s*[\d.]+,\s*([^,}]+)", listed)
    ] + re.findall(r"^\s+([A-Za-z0-9-]+)\s+@", listed, re.M)
    lowered = listed.lower()
    return {
        "available": True,
        "version": version,
        "supports_mlkem": any(alias in lowered for alias in PQ_ALIASES),
        "groups": sorted(set(g.strip() for g in groups)),
        "path": path,
    }


def probe_host(host: str, port: int = 443, timeout: int = 25) -> dict:
    """مصافحة واحدة، وثلاثة أحكام ممكنة — بلا خلط بينها."""
    result: dict = {
        "host": host,
        "port": port,
        "verdict": None,
        "group": None,
        "cipher": None,
        "tls_version": None,
        "reason": None,
    }
    if not shutil.which("openssl"):
        result.update(verdict="NO_TOOL", reason="openssl غير مثبّت")
        return result

    cmd = ["openssl", "s_client", "-connect", f"{host}:{port}", "-servername", host]
    try:
        proc = subprocess.run(
            cmd, input="", capture_output=True, text=True, timeout=timeout
        )
    except subprocess.TimeoutExpired:
        result.update(verdict="UNREACHABLE", reason=f"انتهى الوقت بعد {timeout}s")
        return result
    except OSError as exc:  # pragma: no cover
        result.update(verdict="UNREACHABLE", reason=str(exc))
        return result

    blob = f"{proc.stdout}\n{proc.stderr}"

    # الفشل يُقرأ **قبل** النجاح: نص المصافحة الفاشلة يحتوي أسطرًا تشبه
    # النجاح (مثل «Cipher is (NONE)»)، وقراءتها كنجاح أسوأ خطأ ممكن هنا.
    #
    # وترتيب الفشل نفسه مهم: «DNS لم يُحلّ» يسبق «الشبكة حجبت»، لأن الخلط
    # بينهما يجعل نطاقًا غير مسجّل يبدو محجوبًا — أو أسوأ: نطاقًا غير موجود
    # يبدو كأنه رُفض لأسباب تشفيرية. الحالتان مختلفتان تمامًا.
    if "Name or service not known" in blob or "BIO_lookup_ex" in blob or "getaddrinfo" in blob:
        result.update(
            verdict="DNS_FAILED",
            reason="الاسم لا يُحلّ إلى عنوان — النطاق غير مسجّل أو غير مُعدّ. ليست نتيجة أمنية.",
        )
        return result

    if "Connection refused" in blob or "errno=111" in blob:
        result.update(verdict="UNREACHABLE", reason="المنفذ مغلق أو رفض الاتصال.")
        return result

    if "timed out" in blob.lower() or "errno=110" in blob:
        result.update(verdict="UNREACHABLE", reason="انتهى وقت الاتصال.")
        return result

    if "no peer certificate available" in blob or "unexpected eof" in blob or "Cipher is (NONE)" in blob:
        result.update(
            verdict="UNREACHABLE",
            reason="لا مصافحة: الخادم لم يرد، أو الشبكة تحجب المضيف. ليست نتيجة أمنية.",
        )
        return result

    group_match = re.search(r"Server Temp Key:\s*([A-Za-z0-9_]+)", blob)
    cipher_match = re.search(r"Cipher is\s+(\S+)", blob)
    version_match = re.search(r"^\s*Protocol\s*:\s*(TLSv[\d.]+)", blob, re.M)

    group = group_match.group(1) if group_match else None
    result.update(
        group=group,
        cipher=cipher_match.group(1) if cipher_match else None,
        tls_version=version_match.group(1) if version_match else None,
    )

    lowered = (group or "").lower()
    if any(alias in lowered for alias in PQ_ALIASES):
        result["verdict"] = "PQ_HYBRID"
    elif any(c in lowered for c in CLASSICAL):
        result["verdict"] = "CLASSICAL_ONLY"
    else:
        result["verdict"] = "UNKNOWN_GROUP"
    return result


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="tls_pq_probe",
        description="يقيس مجموعة تبادل المفاتيح الفعلية لخادم TLS (قراءة فقط)",
    )
    parser.add_argument("hosts", nargs="+", help="أسماء المضيفين")
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--timeout", type=int, default=25)
    args = parser.parse_args(argv)

    client = inspect_openssl()
    print("العميل المحلي:")
    if not client["available"]:
        print("  openssl غير متوفّر — لا يمكن القياس")
        return 2
    print(f"  {client['version']}")
    print(f"  يدعم MLKEM: {'نعم' if client['supports_mlkem'] else 'لا'}")
    print(f"  المجموعات المتاحة: {', '.join(client['groups']) or '(لا شيء)'}")
    if not client["supports_mlkem"]:
        print(
            "  ⚠️  عميل بلا MLKEM: أي نتيجة X25519 أدناه **لا تُثبت** غياب الهجين\n"
            "      عند الخادم — تُثبت فقط ما تفاوض عليه هذا العميل. لقياس الهجين\n"
            "      يلزم OpenSSL 3.2+ أو عميل يدعم X25519MLKEM768."
        )
    print()

    results = []
    for host in args.hosts:
        res = probe_host(host, timeout=args.timeout)
        res["client_supports_mlkem"] = client["supports_mlkem"]
        results.append(res)
        verdict = res["verdict"] or "?"
        detail = res["group"] or res["reason"] or ""
        print(f"{host:<28} {verdict:<16} {detail}")
        if res["verdict"] in ("UNREACHABLE", "DNS_FAILED"):
            print(f"{'':<28} ⚠️  ليس قياسًا أمنيًا: {res['reason']}")

    if args.json:
        print(json.dumps({"client": client, "results": results}, ensure_ascii=False, indent=2))

    # 2 = لم يُقَس شيء. الصدق في رمز الخروج: غياب القياس ليس نتيجة.
    if all(r["verdict"] in ("UNREACHABLE", "DNS_FAILED") for r in results):
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
