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
for tool in pwsh zsh sqlite3 ffmpeg jq rg; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "أداة غير مثبّتة: $tool" >&2
    exit 1
  fi
  printf '%-10s %s\n' "$tool" "$("$tool" --version 2>&1 | head -1)"
done

# لا نكتفي بفحص --version: نتحقق من تنفيذ حقيقي لكل أداة في مجلد مؤقت.
# selftest returns nonzero for a broken executable; missing tools were already
# rejected by the loop above, so this is a real provisioning gate, not a mock.
if command -v python3 >/dev/null 2>&1; then
  python3 "$REPO_ROOT/tools/system_tools.py" selftest >/dev/null
  echo "==> جميع الأدوات الستة passed في مختبر تنفيذ حقيقي"
else
  echo "python3 غير مثبّت؛ لا يمكن تشغيل مختبر التحقق الحقيقي" >&2
  exit 1
fi
