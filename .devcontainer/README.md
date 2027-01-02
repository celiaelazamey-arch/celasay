# أدوات النظام في بيئة التطوير

تُجهَّز بيئة التطوير (`devcontainer.json`) تلقائياً بأدوات لينكس التالية إلى جانب Node 24 و GitHub CLI:

| الأداة | الغرض |
| --- | --- |
| `pwsh` (PowerShell 7) | أوامر PowerShell عبر المنصات |
| `zsh` | صدفة تفاعلية إضافية (يبقى `bash` الافتراضي) |
| `sqlite3` | استعلام وإدارة قواعد SQLite محلياً |
| `ffmpeg` | معالجة الصوت والفيديو |
| `jq` · `rg` | معالجة JSON والبحث السريع في الملفات |

## آلية التثبيت

- feature `ghcr.io/devcontainers/features/common-utils:2` توفّر `sudo` للمستخدم غير الجذري.
- `postCreateCommand` يستدعي `npm ci && bash .devcontainer/install-tools.sh`.
- السكربت [`install-tools.sh`](./install-tools.sh) يثبّت حزم Debian عبر `apt-get`، ثم يضيف مستودع Microsoft لتثبيت PowerShell 7، ويتحقق من إصدارات جميع الأدوات في النهاية.
- السكربت قابل لإعادة التشغيل ولا يحتوي على أي أسرار؛ ويمنع انحرافه اختبارٌ في `tests/repoConsistency.test.ts`.

## الاستخدام الفعلي من النظام

الطبقة التنفيذية [`../tools/system_tools.py`](../tools/system_tools.py) تتحقق من النسخ الحقيقية على `PATH` وتستدعيها مباشرة بلا محاكاة:

```bash
npm run tools:probe                       # الفحص الحي للإصدارات والتوفر
npm run tools:sqlite -- db.sqlite "SELECT 1;"
npm run tools:media -- clip.mp4           # فحص مسارات الوسائط بـ ffmpeg
python3 tools/system_tools.py media-thumb clip.mp4 frame.png
```

أي أداة غير مثبّتة تُبلَّغ عنها `missing` ولا تُستبدل ببديل وهمي.

## التثبيت اليدوي خارج الحاوية

على Debian 12 / Ubuntu يمكن تشغيل السكربت مباشرة بصلاحيات `sudo`:

```bash
bash .devcontainer/install-tools.sh
```

يتطلب ذلك اتصالاً بالإنترنت للوصول إلى `deb.debian.org` و `packages.microsoft.com`.
في بيئة المعاينة المقيّدة شبكياً لا يتوفر هذان النطاقان؛ لذا ثُبّت هناك `ffmpeg` و`sqlite3` الحقيقيان من مصادر متاحة (`imageio-ffmpeg` من PyPI وبناء amalgamation الرسمي لـ SQLite)، بينما يبقى `zsh` و`PowerShell` مُعلَنَين للتثبيت في Codespaces أو أي بيئة تتيح الوصول الكامل.
