# أدوات النظام في بيئة التطوير

تُجهَّز بيئة التطوير (`devcontainer.json`) تلقائياً بأدوات لينكس التالية إلى جانب Node 24 و GitHub CLI:

| الأداة | الغرض | المصدر المُحقق |
| --- | --- | --- |
| `pwsh` (PowerShell 7) | تنفيذ سكربتات PowerShell عبر المنصات | **Microsoft** فقط بعد التحقق من التوقيع أو بناء من المصدر عبر .NET؛ إن تعذر يبقى `missing` بصدق، ولا يُستخدم npm كبديل |
| `zsh` | صدفة حقيقية — **بناء معزول من مصدر Apple** (`apple-oss-distributions/zsh` tag `zsh-118` commit `666e91a595a595af505ef61d5f9b87df7a014a4937c6` SHA-256 `4d409f39637c91…`، `make check`، `zsh -fc 'print -r -- "shell-ok:$((6 * 7))"'` → `shell-ok:42`) | `tools/build-zsh.sh` → `build/tools/zsh-apple-118/bin/zsh` (تحت `/build` المُتجاهل، لا binaries في المستودع)؛ الدليل في `docs/evidence/zsh-apple-build.json` |
| `sqlite3` | استعلام وإدارة قواعد SQLite محلياً | حزمة Debian |
| `ffmpeg` | معالجة الصوت والفيديو واستخراج إطارات حقيقية | حزمة Debian |
| `jq` · `rg` | تحويل JSON والبحث السريع في الملفات | حزمة Debian |

## آلية التثبيت

- feature `ghcr.io/devcontainers/features/common-utils:2` توفّر `sudo` للمستخدم غير الجذري.
- `postCreateCommand` يستدعي `npm ci && bash .devcontainer/install-tools.sh`.
- السكربت [`install-tools.sh`](./install-tools.sh) يثبّت حزم Debian عبر `apt-get`، ثم يبني **zsh الحقيقي من مصدر Apple** في مسار معزول (`build/tools/zsh-apple-118/bin/zsh`) مع التحقق من SHA-256 قبل البناء وتشغيل `./Util/preconfig` فقط عند غياب `configure`، ثم `make check` و`make install` والتحقق من `zsh -fc 'print -r -- "shell-ok:$((6 * 7))"'`؛ بعد ذلك يضيف مستودع Microsoft لتثبيت PowerShell 7 إن أمكن، ويتحقق من إصدارات جميع الأدوات في النهاية (zsh يُفضّل البناء المعزول، وPowerShell يُقبل فقط من Microsoft بعد التحقق من التوقيع أو من المصدر عبر .NET — npm ليس runtime ولا يُعدّ قدرة).
- بعد فحص الإصدارات يشغّل السكربت `tools/system_tools.py selftest --write`؛ يبقى الغائب `missing` بصدق (خاصة pwsh دون Microsoft)، والفشل الحقيقي فقط هو `broken` الذي يوقف التثبيت. لا يُستبدل أي أداة بملف وهمي أو بديل محاكى.
- السكربت قابل لإعادة التشغيل ولا يحتوي على أي أسرار، وكل خطوة فيه محمية بـ timeout وتفشل مغلقة لا صامتة؛ ويمنع انحرافه اختبارٌ في `tests/repoConsistency.test.ts`.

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

`selftest` ينشئ ملفات مؤقتة فقط: قاعدة SQLite واستعلامها، وفيديو MP4 وإطار PNG، وسكربت zsh (عبر البناء المعزول `build/tools/zsh-apple-118/bin/zsh` إن وُجد، وإلا `zsh` على `PATH`)، وكائن PowerShell (فقط من runtime Microsoft الرسمي بعد التحقق من التوقيع أو بناء .NET — npm ليس بديلاً)، وتحويلاً بـjq، ومطابقة بـrg. كل نتيجة `passed` تتطلب مخرجاً متوقعاً فعلياً. أي أداة غائبة تبقى `missing`، وأي تنفيذ فاشل يبقى `broken`.

- **`zsh` الحقيقي:** سكربت [`build-zsh.sh`](../tools/build-zsh.sh) يُحمّل أرشيف `apple-oss-distributions/zsh` عند commit `666e91a595af505ef61d5f9b87df7a014a4937c6` (tag `zsh-118`) ويتحقق من SHA-256 `4d409f39637c91bbecc0fdb43acea73c41e4b20b89517b6c19f99234c036d077` قبل أي بناء، ثم يشغّل `./Util/preconfig` فقط إذا غاب `configure`، ويبني بـ`--prefix` معزول تحت `/build` (مُتجاهل)، ويشغّل `make check` (يسمح بفشل بيئي واحد معروف فقط)، ويثبّت، ويثبت التنفيذ بـ`"$PREFIX/bin/zsh" --version` و`"$PREFIX/bin/zsh" -fc 'print -r -- "shell-ok:$((6 * 7))"'` (→ `shell-ok:42`). الدليل القابل لإعادة الإنتاج في `docs/evidence/zsh-apple-build.json` يسجّل المسار الفعلي، الإصدار المرصود، ونتيجة الاختبار، وحالة القدرة `ok`/`broken`/`missing`.
- **`PowerShell` المنفصل:** حزمة npm ليست runtime؛ القدرة الحقيقية هي إصدار Microsoft بعد التحقق من التوقيع أو بناء PowerShell من مصدره عبر .NET. إن تعذر ذلك تبقى القدرة `missing` بصدق ولا يُستخدم npm كإخفاء.

ملف [`../docs/evidence/system-runtime.json`](../docs/evidence/system-runtime.json) يعرضه `/system` كسجل تنفيذ محلي مؤرشف مع حقل `provenance` يربط دليل `zsh-apple-build.json` عند وجوده. إنه لا يثبت أن خادم الإنتاج يحمل نفس البرامج؛ لإعادة قياسه على بيئة أخرى شغّل `bash tools/build-zsh.sh && python3 tools/system_tools.py selftest --write` هناك.

## التثبيت اليدوي خارج الحاوية

على Debian 12 / Ubuntu يمكن تشغيل السكربت مباشرة بصلاحيات `sudo`:

```bash
bash .devcontainer/install-tools.sh
```

يتطلب ذلك اتصالاً بالإنترنت للوصول إلى `deb.debian.org` و `packages.microsoft.com`.
في بيئة المعاينة المقيّدة شبكياً قد لا يتوفر هذان النطاقان؛ عندها يبقى الفحص صادقاً `missing` أو `broken`، ولا يُعلن نجاح التثبيت. القياس المحلي الحالي في هذه الجلسة نفّذ الأدوات الستة فعلياً، لكن ذلك قياس محلي ولا يُنقَل كدليل على Codespaces أو الإنتاج.
