#!/usr/bin/env bash
# أدوات النظام المطلوبة في بيئة التطوير (Debian 12 bookworm):
# PowerShell 7 (pwsh)، zsh، sqlite3، ffmpeg، مع jq و ripgrep كأدوات مساندة.
# يُستدعى من .devcontainer/devcontainer.json عبر postCreateCommand،
# وهو آمن لإعادة التشغيل (idempotent) ولا يكتب أي أسرار.
set -euo pipefail

SUDO=()
if [ "$(id -u)" -ne 0 ]; then
  SUDO=(sudo)
fi

export DEBIAN_FRONTEND=noninteractive
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "==> تحديث فهرس حزم Debian"
"${SUDO[@]}" apt-get update

echo "==> تثبيت zsh و sqlite3 و ffmpeg والأدوات المساندة"
"${SUDO[@]}" apt-get install -y --no-install-recommends \
  zsh sqlite3 ffmpeg ca-certificates curl gnupg jq ripgrep

if [[ -f "$REPO_ROOT/tools/build-zsh.sh" ]]; then
  echo "==> بناء zsh من مصدر Apple (معزول، SHA-256، make check)"
  if bash "$REPO_ROOT/tools/build-zsh.sh" 2>&1 | tail -20; then
    echo "==> بناء zsh-apple ناجح — المسار: $REPO_ROOT/build/tools/zsh-apple-118/bin/zsh"
  else
    echo "تحذير: فشل بناء zsh-apple — سيُستخدم zsh من apt مع إثبات provenance محدود" >&2
  fi
else
  echo "تحذير: tools/build-zsh.sh غير موجود — تخطي بناء zsh-apple" >&2
fi

if ! command -v pwsh >/dev/null 2>&1; then
  echo "==> إضافة مستودع Microsoft وتثبيت PowerShell 7"
  deb="$(mktemp /tmp/packages-microsoft-prod.XXXXXX.deb)"
  trap 'rm -f "$deb"' EXIT
  curl -fsSL https://packages.microsoft.com/config/debian/12/packages-microsoft-prod.deb -o "$deb"
  "${SUDO[@]}" dpkg -i "$deb"
  "${SUDO[@]}" apt-get update
  "${SUDO[@]}" apt-get install -y --no-install-recommends powershell
fi

echo "==> التحقق من تثبيت الأدوات"
# zsh قد يكون من البناء المعزول في build/tools/zsh-apple-118/bin/zsh — نتحقق من كليهما
for tool in zsh sqlite3 ffmpeg jq rg; do
  found=""
  if [[ "$tool" == "zsh" && -x "$REPO_ROOT/build/tools/zsh-apple-118/bin/zsh" ]]; then
    found="$REPO_ROOT/build/tools/zsh-apple-118/bin/zsh"
    printf '%-10s %s (apple-build: %s)\n' "$tool" "$("$found" --version 2>&1 | head -1)" "$found"
  elif command -v "$tool" >/dev/null 2>&1; then
    printf '%-10s %s\n' "$tool" "$("$tool" --version 2>&1 | head -1)"
  else
    echo "أداة غير مثبّتة: $tool" >&2
    exit 1
  fi
done
# pwsh يُحسم عبر provenance فقط: Microsoft بعد التحقق من التوقيع أو بناء من المصدر عبر .NET
# npm ليس runtime — إن لم يكن هناك إصدار رسمي يبقى missing بصدق
if command -v pwsh >/dev/null 2>&1; then
  # التحقق من provenance: هل هو Microsoft؟
  if python3 -c "import shutil, pathlib, sys; p=shutil.which('pwsh'); print(p)" | grep -qiE 'microsoft|/opt/microsoft'; then
    printf '%-10s %s\n' "pwsh" "$(pwsh --version 2>&1 | head -1)"
  else
    echo "pwsh موجود لكن دون provenance Microsoft — يُسجّل missing بصدق (npm ليس بديلاً)" >&2
    printf '%-10s %s (unverified — honest missing)\n' "pwsh" "$(pwsh --version 2>&1 | head -1 || echo 'unknown')"
  fi
else
  echo "pwsh (Microsoft) غير مثبّت — يُسجّل missing بصدق (لا npm بديلاً)" >&2
fi

# لا نكتفي بفحص --version: نتحقق من تنفيذ حقيقي لكل أداة في مجلد مؤقت.
# selftest returns nonzero for a broken executable; missing honest لا يُخفى
if command -v python3 >/dev/null 2>&1; then
  set +e
  python3 "$REPO_ROOT/tools/system_tools.py" selftest --write >/dev/null
  st=$?
  set -e
  if [[ $st -eq 0 ]]; then
    # honest missing (pwsh دون Microsoft) لا يُعد فشلاً هنا — البوابة الحقيقية هي broken فقط
    summary=$(python3 -c "import json; d=json.load(open('docs/evidence/system-runtime.json')); s=d['summary']; print(f\"{s['passed']} passed, {s['missing']} missing, {s['broken']} broken\")")
    echo "==> مختبر التنفيذ الحقيقي: $summary (انظر docs/evidence/system-runtime.json)"
    if [[ -f "$REPO_ROOT/docs/evidence/zsh-apple-build.json" ]]; then
      echo "==> دليل zsh-apple: $(python3 -c "import json; d=json.load(open('docs/evidence/zsh-apple-build.json')); print(d['observedVersion'], '→', d['binaryPath'])")"
    fi
  else
    echo "فشل selftest: broken executable" >&2
    python3 "$REPO_ROOT/tools/system_tools.py" selftest 2>&1 | tail -30 >&2
    exit 1
  fi
else
  echo "python3 غير مثبّت؛ لا يمكن تشغيل مختبر التحقق الحقيقي" >&2
  exit 1
fi
