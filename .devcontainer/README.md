# أدوات النظام في بيئة التطوير

تُجهَّز بيئة التطوير (`devcontainer.json`) تلقائياً بأدوات لينكس التالية إلى جانب Node 24 و GitHub CLI:

| الأداة | الغرض |
| --- | --- |
| `pwsh` (PowerShell 7) | تنفيذ سكربتات PowerShell عبر المنصات |
| `zsh` | صدفة تفاعلية إضافية (يبقى `bash` الافتراضي) |
| `sqlite3` | استعلام وإدارة قواعد SQLite محلياً |
| `ffmpeg` | معالجة الصوت والفيديو واستخراج إطارات حقيقية |
| `jq` · `rg` | تحويل JSON والبحث السريع في الملفات |

## آلية التثبيت

- feature `ghcr.io/devcontainers/features/common-utils:2` توفّر `sudo` للمستخدم غير الجذري.
- `postCreateCommand` يستدعي `npm ci && bash .devcontainer/install-tools.sh`.
- السكربت [`install-tools.sh`](./install-tools.sh) يثبّت حزم Debian عبر `apt-get`، ثم يضيف مستودع Microsoft لتثبيت PowerShell 7، ويتحقق من إصدارات جميع الأدوات في النهاية.
- بعد فحص الإصدارات يشغّل السكربت `tools/system_tools.py selftest`؛ فإذا كان أي executable موجوداً لكنه فشل في التنفيذ الحقيقي، تتوقف عملية التثبيت. لا يُستبدل أي أداة بملف وهمي أو بديل محاكى.
- السكربت قابل لإعادة التشغيل ولا يحتوي على أي أسرار؛ ويمنع انحرافه اختبارٌ في `tests/repoConsistency.test.ts`.

## الاستخدام الفعلي من النظام

الطبقة التنفيذية [`../tools/system_tools.py`](../tools/system_tools.py) تتحقق من النسخ الحقيقية على `PATH` وتستدعيها مباشرة عبر `argv` بلا تمرير نص الأوامر إلى پوشر:

```bash
npm run tools:probe                       # الفحص الحي للإصدارات والتوفر
npm run tools:selftest                    # تنفيذ كل الأدوات وكتابة دليل JSON
npm run tools:sqlite -- db.sqlite "SELECT 1;"
npm run tools:media -- clip.mp4           # فحص مسارات الوسائط بـ ffmpeg
python3 tools/system_tools.py media-thumb clip.mp4 frame.png
python3 tools/system_tools.py shell-script zsh script.zsh
python3 tools/system_tools.py shell-script pwsh script.ps1
python3 tools/system_tools.py jq-filter input.json '.items | map(. * 2)'
python3 tools/system_tools.py rg-search 'CELASAY_RUNTIME_PROOF' .
```

`selftest` ينشئ ملفات مؤقتة فقط: قاعدة SQLite واستعلامها، وفيديو MP4 وإطار PNG، وسكربت zsh، وكائن PowerShell، وتحويلاً بـjq، ومطابقة بـrg. كل نتيجة `passed` تتطلب مخرجاً متوقعاً فعلياً. أي أداة غائبة تبقى `missing`، وأي تنفيذ فاشل يبقى `broken`.

ملف [`../docs/evidence/system-runtime.json`](../docs/evidence/system-runtime.json) يعرضه `/system` كسجل تنفيذ محلي مؤرشف. إنه لا يثبت أن خادم الإنتاج يحمل نفس البرامج، ولا يدقّق مصدر ناشر الـexecutable؛ لإعادة قياسه على بيئة أخرى شغّل الأمر أعلاه هناك.

## التثبيت اليدوي خارج الحاوية

على Debian 12 / Ubuntu يمكن تشغيل السكربت مباشرة بصلاحيات `sudo`:

```bash
bash .devcontainer/install-tools.sh
```

يتطلب ذلك اتصالاً بالإنترنت للوصول إلى `deb.debian.org` و `packages.microsoft.com`.
في بيئة المعاينة المقيّدة شبكياً قد لا يتوفر هذان النطاقان؛ عندها يبقى الفحص صادقاً `missing` أو `broken`، ولا يُعلن نجاح التثبيت. القياس المحلي الحالي في هذه الجلسة نفّذ الأدوات الستة فعلياً، لكن ذلك قياس محلي ولا يُنقَل كدليل على Codespaces أو الإنتاج.
