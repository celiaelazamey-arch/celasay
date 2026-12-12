#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
vercel_deploy_agent.py — وكيل نشر ذكي وحتمي لـ Vercel في مستودع celasay.

«سحر بايثون» (Python 3.10+، المكتبة القياسية فقط — صفر اعتماديات خارجية مثل requests):
يجمع بين فحوصات الجاهزية قبل النشر (Next.js + Vitest + Python gates)، ووضع المعاينة
الآمن (plan)، والنشر الفعلي الحتمي عبر Vercel REST API (`https://api.vercel.com`) أو
Deploy Hook، ومراقبة حالة البناء + التحقق من عقد `/api/health`، والإشعارات الفورية
المصفّاة من الأسرار (Slack / Telegram / Discord webhook).

لمحة معمارية (إصلاح العيوب الشائعة + تحصين المهلات وإعادة المحاولة):
  1. عنوان API الحقيقي هو `https://api.vercel.com` وليس `https://vercel.com`.
  2. صفر تمرير للتوكن في سطر الأوامر (`--token=...` يفضح السر في `ps aux` وسجلات النظام)؛
     النشر يتم عبر REST API مباشرة بترويسة `Authorization: Bearer` أو عبر Deploy Hook،
     مع رفض صريح لأي تحويل HTTP (3xx) لمنع تسريب الترويسة.
  3. فصل مهلة الاتصال (`connect_timeout`) عن مهلة القراءة (`read_timeout`) عبر `http.client`
     القياسي: TCP/TLS handshake يخضع لـ `connect_timeout` صارم، ثم يُعاد ضبط مهلة المقس
     إلى `read_timeout` لقراءة الاستجابة.
  4. إعادة محاولة واعية بالتماثل (Idempotency-Aware Retry):
     - طلبات القراءة (`GET`/`HEAD`) تعاد تلقائياً عند أخطاء الشبكة أو `429`/`502`/`503`/`504`
       بتراجع أسي (Exponential Backoff) مقفول بسقف، مع امتثال صريح لترويسة `Retry-After`
       (ثوانٍ رقمية أو تاريخ RFC-7231 HTTP-date).
     - طلبات الكتابة المغيّرة للحالة (`POST` لإنشاء نشر أو إطلاق Deploy Hook) **لا تُعاد أبداً**
       عند استلام استجابة HTTP عابرة (`502`/`503`/`504`/`429`) أو انتهاء مهلة القراءة بعد
       إرسال الحمولة، بل تُعاد **فقط** عند فشل مرحلة الاتصال (`connect-failed`) قبل إرسال أي بايت!
  5. ميزانية زمنية شاملة (`deadline_sec`) محترمة بدقة: لا ينام الوكيل (في الـ Retry أو الـ Poll)
     لفترة تتجاوز الوقت المتبقي حتى الـ Deadline، ويتقارب مع استقرار عقد `/api/health` بعد
     بلوغ حالة `READY` بدلاً من الفشل من أول استعلام مبكر لحافة CDN.

رموز الخروج القياسية (متوافقة مع `tools/deploy_gate.py` و`tools/vercelDeploy.mjs`):
  0 = GO / SERVING / DRY_RUN / HONEST_NOOP
  1 = FAIL (فشل بوابة محلية، أو رفض نشر، أو انحراف عقد، أو استنفاد محاولات قراءة حرجة)
  2 = INCOMPLETE / HALTED (مفتاح الإيقاف مفعّل، أو انتهت مهلة انتظار البناء/الـ SHA)

الاستخدام:
  python3 tools/vercel_deploy_agent.py plan [--sha SHA] [--skip-tests] [--allow-dirty] [--out FILE]
  python3 tools/vercel_deploy_agent.py deploy [--sha SHA] [--run-vitest] [--notify] [--out FILE]
  python3 tools/vercel_deploy_agent.py status [--sha SHA] [--out FILE]
"""

from __future__ import annotations

import argparse
import dataclasses
import datetime as dt
import email.utils
import http.client
import json
import os
import re
import socket
import ssl
import subprocess
import sys
import time
import urllib.parse
from pathlib import Path
from typing import Any, Callable

# استيراد بوابات المستودع الحالية لتجنب تكرار العقود (مصدر حقيقة واحد)
TOOLS_DIR = Path(__file__).resolve().parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

import deploy_gate as dg  # noqa: E402

ROOT = TOOLS_DIR.parent
API_BASE = "https://api.vercel.com"
DEFAULT_PROJECT_NAME = "celasay"
DEFAULT_PROJECT_ID = "prj_UDgGto9dV7Fmfv3qNt3V0sbTCwVR"
DEFAULT_TEAM_ID = "team_ubevSn7SuqnPhhBKARvtDqtQ"
DEFAULT_GITHUB_REPO_ID = "1482187308"
DEFAULT_HEALTH_URL = f"{dg.PROD_BASE}/api/health"

GIT_SHA_RE = re.compile(r"^[0-9a-f]{7,40}$", re.IGNORECASE)
SCOPE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,128}$")
TERMINAL_STATES = frozenset({"READY", "ERROR", "CANCELED"})
IDEMPOTENT_METHODS = frozenset({"GET", "HEAD"})
RETRYABLE_HTTP_STATUSES = frozenset({408, 429, 500, 502, 503, 504})

# إعدادات المهلات وإعادة المحاولة الافتراضية
DEFAULT_CONNECT_TIMEOUT_SEC = 5.0
DEFAULT_READ_TIMEOUT_SEC = 15.0
DEFAULT_READ_MAX_ATTEMPTS = 3
DEFAULT_MUTATION_CONNECT_ATTEMPTS = 2
DEFAULT_BACKOFF_BASE_SEC = 1.0
DEFAULT_BACKOFF_MAX_SEC = 30.0
DEFAULT_MAX_RETRY_AFTER_SEC = 60.0

# نفس أنماط الأسرار المحظور خروجها في أي سجل أو إشعار (متوافق مع sentinelNotify.mjs + verify_real.py)
SECRET_LEAK_RE = re.compile(
    r"(?:"
    r"sb_secret_[A-Za-z0-9_-]{8,}|"
    r"service_role|"
    r"eyJhbGciOi[A-Za-z0-9_-]{10,}|"
    r"\bsk-(?:proj-)?[A-Za-z0-9_-]{16,}|"
    r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}|"
    r"\bgithub_pat_[A-Za-z0-9_]{20,}|"
    r"\bv1:[A-Za-z0-9+/=]{2,}:|"
    r"Bearer\s+[A-Za-z0-9._-]{12,}|"
    r"/v1/(?:integrations/)?deploy/[A-Za-z0-9/_-]+"
    r")"
)

EXIT_OK = 0
EXIT_FAIL = 1
EXIT_HALT_OR_TIMEOUT = 2


@dataclasses.dataclass(frozen=True)
class TimeoutPolicy:
    """سياسة المهلات الصريحة: فصل مهلة الاتصال عن مهلة القراءة + سقف إعادة المحاولة."""

    connect_sec: float = DEFAULT_CONNECT_TIMEOUT_SEC
    read_sec: float = DEFAULT_READ_TIMEOUT_SEC
    read_max_attempts: int = DEFAULT_READ_MAX_ATTEMPTS
    mutation_connect_attempts: int = DEFAULT_MUTATION_CONNECT_ATTEMPTS
    backoff_base_sec: float = DEFAULT_BACKOFF_BASE_SEC
    backoff_max_sec: float = DEFAULT_BACKOFF_MAX_SEC
    max_retry_after_sec: float = DEFAULT_MAX_RETRY_AFTER_SEC

    def __post_init__(self) -> None:
        if self.connect_sec <= 0 or self.read_sec <= 0:
            raise ValueError("timeouts-must-be-positive")
        if self.read_max_attempts < 1 or self.mutation_connect_attempts < 1:
            raise ValueError("attempts-must-be-at-least-1")
        if self.backoff_base_sec < 0 or self.backoff_max_sec < 0 or self.max_retry_after_sec < 0:
            raise ValueError("backoff-must-be-non-negative")


@dataclasses.dataclass(frozen=True)
class HttpExchangeResult:
    """نتيجة طلب HTTP غنية بالتشخيص لتصنيف الأخطاء بأمان (بدون أي تسريب للأسرار)."""

    status: int
    body: Any
    headers: dict[str, str] = dataclasses.field(default_factory=dict)
    phase: str = "response"  # "connect" | "write" | "read" | "redirect" | "response"
    error_kind: str = ""
    attempts: int = 1


# نوع دالة النقل القابلة للحقن في الاختبارات (تقبل الشكل الجديد أو الثنائي القديم للتوافق)
RawRequester = Callable[..., HttpExchangeResult | tuple[int, Any] | tuple[int, Any, dict[str, str]]]


def utc_now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def is_deploy_halted(env: dict[str, str] | None = None) -> bool:
    """يطابق منطق VERCEL_DEPLOY_HALTED في deploy-production.yml وdeployConsent.ts."""
    src = env if env is not None else os.environ
    raw = src.get("VERCEL_DEPLOY_HALTED", "").strip().lower()
    return raw in ("1", "true", "yes")


def payload_is_secret_free(payload: Any) -> bool:
    """يتحقق من خلو الحمولة النصية أو الكائنية من أي نمط معروف للأسرار."""
    raw = payload if isinstance(payload, str) else json.dumps(payload, ensure_ascii=False)
    return SECRET_LEAK_RE.search(raw) is None


def validate_https_endpoint(url: str, *, allowed_host_suffix: str | None = None) -> str:
    """يتحقق أن الرابط HTTPS صريح (أو loopback محلي للاختبار) ويطابق المضيف إن حُدّد."""
    cleaned = url.strip()
    parsed = urllib.parse.urlparse(cleaned)
    host = (parsed.hostname or "").lower()
    if parsed.scheme == "http" and host in ("127.0.0.1", "localhost"):
        return cleaned
    if parsed.scheme != "https" or not host:
        raise ValueError("endpoint-must-be-https")
    if parsed.username or parsed.password:
        raise ValueError("endpoint-must-not-embed-credentials")
    if allowed_host_suffix and not (
        host == allowed_host_suffix or host.endswith(f".{allowed_host_suffix}")
    ):
        raise ValueError(f"endpoint-host-not-allowed:{host}")
    return cleaned


def validate_deploy_hook_url(hook_url: str) -> tuple[bool, str]:
    """يتحقق من صحة رابط Vercel Deploy Hook دون طباعة الرابط (لأنه سر بحد ذاته)."""
    try:
        parsed = urllib.parse.urlparse(hook_url.strip())
    except ValueError:
        return False, "deploy-hook-malformed"
    host = (parsed.hostname or "").lower()
    if parsed.scheme == "http" and host in ("127.0.0.1", "localhost"):
        if re.search(r"/v1/(?:integrations/)?deploy/", parsed.path or ""):
            return True, "ok"
        return False, "deploy-hook-not-a-hook-path"
    if parsed.scheme != "https" or not (host == "vercel.com" or host.endswith(".vercel.com")):
        return False, "deploy-hook-not-vercel-host"
    if not re.search(r"/v1/(?:integrations/)?deploy/", parsed.path or ""):
        return False, "deploy-hook-not-a-hook-path"
    return True, "ok"


def parse_retry_after(
    header_value: str | None,
    *,
    now_utc: dt.datetime | None = None,
    max_sec: float = DEFAULT_MAX_RETRY_AFTER_SEC,
) -> float | None:
    """يحلّل ترويسة `Retry-After` (ثوانٍ صحيحة/عشرية أو تاريخ HTTP RFC-7231) بسقف آمن."""
    if not header_value:
        return None
    raw = header_value.strip()
    if not raw:
        return None

    # الشكل الأول: عدد ثوانٍ (مثل "5" أو "2.5")
    try:
        seconds = float(raw)
        if seconds < 0:
            return 0.0
        return min(seconds, max_sec)
    except ValueError:
        pass

    # الشكل الثاني: تاريخ RFC-7231 (مثل "Wed, 09 Dec 2026 12:00:00 GMT")
    try:
        parsed_dt = email.utils.parsedate_to_datetime(raw)
        if parsed_dt.tzinfo is None:
            parsed_dt = parsed_dt.replace(tzinfo=dt.timezone.utc)
        ref = now_utc or dt.datetime.now(dt.timezone.utc)
        delta = (parsed_dt.astimezone(dt.timezone.utc) - ref).total_seconds()
        return min(max(0.0, delta), max_sec)
    except (TypeError, ValueError, OverflowError):
        return None


def compute_backoff_delay(
    attempt: int,
    *,
    retry_after_header: str | None = None,
    base_sec: float = DEFAULT_BACKOFF_BASE_SEC,
    max_sec: float = DEFAULT_BACKOFF_MAX_SEC,
    max_retry_after_sec: float = DEFAULT_MAX_RETRY_AFTER_SEC,
    now_utc: dt.datetime | None = None,
) -> float:
    """يحسب زمن الانتظار قبل المحاولة التالية: يحترم `Retry-After` إن وُجد وإلا تراجع أسي."""
    exp_delay = min(max_sec, base_sec * (2 ** max(0, attempt - 1)))
    parsed_ra = parse_retry_after(
        retry_after_header,
        now_utc=now_utc,
        max_sec=max_retry_after_sec,
    )
    if parsed_ra is not None:
        return max(parsed_ra, min(exp_delay, 0.25)) if parsed_ra == 0 else parsed_ra
    return exp_delay


def should_retry_exchange(method: str, result: HttpExchangeResult) -> tuple[bool, str]:
    """
    مصنّف الأخطاء الواعي بالتماثل (Idempotency-Aware Error Triage):
      - طلبات القراءة (GET/HEAD): تعاد عند فشل الاتصال/القراءة أو 408/429/500/502/503/504.
      - طلبات الكتابة (POST): لا تعاد إلا إذا فشل الاتصال (phase == 'connect') قبل إرسال أي بايت!
        أما إن أُرسلت الحمولة وفشلت القراءة أو عاد 502/503/504/429 فلا نعيد المحاولة أبداً لمنع
        خلق عمليتي نشر متوازيتين واستنزاف حصة Vercel.
      - التحويلات (3xx / phase == 'redirect'): مرفوضة أمنياً ولا تعاد أبداً.
    """
    upper_method = method.upper()
    if result.phase == "redirect" or (300 <= result.status < 400):
        return False, "redirect-refused"

    if upper_method in IDEMPOTENT_METHODS:
        if result.status == 0 and result.phase in ("connect", "write", "read"):
            return True, f"transient-network-{result.phase}"
        if result.status in RETRYABLE_HTTP_STATUSES:
            return True, f"transient-http-{result.status}"
        return False, "terminal-response"

    # طلبات مغيّرة للحالة (POST وغيرها)
    if result.status == 0 and result.phase == "connect":
        return True, "pre-send-connect-failure"
    return False, "non-idempotent-no-retry"


def _normalize_exchange(
    raw: HttpExchangeResult | tuple[int, Any] | tuple[int, Any, dict[str, str]],
) -> HttpExchangeResult:
    """يوحّد مخرجات دالة النقل المحقونة (يدعم الاختبارات المبسطة والكاملة معاً)."""
    if isinstance(raw, HttpExchangeResult):
        return raw
    if isinstance(raw, tuple):
        if len(raw) == 2:
            status, body = raw
            hdrs: dict[str, str] = {}
        elif len(raw) == 3:
            status, body, hdrs = raw
        else:
            raise ValueError("invalid-requester-tuple-length")
        phase = "response"
        err_kind = ""
        if status == 0 and isinstance(body, dict):
            phase = str(body.get("phase") or "connect")
            err_kind = str(body.get("network_error") or "NetworkError")
        elif 300 <= status < 400:
            phase = "redirect"
        return HttpExchangeResult(
            status=int(status),
            body=body,
            headers={str(k).lower(): str(v) for k, v in hdrs.items()},
            phase=phase,
            error_kind=err_kind,
        )
    raise TypeError(f"unsupported-exchange-type:{type(raw).__name__}")


def http_exchange_once(
    url: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    body: dict[str, Any] | None = None,
    connect_timeout: float = DEFAULT_CONNECT_TIMEOUT_SEC,
    read_timeout: float = DEFAULT_READ_TIMEOUT_SEC,
) -> HttpExchangeResult:
    """
    ينفّذ تبادل HTTP واحد عبر `http.client` القياسي بفصل حقيقي بين:
      1) `connect_timeout`: يطبَّق على DNS + TCP connect + TLS handshake.
      2) `read_timeout`: يطبَّق بعد نجاح الاتصال لقراءة الحالة والترويسات والجسم.
    يرفض أي استجابة تحويل `3xx` فوراً دون تتبّعها حفاظاً على سرية الترويسات.
    """
    parsed = urllib.parse.urlparse(url.strip())
    scheme = (parsed.scheme or "").lower()
    host = parsed.hostname or ""
    if scheme not in ("https", "http") or not host:
        return HttpExchangeResult(
            status=0,
            body={"network_error": "InvalidURL"},
            phase="connect",
            error_kind="InvalidURL",
        )
    if scheme == "http" and host.lower() not in ("127.0.0.1", "localhost"):
        return HttpExchangeResult(
            status=0,
            body={"network_error": "InsecureHTTPForbidden"},
            phase="connect",
            error_kind="InsecureHTTPForbidden",
        )

    port = parsed.port or (443 if scheme == "https" else 80)
    target_path = parsed.path or "/"
    if parsed.query:
        target_path = f"{target_path}?{parsed.query}"

    hdrs: dict[str, str] = {
        "User-Agent": "celasay-vercel-deploy-agent/1.1",
        "Accept": "application/json",
        "Connection": "close",
    }
    if headers:
        hdrs.update(headers)

    payload_bytes: bytes | None = None
    if body is not None:
        payload_bytes = json.dumps(body).encode("utf-8")
        hdrs.setdefault("Content-Type", "application/json")
        hdrs["Content-Length"] = str(len(payload_bytes))

    conn: http.client.HTTPConnection
    if scheme == "https":
        ctx = ssl.create_default_context()
        conn = http.client.HTTPSConnection(host, port, timeout=connect_timeout, context=ctx)
    else:
        conn = http.client.HTTPConnection(host, port, timeout=connect_timeout)

    try:
        # المرحلة 1: الاتصال والمصافحة (خاضعة لـ connect_timeout فقط — لم يُرسل أي بايت تطبيق بعد)
        try:
            conn.connect()
        except (TimeoutError, socket.timeout, ssl.SSLError, OSError, http.client.HTTPException) as err:
            return HttpExchangeResult(
                status=0,
                body={"network_error": type(err).__name__, "phase": "connect"},
                phase="connect",
                error_kind=type(err).__name__,
            )

        # الانتقال إلى مهلة القراءة/الكتابة بعد نجاح الاتصال
        if conn.sock is not None:
            conn.sock.settimeout(read_timeout)

        # المرحلة 2: إرسال الطلب
        try:
            conn.request(method.upper(), target_path, body=payload_bytes, headers=hdrs)
        except (TimeoutError, socket.timeout, ssl.SSLError, OSError, http.client.HTTPException) as err:
            return HttpExchangeResult(
                status=0,
                body={"network_error": type(err).__name__, "phase": "write"},
                phase="write",
                error_kind=type(err).__name__,
            )

        # المرحلة 3: قراءة الاستجابة (خاضعة لـ read_timeout)
        try:
            resp = conn.getresponse()
            resp_headers = {k.lower(): v for k, v in resp.getheaders()}
            status = int(resp.status)

            if 300 <= status < 400:
                # لا نتتبع التحويل أبداً ولا نعيد المحاولة عليه
                resp.read(512)
                return HttpExchangeResult(
                    status=status,
                    body={"redirect_blocked": True},
                    headers=resp_headers,
                    phase="redirect",
                    error_kind="RedirectBlocked",
                )

            raw_bytes = resp.read() if method.upper() != "HEAD" else b""
        except (TimeoutError, socket.timeout, ssl.SSLError, OSError, http.client.HTTPException) as err:
            return HttpExchangeResult(
                status=0,
                body={"network_error": type(err).__name__, "phase": "read"},
                phase="read",
                error_kind=type(err).__name__,
            )

        raw_text = raw_bytes.decode("utf-8", errors="replace")
        if not raw_text:
            parsed_body: Any = {}
        else:
            try:
                parsed_body = json.loads(raw_text)
            except json.JSONDecodeError:
                parsed_body = {"raw_non_json": True}

        return HttpExchangeResult(
            status=status,
            body=parsed_body,
            headers=resp_headers,
            phase="response",
        )
    finally:
        try:
            conn.close()
        except OSError:
            pass


def execute_with_retry(
    url: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    body: dict[str, Any] | None = None,
    policy: TimeoutPolicy | None = None,
    deadline_monotonic: float | None = None,
    raw_requester: RawRequester = http_exchange_once,
    sleeper: Callable[[float], None] = time.sleep,
    clock: Callable[[], float] = time.monotonic,
    utc_clock: Callable[[], dt.datetime] | None = None,
) -> HttpExchangeResult:
    """
    محرّك إعادة المحاولة الموحّد:
      - يحدد السقف الأقصى للمحاولات حسب طبيعة الطلب (`read_max_attempts` للقراءة مقابل
        `mutation_connect_attempts` لطلبات POST عند فشل الاتصال قبل الإرسال فقط).
      - يقلّص مهلة الاتصال/القراءة وزمن النوم تلقائياً كي لا يتجاوز `deadline_monotonic` إن وُجد.
      - يحترم `Retry-After` عند `429`/`503`.
    """
    pol = policy or TimeoutPolicy()
    upper_method = method.upper()
    max_attempts = (
        pol.read_max_attempts
        if upper_method in IDEMPOTENT_METHODS
        else pol.mutation_connect_attempts
    )

    last_result: HttpExchangeResult | None = None
    for attempt in range(1, max_attempts + 1):
        connect_t = pol.connect_sec
        read_t = pol.read_sec
        if deadline_monotonic is not None:
            remaining = deadline_monotonic - clock()
            if remaining <= 0:
                if last_result is not None:
                    return dataclasses.replace(last_result, attempts=attempt - 1)
                return HttpExchangeResult(
                    status=0,
                    body={"network_error": "DeadlineExceededBeforeRequest", "phase": "connect"},
                    phase="connect",
                    error_kind="DeadlineExceededBeforeRequest",
                    attempts=0,
                )
            connect_t = max(0.05, min(connect_t, remaining))
            read_t = max(0.05, min(read_t, remaining))

        # استدعاء دالة النقل مع دعم التواقيع المختصرة في الاختبارات
        try:
            raw = raw_requester(
                url,
                method=upper_method,
                headers=headers,
                body=body,
                connect_timeout=connect_t,
                read_timeout=read_t,
            )
        except TypeError:
            raw = raw_requester(
                url,
                method=upper_method,
                headers=headers,
                body=body,
                timeout=int(max(1.0, read_t)),
            )

        current = dataclasses.replace(_normalize_exchange(raw), attempts=attempt)
        last_result = current

        retry_ok, _ = should_retry_exchange(upper_method, current)
        if not retry_ok or attempt >= max_attempts:
            return current

        now_dt = utc_clock() if utc_clock is not None else dt.datetime.now(dt.timezone.utc)
        delay = compute_backoff_delay(
            attempt,
            retry_after_header=current.headers.get("retry-after"),
            base_sec=pol.backoff_base_sec,
            max_sec=pol.backoff_max_sec,
            max_retry_after_sec=pol.max_retry_after_sec,
            now_utc=now_dt,
        )

        if deadline_monotonic is not None:
            remaining_after = deadline_monotonic - clock()
            # إن كان الانتظار المطلوب (مثل Retry-After طويل) يتجاوز المهلة الإجمالية، نخرج فوراً
            # بدلاً من إهدار الوقت في نوم سيفشل حتماً بعد الاستيقاظ!
            if remaining_after <= 0 or delay >= remaining_after:
                return current
            delay = min(delay, remaining_after)

        if delay > 0:
            sleeper(delay)

    assert last_result is not None
    return last_result


def http_json(
    url: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    body: dict[str, Any] | None = None,
    timeout: int = 15,
    connect_timeout: float | None = None,
    read_timeout: float | None = None,
) -> tuple[int, Any]:
    """واجهة مبسطة متوافقة خلفياً تعيد `(status_code, parsed_body)` عبر `http_exchange_once`."""
    c_to = connect_timeout if connect_timeout is not None else min(DEFAULT_CONNECT_TIMEOUT_SEC, float(timeout))
    r_to = read_timeout if read_timeout is not None else float(timeout)
    res = http_exchange_once(
        url,
        method=method,
        headers=headers,
        body=body,
        connect_timeout=c_to,
        read_timeout=r_to,
    )
    return res.status, res.body


def resolve_git_head_sha(cwd: Path = ROOT) -> str:
    """يقرأ HEAD SHA الحالي من Git بأمان (shell=False)."""
    proc = subprocess.run(
        ["git", "rev-parse", "HEAD"],
        cwd=str(cwd),
        capture_output=True,
        text=True,
        timeout=10,
        shell=False,
    )
    sha = proc.stdout.strip().lower()
    if proc.returncode != 0 or not GIT_SHA_RE.match(sha):
        return ""
    return sha


def resolve_git_branch(cwd: Path = ROOT) -> str:
    """يقرأ اسم الفرع الحالي من Git."""
    proc = subprocess.run(
        ["git", "rev-parse", "--abbrev-ref", "HEAD"],
        cwd=str(cwd),
        capture_output=True,
        text=True,
        timeout=10,
        shell=False,
    )
    return proc.stdout.strip() if proc.returncode == 0 else ""


def build_vercel_url(path: str, *, team_scope: str = "", params: dict[str, str] | None = None) -> str:
    """يبني رابطاً مثبتاً على `https://api.vercel.com` مع دعم teamId أو slug."""
    q: dict[str, str] = {}
    if params:
        for k, v in params.items():
            if v:
                q[k] = v
    scope = team_scope.strip()
    if scope:
        if scope.startswith("team_"):
            q["teamId"] = scope
        else:
            q["slug"] = scope
    qs = urllib.parse.urlencode(q)
    base = f"{API_BASE}{path}"
    return f"{base}?{qs}" if qs else base


def parse_deployment_payload(payload: Any) -> dict[str, str]:
    """يستخرج معرّف النشر وحالته ورابطه من استجابة Vercel REST API."""
    if not isinstance(payload, dict):
        return {"id": "", "state": "UNKNOWN", "url": "", "sha": ""}
    dep = payload.get("deployment") if isinstance(payload.get("deployment"), dict) else payload
    dep_id = str(dep.get("id") or dep.get("uid") or "")
    state = str(dep.get("readyState") or dep.get("state") or "UNKNOWN").upper()
    raw_url = str(dep.get("url") or "")
    url = f"https://{raw_url}" if raw_url and not raw_url.startswith("http") else raw_url
    meta = dep.get("meta") if isinstance(dep.get("meta"), dict) else {}
    sha = str(meta.get("githubCommitSha") or "").strip().lower()
    return {"id": dep_id, "state": state, "url": url, "sha": sha}


def build_deploy_payload(
    *,
    sha: str,
    repo_id: str = DEFAULT_GITHUB_REPO_ID,
    branch: str = "main",
    project_id: str = "",
    project_name: str = DEFAULT_PROJECT_NAME,
) -> dict[str, Any]:
    """يبني جسم طلب إنشاء نشر إنتاجي متطابق مع `vercel.json` و`tools/vercelDeploy.mjs`."""
    clean_sha = sha.strip().lower()
    if not GIT_SHA_RE.match(clean_sha):
        raise ValueError(f"invalid-git-sha:{sha}")
    if not str(repo_id).strip():
        raise ValueError("missing-github-repo-id")
    payload: dict[str, Any] = {
        "name": project_name,
        "target": "production",
        "gitSource": {
            "type": "github",
            "repoId": str(repo_id).strip(),
            "ref": branch,
            "sha": clean_sha,
        },
        "projectSettings": {
            "framework": "nextjs",
            "buildCommand": "npm run build",
            "installCommand": "npm ci",
        },
    }
    if project_id.strip():
        payload["project"] = project_id.strip()
    return payload


def health_serves_sha(health: Any, expected_sha: str) -> tuple[bool, str]:
    """يتحقق أن `/api/health` سليم ويخدم الـ SHA المتوقع فعلياً."""
    failures, actual_short = dg.evaluate_live_health(health, expected_sha=expected_sha)
    if not failures:
        return True, f"serving:{actual_short}"
    return False, ",".join(failures)


def build_notification_message(
    *,
    status: str,
    stage: str,
    sha: str,
    deployment_id: str = "",
    url: str = dg.PROD_BASE,
    reason: str = "",
    at_utc: str = "",
) -> dict[str, Any]:
    """يبني حمولة إشعار موحّدة وخالية من الأسرار تصلح لـ Slack/Discord/Webhook وTelegram."""
    ts = at_utc or utc_now_iso()
    short_sha = sha[:8] if sha else "unknown"
    ok = status == "success"
    icon = "🟢" if ok else ("🟡" if status == "halted" else "🔴")
    headline = (
        f"{icon} Celasay Vercel Agent [{stage}]: {status.upper()} · sha={short_sha}"
    )
    lines = [headline, f"url: {url}", f"at: {ts}"]
    if deployment_id:
        lines.append(f"deployment: {deployment_id}")
    if reason:
        lines.append(f"reason: {reason[:240]}")
    text = "\n".join(lines)
    return {
        "text": text,          # متوافق مع Slack Incoming Webhooks
        "content": text,       # متوافق مع Discord Webhooks وsentinelNotify.mjs
        "status": status,
        "stage": stage,
        "sha": short_sha,
        "deployment_id": deployment_id,
        "url": url,
        "reason": reason[:240],
        "at": ts,
    }


def send_notifications(
    message: dict[str, Any],
    *,
    env: dict[str, str] | None = None,
    requester: RawRequester = http_exchange_once,
    policy: TimeoutPolicy | None = None,
    sleeper: Callable[[float], None] = time.sleep,
    clock: Callable[[], float] = time.monotonic,
) -> dict[str, Any]:
    """يرسل إشعارات اختيارية عبر Slack/Webhook و/أو Telegram مع حارس منع تسريب الأسرار."""
    src = env if env is not None else os.environ
    if not payload_is_secret_free(message):
        return {"ok": False, "action": "refused-secret-pattern", "channels": {}}

    notif_policy = policy or TimeoutPolicy(connect_sec=4.0, read_sec=8.0, mutation_connect_attempts=2)
    slack_url = (
        src.get("SLACK_WEBHOOK_URL", "").strip()
        or src.get("SENTINEL_WEBHOOK_URL", "").strip()
    )
    tg_token = src.get("TELEGRAM_BOT_TOKEN", "").strip()
    tg_chat_id = src.get("TELEGRAM_CHAT_ID", "").strip()

    channels: dict[str, Any] = {}
    any_configured = False
    all_ok = True

    if slack_url:
        any_configured = True
        try:
            clean_url = validate_https_endpoint(slack_url)
            ex = execute_with_retry(
                clean_url,
                method="POST",
                body=message,
                policy=notif_policy,
                raw_requester=requester,
                sleeper=sleeper,
                clock=clock,
            )
            ch_ok = 200 <= ex.status < 300
            channels["webhook"] = {"ok": ch_ok, "http_status": ex.status, "attempts": ex.attempts}
            if not ch_ok:
                all_ok = False
        except ValueError as err:
            channels["webhook"] = {"ok": False, "error": str(err)}
            all_ok = False

    if tg_token or tg_chat_id:
        any_configured = True
        if not (tg_token and tg_chat_id):
            channels["telegram"] = {"ok": False, "error": "missing-bot-token-or-chat-id"}
            all_ok = False
        else:
            # لا نطبع رابط Telegram أبداً لأنه يحمل توكن البوت في المسار
            tg_url = f"https://api.telegram.org/bot{tg_token}/sendMessage"
            ex = execute_with_retry(
                tg_url,
                method="POST",
                body={
                    "chat_id": tg_chat_id,
                    "text": message["text"],
                    "disable_web_page_preview": True,
                },
                policy=notif_policy,
                raw_requester=requester,
                sleeper=sleeper,
                clock=clock,
            )
            ch_ok = 200 <= ex.status < 300
            channels["telegram"] = {"ok": ch_ok, "http_status": ex.status, "attempts": ex.attempts}
            if not ch_ok:
                all_ok = False

    if not any_configured:
        return {"ok": True, "action": "skipped-no-channel-configured", "channels": {}}

    return {
        "ok": all_ok,
        "action": "sent" if all_ok else "failed",
        "channels": channels,
    }


class VercelDeploymentAgent:
    """وكيل نشر Vercel مخصّص لبنية celasay (Next.js 16 + TypeScript + Python gates)."""

    def __init__(
        self,
        *,
        env: dict[str, str] | None = None,
        requester: RawRequester = http_exchange_once,
        cmd_runner: Callable[..., dict[str, Any]] = dg.run_cmd,
        sleeper: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
        timeout_policy: TimeoutPolicy | None = None,
    ) -> None:
        self.env = dict(os.environ if env is None else env)
        self.requester = requester
        self.cmd_runner = cmd_runner
        self.sleeper = sleeper
        self.clock = clock
        self.timeout_policy = timeout_policy or TimeoutPolicy()

        self.token = self.env.get("VERCEL_TOKEN", "").strip()
        self.hook_url = self.env.get("VERCEL_DEPLOY_HOOK_URL", "").strip()
        raw_proj = self.env.get("VERCEL_PROJECT_ID", "").strip() or DEFAULT_PROJECT_ID
        raw_team = self.env.get("VERCEL_TEAM_ID", "").strip() or DEFAULT_TEAM_ID
        self.project_id = raw_proj if SCOPE_ID_RE.match(raw_proj) else DEFAULT_PROJECT_ID
        self.team_id = raw_team if SCOPE_ID_RE.match(raw_team) else ""
        self.health_url = self.env.get("CELASAY_HEALTH_URL", DEFAULT_HEALTH_URL).strip()

    def _auth_headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.token}"}

    def _request(
        self,
        url: str,
        *,
        method: str = "GET",
        headers: dict[str, str] | None = None,
        body: dict[str, Any] | None = None,
        deadline_monotonic: float | None = None,
    ) -> HttpExchangeResult:
        """يمرّر جميع طلبات الوكيل عبر محرك المهلات وإعادة المحاولة الواعي بالتماثل."""
        return execute_with_retry(
            url,
            method=method,
            headers=headers,
            body=body,
            policy=self.timeout_policy,
            deadline_monotonic=deadline_monotonic,
            raw_requester=self.requester,
            sleeper=self.sleeper,
            clock=self.clock,
        )

    def _sleep_bounded(self, seconds: float, deadline_monotonic: float) -> bool:
        """ينام دون تجاوز الميزانية الزمنية الإجمالية. يعيد False إن انتهت المهلة."""
        remaining = deadline_monotonic - self.clock()
        if remaining <= 0:
            return False
        step = min(max(0.0, seconds), remaining)
        if step > 0:
            self.sleeper(step)
        return self.clock() < deadline_monotonic

    def run_pre_checks(
        self,
        *,
        allow_dirty: bool = False,
        skip_tests: bool = False,
        run_vitest: bool = False,
    ) -> tuple[bool, dict[str, Any]]:
        """يشغّل فحوصات الجاهزية المحلية الخاصة بمشروع Next.js + حراس بايثون."""
        vpath = ROOT / "vercel.json"
        try:
            vcfg = json.loads(vpath.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as err:
            return False, {"reason": f"vercel-json-unreadable:{err}", "steps": []}

        cfg_errors = dg.evaluate_vercel_config(vcfg)
        if cfg_errors:
            return False, {"vercel_json_errors": cfg_errors, "steps": []}

        steps: list[list[str]] = []
        if not allow_dirty:
            steps.extend(
                [
                    ["git", "diff", "--quiet"],
                    ["git", "diff", "--cached", "--quiet"],
                ]
            )
        if not skip_tests:
            steps.extend(
                [
                    [sys.executable, "-m", "unittest", "discover", "-s", "tests", "-p", "test_*.py"],
                    [sys.executable, "tools/verify_real.py", "--static-only", "--no-write"],
                    ["node", "--test", "tests/readinessScore.test.mjs"],
                    ["node", "--test", "tests/precommit.test.mjs"],
                ]
            )
            if run_vitest:
                steps.extend(
                    [
                        ["npm", "run", "typecheck"],
                        ["npm", "test"],
                    ]
                )

        results = [self.cmd_runner(step, timeout=600) for step in steps]
        ok = all(r["ok"] for r in results)
        return ok, {
            "vercel_json": "ok",
            "allow_dirty": allow_dirty,
            "skip_tests": skip_tests,
            "run_vitest": run_vitest,
            "steps": results,
        }

    def resolve_project(self, *, deadline_monotonic: float | None = None) -> dict[str, Any]:
        """يحلّ المشروع من Vercel REST API لاستخراج repoId المرتبط بـ GitHub (مع Retry للقراءة)."""
        url = build_vercel_url(
            f"/v9/projects/{urllib.parse.quote(self.project_id)}",
            team_scope=self.team_id,
        )
        ex = self._request(url, headers=self._auth_headers(), deadline_monotonic=deadline_monotonic)
        if ex.status != 200 or not isinstance(ex.body, dict):
            reason = (
                f"project-network-{ex.phase}"
                if ex.status == 0
                else f"project-http-{ex.status}"
            )
            return {
                "ok": False,
                "reason": reason,
                "repo_id": "",
                "project_id": "",
                "attempts": ex.attempts,
            }
        link = ex.body.get("link") if isinstance(ex.body.get("link"), dict) else {}
        provider = str(link.get("type") or "")
        repo_id = str(link.get("repoId") or "")
        if not repo_id:
            return {
                "ok": False,
                "reason": "project-without-git-link",
                "repo_id": "",
                "project_id": "",
                "attempts": ex.attempts,
            }
        if provider and provider != "github":
            return {
                "ok": False,
                "reason": f"unsupported-git-provider:{provider}",
                "repo_id": "",
                "project_id": "",
                "attempts": ex.attempts,
            }
        return {
            "ok": True,
            "reason": "resolved",
            "project_id": str(ex.body.get("id") or self.project_id),
            "project_name": str(ex.body.get("name") or DEFAULT_PROJECT_NAME),
            "repo_id": repo_id,
            "attempts": ex.attempts,
        }

    def check_live_status(self, *, expected_sha: str = "") -> tuple[int, str, dict[str, Any]]:
        """يفحص حالة الإنتاج الحية وآخر نشر في Vercel (إن توفر توكن) دون أي كتابة."""
        sep = "&" if "?" in self.health_url else "?"
        h_ex = self._request(f"{self.health_url}{sep}cb={int(self.clock() * 1000)}")
        health_ok = False
        health_detail = f"http-{h_ex.status}" if h_ex.status else f"network-{h_ex.phase}"
        live_sha = ""
        if h_ex.status == 200 and isinstance(h_ex.body, dict):
            live_sha = str(h_ex.body.get("commitSha") or "")[:8]
            target_sha = expected_sha or str(h_ex.body.get("commitSha") or "")
            if target_sha:
                health_ok, health_detail = health_serves_sha(h_ex.body, target_sha)
            else:
                health_ok = bool(h_ex.body.get("ok") is True and h_ex.body.get("status") == "healthy")
                health_detail = "healthy-no-sha" if health_ok else "unhealthy"

        vercel_latest: dict[str, Any] = {"checked": False, "reason": "no-token"}
        if self.token:
            dep_url = build_vercel_url(
                "/v6/deployments",
                team_scope=self.team_id,
                params={"projectId": self.project_id, "target": "production", "limit": "1"},
            )
            d_ex = self._request(dep_url, headers=self._auth_headers())
            if d_ex.status == 200 and isinstance(d_ex.body, dict):
                deps = d_ex.body.get("deployments")
                if isinstance(deps, list) and deps:
                    parsed = parse_deployment_payload(deps[0])
                    vercel_latest = {"checked": True, "attempts": d_ex.attempts, **parsed}
                else:
                    vercel_latest = {"checked": True, "attempts": d_ex.attempts, "state": "NONE"}
            else:
                vercel_latest = {
                    "checked": False,
                    "attempts": d_ex.attempts,
                    "reason": f"vercel-http-{d_ex.status}" if d_ex.status else f"vercel-network-{d_ex.phase}",
                }

        verdict = "GO" if health_ok else "FAIL"
        return (
            EXIT_OK if health_ok else EXIT_FAIL,
            verdict,
            {
                "health_url": self.health_url,
                "health_http": h_ex.status,
                "health_attempts": h_ex.attempts,
                "health_ok": health_ok,
                "health_detail": health_detail,
                "live_sha": live_sha,
                "expected_sha": expected_sha[:8] if expected_sha else "",
                "halted": is_deploy_halted(self.env),
                "vercel_latest": vercel_latest,
            },
        )

    def plan(
        self,
        *,
        sha: str,
        branch: str = "main",
        allow_dirty: bool = False,
        skip_tests: bool = False,
        run_vitest: bool = False,
    ) -> tuple[int, str, dict[str, Any]]:
        """وضع المحاكاة الآمن (Plan / Dry-Run): يختبر البوابات ويبني الخطة بلا أي طلب نشر."""
        clean_sha = sha.strip().lower()
        if not GIT_SHA_RE.match(clean_sha):
            return EXIT_FAIL, "FAIL", {"reason": "invalid-sha"}

        halted = is_deploy_halted(self.env)
        pre_ok, pre_data = self.run_pre_checks(
            allow_dirty=allow_dirty,
            skip_tests=skip_tests,
            run_vitest=run_vitest,
        )

        auth_mode = (
            "vercel-rest-token"
            if self.token
            else ("vercel-deploy-hook" if self.hook_url else "none-honest-noop")
        )
        hook_valid = True
        hook_reason = "not-configured"
        if self.hook_url:
            hook_valid, hook_reason = validate_deploy_hook_url(self.hook_url)

        planned_payload = build_deploy_payload(
            sha=clean_sha,
            repo_id=DEFAULT_GITHUB_REPO_ID,
            branch=branch,
            project_id=self.project_id,
        )

        notify_channels = []
        if self.env.get("SLACK_WEBHOOK_URL", "").strip() or self.env.get("SENTINEL_WEBHOOK_URL", "").strip():
            notify_channels.append("webhook")
        if self.env.get("TELEGRAM_BOT_TOKEN", "").strip() and self.env.get("TELEGRAM_CHAT_ID", "").strip():
            notify_channels.append("telegram")

        data = {
            "mode": "plan",
            "mutation_performed": False,
            "halted": halted,
            "branch": branch,
            "target_sha": clean_sha[:8],
            "auth_mode": auth_mode,
            "deploy_hook_validation": hook_reason,
            "timeout_policy": {
                "connect_sec": self.timeout_policy.connect_sec,
                "read_sec": self.timeout_policy.read_sec,
                "read_max_attempts": self.timeout_policy.read_max_attempts,
                "mutation_connect_attempts": self.timeout_policy.mutation_connect_attempts,
            },
            "api_endpoint": build_vercel_url(
                "/v13/deployments",
                team_scope=self.team_id,
                params={"forceNew": "1"},
            ),
            "planned_body": planned_payload,
            "notification_channels_configured": notify_channels,
            "pre_checks": pre_data,
        }

        if not pre_ok:
            return EXIT_FAIL, "FAIL", {**data, "reason": "pre-checks-failed"}
        if self.hook_url and not self.token and not hook_valid:
            return EXIT_FAIL, "FAIL", {**data, "reason": hook_reason}
        if halted:
            return EXIT_HALT_OR_TIMEOUT, "HALTED", {**data, "reason": "operator-halt-enabled"}
        return EXIT_OK, "PLAN_READY", data

    def deploy(
        self,
        *,
        sha: str,
        branch: str = "main",
        allow_dirty: bool = False,
        skip_tests: bool = False,
        run_vitest: bool = False,
        require_main_branch: bool = True,
        deadline_sec: float = 900.0,
        poll_sec: float = 15.0,
        notify: bool = False,
    ) -> tuple[int, str, dict[str, Any]]:
        """وضع النشر الفعلي مع ميزانية زمنية شاملة وحماية مفتاح الإيقاف ومراقبة `/api/health`."""
        clean_sha = sha.strip().lower()
        if not GIT_SHA_RE.match(clean_sha):
            return EXIT_FAIL, "FAIL", {"reason": "invalid-sha"}
        if deadline_sec <= 0 or poll_sec <= 0:
            return EXIT_FAIL, "FAIL", {"reason": "invalid-deadline-or-poll-interval"}

        if require_main_branch and branch != "main":
            return (
                EXIT_FAIL,
                "FAIL",
                {
                    "reason": f"refused-non-main-branch:{branch}",
                    "hint": "Production deploys are restricted to branch 'main'.",
                },
            )

        if is_deploy_halted(self.env):
            res_data = {"reason": "operator-halt", "halted": True, "sha": clean_sha[:8]}
            if notify:
                res_data["notification"] = send_notifications(
                    build_notification_message(
                        status="halted",
                        stage="deploy",
                        sha=clean_sha,
                        reason="VERCEL_DEPLOY_HALTED is active",
                    ),
                    env=self.env,
                    requester=self.requester,
                    sleeper=self.sleeper,
                    clock=self.clock,
                )
            return EXIT_HALT_OR_TIMEOUT, "HALTED", res_data

        pre_ok, pre_data = self.run_pre_checks(
            allow_dirty=allow_dirty,
            skip_tests=skip_tests,
            run_vitest=run_vitest,
        )
        if not pre_ok:
            return EXIT_FAIL, "FAIL", {"reason": "pre-checks-failed", "pre_checks": pre_data}

        if not self.token and not self.hook_url:
            return (
                EXIT_OK,
                "SKIPPED_NO_CREDENTIALS",
                {
                    "reason": "no-token-and-no-deploy-hook",
                    "deployed": False,
                    "note": "Honest no-op: set VERCEL_TOKEN or VERCEL_DEPLOY_HOOK_URL to deploy.",
                },
            )

        # تثبيت الموعد النهائي الشامل لعملية النشر الشبكية بالكامل منذ هذه اللحظة
        overall_deadline = self.clock() + deadline_sec

        # فحص مسبق: إن كان الإنتاج يخدم نفس الـ SHA بالفعل فلا نحرق حصة Vercel اليومية
        sep = "&" if "?" in self.health_url else "?"
        h_ex = self._request(
            f"{self.health_url}{sep}cb={int(self.clock() * 1000)}",
            deadline_monotonic=overall_deadline,
        )
        if h_ex.status == 200 and isinstance(h_ex.body, dict):
            already_ok, _ = health_serves_sha(h_ex.body, clean_sha)
            if already_ok:
                return (
                    EXIT_OK,
                    "ALREADY_SERVING",
                    {"reason": "already-serving", "deployed": True, "sha": clean_sha[:8]},
                )

        if self.token:
            code, verdict, result = self._deploy_via_rest(
                sha=clean_sha,
                branch=branch,
                deadline_monotonic=overall_deadline,
                poll_sec=poll_sec,
            )
            if (
                code != EXIT_OK
                and self.hook_url
                and result.get("reason", "").startswith("project-")
                and self.clock() < overall_deadline
            ):
                # تراجع آمن إلى Deploy Hook إذا كان التوكن لا يرى المشروع (نفس سلوك vercelDeploy.mjs)
                code, verdict, hook_res = self._deploy_via_hook(
                    sha=clean_sha,
                    branch=branch,
                    deadline_monotonic=overall_deadline,
                    poll_sec=poll_sec,
                )
                hook_res["fallback_cause"] = result.get("reason")
                result = hook_res
        else:
            code, verdict, result = self._deploy_via_hook(
                sha=clean_sha,
                branch=branch,
                deadline_monotonic=overall_deadline,
                poll_sec=poll_sec,
            )

        if notify:
            notif_status = "success" if code == EXIT_OK else "fail"
            notif = send_notifications(
                build_notification_message(
                    status=notif_status,
                    stage="deploy",
                    sha=clean_sha,
                    deployment_id=str(result.get("deployment_id") or ""),
                    url=str(result.get("deployment_url") or dg.PROD_BASE),
                    reason=str(result.get("reason") or verdict),
                ),
                env=self.env,
                requester=self.requester,
                sleeper=self.sleeper,
                clock=self.clock,
            )
            result["notification"] = notif

        return code, verdict, result

    def _wait_for_health_convergence(
        self,
        *,
        sha: str,
        deadline_monotonic: float,
        poll_sec: float,
        max_checks: int | None = None,
    ) -> tuple[bool, str, int]:
        """
        ينتظر تقارب حافة CDN لخدمة الـ SHA الجديد على `/api/health` ضمن الميزانية المتبقية.
        يعالج فجوة الانتشار الواقعية بعد وصول البناء إلى `READY` (حيث قد يعيد أول طلب SHA قديماً).
        """
        sep = "&" if "?" in self.health_url else "?"
        checks = 0
        last_detail = "health-not-checked"

        while True:
            if self.clock() >= deadline_monotonic:
                return False, last_detail, checks
            checks += 1
            h_ex = self._request(
                f"{self.health_url}{sep}cb={int(self.clock() * 1000)}",
                deadline_monotonic=deadline_monotonic,
            )
            if h_ex.status == 200 and isinstance(h_ex.body, dict):
                ok, detail = health_serves_sha(h_ex.body, sha)
                if ok:
                    return True, detail, checks
                last_detail = detail
            else:
                last_detail = (
                    f"health-http-{h_ex.status}"
                    if h_ex.status
                    else f"health-network-{h_ex.phase}"
                )

            if max_checks is not None and checks >= max_checks:
                return False, last_detail, checks

            if not self._sleep_bounded(min(poll_sec, 5.0), deadline_monotonic):
                return False, last_detail, checks

    def _deploy_via_rest(
        self,
        *,
        sha: str,
        branch: str,
        deadline_monotonic: float,
        poll_sec: float,
    ) -> tuple[int, str, dict[str, Any]]:
        proj = self.resolve_project(deadline_monotonic=deadline_monotonic)
        if not proj["ok"]:
            return EXIT_FAIL, "FAIL", {"reason": proj["reason"], "deployed": False}

        create_url = build_vercel_url(
            "/v13/deployments",
            team_scope=self.team_id,
            params={"forceNew": "1"},
        )
        payload = build_deploy_payload(
            sha=sha,
            repo_id=proj["repo_id"],
            branch=branch,
            project_id=proj["project_id"],
            project_name=proj.get("project_name", DEFAULT_PROJECT_NAME),
        )
        # طلب POST مغيّر للحالة: يُعاد فقط إذا فشل الاتصال قبل إرسال أي بايت (connect-failed)
        c_ex = self._request(
            create_url,
            method="POST",
            headers=self._auth_headers(),
            body=payload,
            deadline_monotonic=deadline_monotonic,
        )
        if c_ex.status < 200 or c_ex.status >= 300:
            reason = (
                f"create-network-{c_ex.phase}"
                if c_ex.status == 0
                else f"create-http-{c_ex.status}"
            )
            return (
                EXIT_FAIL,
                "FAIL",
                {
                    "reason": reason,
                    "deployed": False,
                    "create_attempts": c_ex.attempts,
                },
            )

        dep = parse_deployment_payload(c_ex.body)
        if not dep["id"]:
            return EXIT_FAIL, "FAIL", {"reason": "missing-deployment-id", "deployed": False}

        poll_url = build_vercel_url(
            f"/v13/deployments/{urllib.parse.quote(dep['id'])}",
            team_scope=self.team_id,
        )
        polls = 0
        transient_poll_errors = 0

        while True:
            state = dep["state"]
            if state in TERMINAL_STATES:
                if state != "READY":
                    return (
                        EXIT_FAIL,
                        "FAIL",
                        {
                            "reason": f"build-{state.lower()}",
                            "deployed": False,
                            "deployment_id": dep["id"],
                            "deployment_url": dep["url"],
                            "polls": polls,
                        },
                    )
                # بعد READY نمنح حافة الإنتاج حتى 3 محاولات متقاربة داخل المهلة لتحديث الـ Alias
                ok, detail, health_checks = self._wait_for_health_convergence(
                    sha=sha,
                    deadline_monotonic=deadline_monotonic,
                    poll_sec=poll_sec,
                    max_checks=3,
                )
                if ok:
                    return (
                        EXIT_OK,
                        "SERVING",
                        {
                            "reason": "serving",
                            "deployed": True,
                            "sha": sha[:8],
                            "deployment_id": dep["id"],
                            "deployment_url": dep["url"],
                            "health": detail,
                            "polls": polls,
                            "health_checks": health_checks,
                            "transient_poll_errors": transient_poll_errors,
                        },
                    )
                verdict = (
                    "HEALTH_UNREACHABLE"
                    if detail.startswith(("health-http-", "health-network-"))
                    else "HEALTH_MISMATCH"
                )
                return (
                    EXIT_HALT_OR_TIMEOUT,
                    verdict,
                    {
                        "reason": detail,
                        "deployed": False,
                        "deployment_id": dep["id"],
                        "deployment_url": dep["url"],
                        "polls": polls,
                        "health_checks": health_checks,
                    },
                )

            if not self._sleep_bounded(poll_sec, deadline_monotonic):
                return (
                    EXIT_HALT_OR_TIMEOUT,
                    "DEADLINE_EXCEEDED",
                    {
                        "reason": "deadline",
                        "deployed": False,
                        "last_state": state,
                        "deployment_id": dep["id"],
                        "polls": polls,
                        "transient_poll_errors": transient_poll_errors,
                    },
                )

            polls += 1
            p_ex = self._request(
                poll_url,
                headers=self._auth_headers(),
                deadline_monotonic=deadline_monotonic,
            )
            if p_ex.status == 200:
                dep = parse_deployment_payload(p_ex.body)
            elif p_ex.status in (401, 403, 404):
                # فشل دائم غير قابل للتعافي أثناء الاستطلاع (إلغاء صلاحية التوكن أو حذف النشر)
                return (
                    EXIT_FAIL,
                    "FAIL",
                    {
                        "reason": f"poll-auth-or-not-found-{p_ex.status}",
                        "deployed": False,
                        "deployment_id": dep["id"],
                        "polls": polls,
                    },
                )
            else:
                # أخطاء عابرة استنفدت محاولات القراءة القصيرة (مثل انقطاع مؤقت أو 429):
                # نواصل الاستطلاع طالما لم تنتهِ المهلة الشاملة (deadline_monotonic) مع احترام Retry-After إن وجد.
                transient_poll_errors += 1
                ra_delay = parse_retry_after(
                    p_ex.headers.get("retry-after"),
                    max_sec=self.timeout_policy.max_retry_after_sec,
                )
                if ra_delay and ra_delay > poll_sec:
                    if not self._sleep_bounded(ra_delay - poll_sec, deadline_monotonic):
                        return (
                            EXIT_HALT_OR_TIMEOUT,
                            "DEADLINE_EXCEEDED",
                            {
                                "reason": "deadline-during-rate-limit",
                                "deployed": False,
                                "last_state": state,
                                "deployment_id": dep["id"],
                                "polls": polls,
                                "transient_poll_errors": transient_poll_errors,
                            },
                        )

    def _deploy_via_hook(
        self,
        *,
        sha: str,
        branch: str,
        deadline_monotonic: float,
        poll_sec: float,
    ) -> tuple[int, str, dict[str, Any]]:
        valid, reason = validate_deploy_hook_url(self.hook_url)
        if not valid:
            return EXIT_FAIL, "FAIL", {"reason": reason, "deployed": False}

        # POST للـ Deploy Hook: لا يُعاد إلا عند فشل الاتصال قبل إرسال الطلب
        h_ex = self._request(
            self.hook_url,
            method="POST",
            body={"ref": branch},
            deadline_monotonic=deadline_monotonic,
        )
        if h_ex.status < 200 or h_ex.status >= 300:
            err_reason = (
                f"deploy-hook-network-{h_ex.phase}"
                if h_ex.status == 0
                else f"deploy-hook-http-{h_ex.status}"
            )
            return (
                EXIT_FAIL,
                "FAIL",
                {
                    "reason": err_reason,
                    "deployed": False,
                    "hook_attempts": h_ex.attempts,
                },
            )

        job_id = ""
        if isinstance(h_ex.body, dict) and isinstance(h_ex.body.get("job"), dict):
            job_id = str(h_ex.body["job"].get("id") or "")

        sep = "&" if "?" in self.health_url else "?"
        while self._sleep_bounded(poll_sec, deadline_monotonic):
            c_ex = self._request(
                f"{self.health_url}{sep}cb={int(self.clock() * 1000)}",
                deadline_monotonic=deadline_monotonic,
            )
            if c_ex.status == 200 and isinstance(c_ex.body, dict):
                ok, detail = health_serves_sha(c_ex.body, sha)
                if ok:
                    return (
                        EXIT_OK,
                        "SERVING",
                        {
                            "reason": "serving-via-hook",
                            "deployed": True,
                            "sha": sha[:8],
                            "deployment_id": job_id,
                            "health": detail,
                        },
                    )
        return (
            EXIT_HALT_OR_TIMEOUT,
            "HOOK_TIMEOUT",
            {"reason": "deploy-hook-no-sha", "deployed": False, "deployment_id": job_id},
        )


def write_github_output(
    *,
    code: int,
    verdict: str,
    data: dict[str, Any],
    github_output_path: str = "",
) -> None:
    """يصدّر مخرجات منظّمة إلى `$GITHUB_OUTPUT` لتمكين خطوات GitHub Actions اللاحقة."""
    if not github_output_path:
        return
    reason = str(data.get("reason") or verdict.lower()).replace("\n", " ").replace("\r", " ")
    deployed = bool(code == EXIT_OK and data.get("deployed") is True)
    lines = [
        f"agent_verdict={verdict}",
        f"agent_reason={reason}",
        f"agent_deployed={'true' if deployed else 'false'}",
    ]
    dep_id = str(data.get("deployment_id") or "").strip()
    if dep_id:
        lines.append(f"agent_deployment_id={dep_id}")
    dest = Path(github_output_path)
    dest.parent.mkdir(parents=True, exist_ok=True)
    with dest.open("a", encoding="utf-8") as fh:
        fh.write("\n".join(lines) + "\n")


def emit_report(stage: str, verdict: str, data: dict[str, Any], out_path: str = "") -> None:
    payload = {
        "tool": "tools/vercel_deploy_agent.py",
        "stage": stage,
        "verdict": verdict,
        "at_utc": utc_now_iso(),
        "data": data,
    }
    text = json.dumps(payload, ensure_ascii=False, indent=2)
    if not payload_is_secret_free(text):
        raise RuntimeError("refusing-to-emit-report-matching-secret-pattern")
    if out_path:
        dest = Path(out_path)
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(text + "\n", encoding="utf-8")
    print(text)


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(
        description="Deterministic, secret-safe Python Vercel Deployment Agent for celasay"
    )
    sub = ap.add_subparsers(dest="cmd", required=True)

    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--sha", default="", help="Git commit SHA المستهدف (افتراضياً: HEAD)")
    common.add_argument("--out", default="", help="مسار اختياري لحفظ مخرج JSON")
    common.add_argument(
        "--connect-timeout-sec",
        type=float,
        default=DEFAULT_CONNECT_TIMEOUT_SEC,
        help="مهلة تأسيس اتصال TCP/TLS بالثواني (افتراضياً: 5s)",
    )
    common.add_argument(
        "--read-timeout-sec",
        type=float,
        default=DEFAULT_READ_TIMEOUT_SEC,
        help="مهلة قراءة استجابة HTTP بالثواني (افتراضياً: 15s)",
    )
    common.add_argument(
        "--read-retries",
        type=int,
        default=DEFAULT_READ_MAX_ATTEMPTS,
        help="إجمالي محاولات طلبات القراءة (GET/HEAD) شاملة الأولى (افتراضياً: 3)",
    )

    p_plan = sub.add_parser("plan", parents=[common], help="معاينة آمنة شاملة بدون أي طلب نشر")
    p_plan.add_argument("--branch", default="", help="الفرع المستهدف (افتراضياً: الفرع الحالي أو main)")
    p_plan.add_argument("--allow-dirty", action="store_true", help="السماح بتعديلات محلية غير ملتزمة")
    p_plan.add_argument("--skip-tests", action="store_true", help="تخطي اختبارات البوابة المحلية السريعة")
    p_plan.add_argument("--run-vitest", action="store_true", help="إضافة typecheck + vitest إلى فحوصات ما قبل النشر")

    p_dep = sub.add_parser("deploy", parents=[common], help="تنفيذ نشر إنتاجي فعلي ومراقبة /api/health")
    p_dep.add_argument("--branch", default="main", help="فرع النشر (الإنتاج يقبل main فقط افتراضياً)")
    p_dep.add_argument("--allow-dirty", action="store_true", help="تجاوز فحص نظافة شجرة Git")
    p_dep.add_argument("--skip-tests", action="store_true", help="تخطي الاختبارات المحلية السريعة")
    p_dep.add_argument("--run-vitest", action="store_true", help="تشغيل typecheck + vitest قبل الرفع")
    p_dep.add_argument("--allow-non-main", action="store_true", help="السماح الصريح بفرع غير main (للاختبار)")
    p_dep.add_argument("--deadline-sec", type=float, default=900.0, help="المهلة القصوى الشاملة للنشر بالثواني")
    p_dep.add_argument("--poll-sec", type=float, default=15.0, help="الفاصل الزمني بين فحوصات البناء بالثواني")
    p_dep.add_argument("--notify", action="store_true", help="إرسال إشعار فوري عبر Slack/Telegram إن هُيّئت")

    sub.add_parser("status", parents=[common], help="فحص قراءة فقط لحالة /api/health وآخر نشر Vercel")
    return ap


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        policy = TimeoutPolicy(
            connect_sec=float(args.connect_timeout_sec),
            read_sec=float(args.read_timeout_sec),
            read_max_attempts=int(args.read_retries),
        )
    except ValueError as err:
        emit_report(args.cmd, "FAIL", {"reason": str(err)}, args.out)
        return EXIT_FAIL

    agent = VercelDeploymentAgent(timeout_policy=policy)
    sha = args.sha.strip() or resolve_git_head_sha()

    gh_out = os.environ.get("GITHUB_OUTPUT", "").strip()

    if args.cmd == "status":
        code, verdict, data = agent.check_live_status(expected_sha=args.sha.strip())
        emit_report("status", verdict, data, args.out)
        write_github_output(code=code, verdict=verdict, data=data, github_output_path=gh_out)
        return code

    if args.cmd == "plan":
        branch = args.branch.strip() or resolve_git_branch() or "main"
        code, verdict, data = agent.plan(
            sha=sha,
            branch=branch,
            allow_dirty=bool(args.allow_dirty),
            skip_tests=bool(args.skip_tests),
            run_vitest=bool(args.run_vitest),
        )
        emit_report("plan", verdict, data, args.out)
        write_github_output(code=code, verdict=verdict, data=data, github_output_path=gh_out)
        return code

    code, verdict, data = agent.deploy(
        sha=sha,
        branch=args.branch.strip() or "main",
        allow_dirty=bool(args.allow_dirty),
        skip_tests=bool(args.skip_tests),
        run_vitest=bool(args.run_vitest),
        require_main_branch=not bool(args.allow_non_main),
        deadline_sec=float(args.deadline_sec),
        poll_sec=float(args.poll_sec),
        notify=bool(args.notify),
    )
    emit_report("deploy", verdict, data, args.out)
    write_github_output(code=code, verdict=verdict, data=data, github_output_path=gh_out)
    return code


if __name__ == "__main__":
    sys.exit(main())
