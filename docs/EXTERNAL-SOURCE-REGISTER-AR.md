# الاستفادة من `langcore-live2d-studio` دون نقل كوده — سجلّ مصادر وبوابة ترخيص (2026-12-14)

> **الخلاصة:** المستودع **AGPL-3.0-only** و`celasay` ترخيصه خاصّ. نُقلت **أفكار
> حوكمة** فقط، وصار لها سجلّ مُراجَع وبوابة تمنع التلوث الترخيصي. لم يُضف اعتماد،
> لم تُنسخ أصول، لم يُبنَ عرض Live2D، ولم يُلمس إنتاج.

## 1) ما فحصناه؟

| الحقل | القيمة المقيسة (قراءة فقط) |
|---|---|
| المستودع | [`Misakago/langcore-live2d-studio`](https://github.com/Misakago/langcore-live2d-studio) |
| الوصف | «LangCore Live2D Studio · WebGL2 animation + local face tracking» — TypeScript |
| **الترخيص** | **AGPL-3.0-only** (نصّ `LICENSE` مقروء) |
| اللقطة | `--depth 1`، آخر التزام `733ddba` (2026-12-14) |
| الحجم / النجوم | 376 MB / 6 نجوم — استُنسخ في `/tmp/langcore-review` خارج الشجرة، ولم يُشغَّل منه كود |
| ملفات مقروءة | `README.en.md` · [`ASSETS_LICENSE.md`](https://github.com/Misakago/langcore-live2d-studio/blob/main/docs/ASSETS_LICENSE.md) · `AGENT_DRIVER_GUIDE.md` · `scripts/check-character-decoupling.mjs` · `config/sourceArchive.ts` · `.github/SECURITY.md` · `package.json` |

## 2) القيد القانوني قبل أي قرار هندسي

المستودع يعلن **نموذج ترخيص مزدوج النطاق** بوضوح يُحترم:

| النطاق | الترخيص | الأثر على `celasay` |
|---|---|---|
| الكود: `src/` · `scripts/` · `server/` · `.agents/` · `index.html` · الإعدادات | **AGPL-3.0-only** | §13 يُلزم من يقدّم تفاعلًا عبر الشبكة بتوفير «المصدر المقابل» الكامل. إدخال أي سطر في مستودع خاصّ All Rights Reserved = تعارض مباشر |
| الرسوم وطبقات PNG و`rig.json` وصور العرض | **CC BY-NC-ND 4.0** | غير تجاري · بلا اشتقاق · مع إسناد — لا يصلح لمشروع تجاري ولا يُعدَّل |
| نموذج MediaPipe وWASM المُضمَّن | **Apache-2.0** | منفصل، لكنه لا يُبيح باقي الحزمة |
| الأسماء والشعارات (LangCore · Noumi) | **All Rights Reserved** | لا حقوق علامة تجارية من أي ترخيص أعلاه |

> **ليست استشارة قانونية.** هذا توصيفٌ لما هو مكتوب في ملفات المستودع، والقرار النهائي
> للمالك. لذلك كان الحدّ: **صفر كود منسوخ، صفر أصل منسوخ، صفر اعتماد مضاف، صفر ميزة Live2D**.

## 3) لماذا لم نركّب المشروع؟

`WebGL2` + `Physics3` + `MediaPipe` + `ARKit 52`، و`Electron Desktop Pet`، وخادم
WebSocket على `127.0.0.1:5173`، و`wrangler deploy`، و10 حزم شخصيات، ومكوّنات
TTS — كلها تحتاج اعتماديات جديدة وأصولًا فنية ومسار تشغيل ومفاتيح. هذا يخالف
`NO MIGRATION` و«ظل فقط · بلا أعلام · بلا مزوّد خارجي»، ويحتاج نشرًا تمنعه
بوابة الإطلاق. **الاستفادة الصادقة = نقل الحوكمة لا البنية التحتية.**

## 4) ما نُقل فعلًا (أفكار، بتنفيذ مستقل)

| الفكرة في المصدر | ما يقابلها عندنا | التنفيذ المستقل |
|---|---|---|
| «نموذج الترخيص مزدوج النطاق»: كود / أصول / طرف ثالث / علامات، لكلٍّ حكمه | [`LICENSE.md`](../LICENSE.md) خاصّ، ومصادر خارجية موثّقة في `docs/` | [`externalSourceRegister.json`](evidence/externalSourceRegister.json): حقل `licenseScope` صريح لكل مصدر، و`selfLicense` يمنع تحوّل الترخيص صمتًا |
| كل `pack.json` **يجب** أن يحمل `license` غير فارغ، وإلا تفشل البوابة | حارس `repoConsistency` يمنع تحوّل `LICENSE.md` إلى ترخيص OSI | `validate_register` يُلزم كل مصدر بـ11 حقلًا، ويرفض أي إدخال ناقص |
| بوابة `check-character-decoupling`: ترفض المعرّفات الحرفية الثابتة والأصول المفقودة | [`precommit.mjs`](../tools/precommit.mjs) يكتشف انحراف المصنوعات، و[`workflowDepsGuard.test.ts`](../tests/workflowDepsGuard.test.ts) يحرس التبعيات | [`externalSourceGuard.py`](../tools/externalSourceGuard.py): يرفض وسوم AGPL/GPL داخل `src/`، والحزم المحظورة في `package.json`، وأي `codeCopied=true` لمصدر copyleft |
| **تاريخ مراجعة/صلاحية** للافتراضات (م٥ في النقد البنّاء) | لم يكن في الشجرة سجلّ تقادم | `reviewedAt` / `reviewBy` / `reviewCycleDays=31`؛ انتهاء المراجعة = **فشل** لا «ما زال ساريًا» |
| «Local-First»: loopback فقط + تحقّق `Host`/`Origin` + قوائم سماح + فحص الروابط الرمزية + سقف 128 MB | CSP بـ`nonce` و`strict-dynamic`، معاينة `sandbox="allow-scripts"` بلا `allow-same-origin` و`connect-src 'none'`، `checkRequestBodySize`، `assertPublicHttpsBaseUrl` | **مطابقة لا نقل**: رُوجعت كتحقّق متبادل، ولم يُضف كود |
| «Nothing is sent automatically» و«حزمة بلا CDN خارجي» | مبدأ الصدق في [`README.md`](../README.md) ومعاينة `srcdoc` بلا شبكة | أُدرجا كمرجع أخلاقي في هذا المستند، لا كميزة جديدة |

**درس مُطابق:** بوابة الفصل في المصدر تبحث عن **نصّ حرفي ثابت** لمعرّف الحزمة داخل
`src/`؛ وبوابتنا تبحث عن **وسم ترخيص** و**اسم حزمة** داخل `src/` و`package.json`.
المنطق واحد (فحص ساكن يمنع الاقتران المحظور)، والتنفيذ مختلف تمامًا (بايثون/مكتبة
قياسية، بنية بيانات مختلفة، قواعد مختلفة). لا سطر منقول.

## 5) الملفات المضافة

| الملف | الدور |
|---|---|
| [`docs/evidence/externalSourceRegister.json`](evidence/externalSourceRegister.json) | مصدران مُراجَعان: `hindsightai/hindsight` (MIT) و`Misakago/langcore-live2d-studio` (AGPL-3.0-only)، كلاهما `codeCopied: false` |
| [`tools/externalSourceGuard.py`](../tools/externalSourceGuard.py) | `--check`: صحة السجلّ + صلاحية المراجعة + منع التلوث + تقرير حتمي |
| [`tests/test_external_source_guard.py`](../tests/test_external_source_guard.py) | 15 اختبارًا: نسخ كود copyleft، أصول محظورة، مراجعة منتهية، حقل ناقص، وسم AGPL في `src/`، حزمة محظورة، حتمية |
| هذا المستند | الإسناد، التحليل الترخيصي، وحدود النقل |

```sh
python3 tools/externalSourceGuard.py --check
python3 -m unittest discover -s tests -p 'test_external_source_guard.py'
```

مخرَج البوابة: `PASS` · مصدران مُسجَّلان · **صفر** دليل تلوث · قائمة إشارات GitHub
الأخرى (`torvalds/linux`, `fawazahmed0/hadith-api`, …) تُطبع **كمعلومة فقط** لأنها
أمثلة API أو مراجع تقنية، لا مصادر متبنّاة — لا تُحوَّل إلى حكم بلا دليل.

## 6) ما لم يُنقل عمدًا

محرّك WebGL2 والفيزياء، تتبّع الوجه و`ARKit 52`، `rig.json` وطبقات PNG، حزم
الشخصيات العشر، `Electron Desktop Pet`، جسر `agentDriver` وWebSocket وMCP،
مسارات TTS والـvisemes، `sourceArchive` و`wrangler deploy`، وبنية README بأربع لغات
(شجرتنا عربية/إنجليزية أصلًا). لا توجد ميزة avatar في `celasay` بعد هذه الجولة،
ولا يُقرأ هذا المستند كخطة لإضافتها.

## 7) حدود المعلومة بصراحة

- البوابة **نصّية ساكنة**: تمنع الخطأ العرضي والإهمال، ولا تكتشف نسخًا مُموَّهًا،
  ولا تفحص تراخيص تبعيات npm (مهمة منفصلة)، ولا تُغني عن مراجعة قانونية.
- `unregisteredSlugs_informationalOnly` **ليست حكمًا بالبراءة**؛ هي قائمة «لم نتبنَّ
  هذا المصدر» كي لا يختلط المثالُ بالمرجع.
- تاريخ `reviewBy = 2027-01-14` افتراضٌ قابل للانتهاء، لا ضمان؛ عند حلوله تفشل
  البوابة وتطلب مراجعة بشرية — وهذا هو م٥ في [`RABBANI-LAWS-CRITIQUE-AR.md`](RABBANI-LAWS-CRITIQUE-AR.md).
- لم يُقرأ سرّ، لم يُنفَّذ أمر من المستودع الخارجي، لم تُضف شبكة، لم يتغيّر ترخيص
  `celasay`، ولم يُنشر شيء.

**الإسناد:** الأفكار من [`Misakago/langcore-live2d-studio`](https://github.com/Misakago/langcore-live2d-studio)
برخصة AGPL-3.0-only، لقطة `733ddba`. لا كود ولا أصول منسوخة، ولا علامة تجارية
مُعاد استخدامها، ولا ادعاء تكامل أو شراكة. التنفيذ في هذه الشجرة اجتهاد هندسي
مستقل يخضع لقوانين مالك `celasay`.
