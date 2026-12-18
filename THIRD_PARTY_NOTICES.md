# إشعارات الطرف الثالث · Third-Party Notices

- **آخر مراجعة:** 2026-12-18 · **المرجع المُلزم:** [`docs/evidence/externalSourceRegister.json`](docs/evidence/externalSourceRegister.json) · **لقطة التدقيق:** [`docs/evidence/thirdPartyLicenseAudit.json`](docs/evidence/thirdPartyLicenseAudit.json)
- **ترخيص هذا المستودع:** [`LICENSE.md`](LICENSE.md) — خاصّ، **جميع الحقوق محفوظة**.
- **النطاق:** 12 مصدرًا خارجيًا مسجَّلًا؛ منها المصادر الثمانية المذكورة في طلب المالك، والمصدران السابقان (Hindsight وLangCore)، ومستودع `public-apis` الذي ورد في الطلب السابق، وأداة `desloppify` المعتمدة كفحص dev/CI (2026-12-18).
- **الحكم الجامع:** **لا يُوزَّع مع هذا المستودع أي سطر كود ولا أي أصل بصري من المصادر أدناه.** لكل مصدر في السجلّ `codeCopied: false` و`assetsCopied: false`، ويثبت ذلك [`tools/externalSourceGuard.py`](tools/externalSourceGuard.py) بوضع `--check`، واختبارات [`tests/test_external_source_guard.py`](tests/test_external_source_guard.py).
- **المنهج:** قراءة SPDX وبصمة اللقطة من GitHub REST API، ثم قراءة `LICENSE` و`package.json` عند SHA المثبَّت عندما تكون نتيجة SPDX عامة أو `NOASSERTION` (2026-12-16، قراءة فقط). **ليس استشارة قانونية**؛ القرار النهائي للمالك.

## 1) جدول التدقيق المُثبَت

| المشروع | المستودع | الترخيص | اللقطة | الحكم | الالتزام |
|---|---|---|---|---|---|
| superpowers | `obra/superpowers` | **MIT** | `522986dabe61efd8bee711a6ffe30df679cf6195` | نمط dev-time: خطة ← اختبارات ← كود | إسناد هنا فقط؛ لا كود منقول |
| awesome-design-md | `VoltAgent/awesome-design-md` | **MIT** | `f263c872e7ca1d41581cfee762df0017ce9018cc` | Design Tokens فقط | لا شعارات ولا أصول العلامات التي حلّلها المصدر |
| plannotator | `backnotprop/plannotator` | **Apache-2.0** | `f27259b19c3c5062b1d24b90b1b3c631e34d4eed` | نمط بوابة موافقة على الخطة | عند أي نقل كود لاحق: `LICENSE` + `NOTICE` + بيان التعديلات (§4) |
| CLI-Anything | `HKUDS/CLI-Anything` | **Apache-2.0** | `34f519533bc175d2fe287ab8316b0dd99bb9cc43` | نمط تغليف CLI بعقد ضيّق | `NOTICE` عند النقل؛ **لا** shell حرّ (`ADR-0001` = NO-GO) |
| last30days-skill | `mvanhorn/last30days-skill` | **MIT** | `736e2ea715d52645f14542f448980166d49d5a05` | مرجع dev-time | لا جدولة ولا بحث حيّ بلا موافقة |
| ffmpeg-skill | `kajisho5/ffmpeg-skill` | **MIT** | `041d3f3a8ef97c76a248ea68db72eff2271f3cf9` | **هوية غير محددة** | مرشح واحد من عدة مستودعات بالاسم نفسه؛ لم يُتبنَّ حتى يحدّد المالك المستودع |
| context-mode | `mksglu/context-mode` | **ELv2** (SPDX: `NOASSERTION`) | `b149b2aded091deddcdff8f1a926ebaa58d45beb` | **مستبعد من المنتج** | استُبعد احترازيًا من التكامل المستضاف؛ حدود الرخصة تخص تقديم البرنامج نفسه كخدمة بميزات جوهرية، لا أي استخدام برمجي كيفما كان |
| easy-vibe | `datawhalechina/easy-vibe` | **بلا ترخيص** (`NO_LICENSE`) | `3488e2538a78fff49ebcab46bbd2dae117976077` | **مستبعد من المنتج** | لا إذن نقل افتراضي؛ `superpowers` الذي أشار إليه مسجَّل منفصلًا بـMIT |
| LangCore Live2D | `Misakago/langcore-live2d-studio` | **AGPL-3.0-only** (الأصول لها تراخيص منفصلة) | `733ddba6ab78e9f9f8fd91e279cb068f9ec5c73f` | **مستبعد من المنتج** | مصدر سابق مسجّل؛ لا كود ولا أصول؛ راجع §2 في [`EXTERNAL-SOURCE-REGISTER-AR.md`](docs/EXTERNAL-SOURCE-REGISTER-AR.md) |
| Hindsight | `hindsightai/hindsight` | **MIT** | `46cdfe528a594c9635403a9346e24b2a05d8496a` | نمط dev-time | مصدر سابق مسجّل؛ مفاهيم دفتر الظل فقط |
| Public APIs | `public-apis/public-apis` | **MIT** | `b1ac4b9bf2c238d90c75fd59a1967a019d92ea65` | مرجع قراءة فقط | لا API حيّ ولا بيانات/كود منقول إلى المنتج |
| desloppify | `peteromallet/desloppify` | **OSNL-0.2** (SPDX: `NOASSERTION` — قُرئ `LICENSE` عند اللقطة) | `3a7735d531a96b6a226bfbdc9fd662b14195f857` | أداة dev/CI: فحص صحة الشيفرة في venv معزول | لا كود منقول ولا يُشحن مع المنتج؛ استخدام داخلي فقط (§2(a)) — [`DESLOPPIFY-INTEGRATION-AR.md`](docs/DESLOPPIFY-INTEGRATION-AR.md) §2 |

> تصحيح مقيس للنص الوارد: `CLI-Anything` ترخيصه **Apache-2.0 لا MIT**. و`easy-vibe` **بلا ملف ترخيص** أصلًا. و`context-mode` نصّ `LICENSE` يؤكد ELv2 (لا يستطيع GitHub تحديده بـSPDX، فأعاد `NOASSERTION`). كذلك يعرض GitHub `AGPL-3.0` لـLangCore على مستوى المستودع، لكن `package.json` عند اللقطة المحددة يصرّح `AGPL-3.0-only`؛ سُجّل الأضيق.

## 2) التزامات الرخص، مُفصَّلة

1. **MIT** (superpowers · awesome-design-md · last30days-skill · ffmpeg-skill المرشح · Hindsight · Public APIs): يسمح بالاستخدام التجاري. لا كود أو أصول نُقلت هنا؛ هذا الإشعار توثيق طوعي. إذا أُدرجت لاحقًا مادة محمية من مستودع MIT، تُرفق نسخة `LICENSE` وإشعار حقوق النشر المناسبان.
2. **Apache-2.0** (plannotator · CLI-Anything): أي نقل كود لاحق يُلزم (أ) نسخة من الرخصة، (ب) ملف `NOTICE` إن وُجد، (ج) بيان بالتعديلات، (د) احترام §6 الذي **لا يمنح** حقوق العلامة التجارية. لا شيء من ذلك مطلوب اليوم لأن النقل صفر.
3. **ELv2** (`context-mode`): تمنع الرخصة تقديم **البرنامج المرخَّص نفسه** لطرف ثالث كخدمة مستضافة/مُدارة إذا أتاحت له مجموعة جوهرية من وظائفه. هذا لا يعني حظر كل استخدام أو كل برنامج يتضمنه؛ لكن تكامل `context-mode` داخل Celasay المستضاف يحتاج تحليلًا قانونيًا خاصًا، ولذلك اخترنا **استبعاده من المنتج** وعدم إضافة اعتمادية/ملفات قبل مراجعة المالك. الحارس يرفض إدراج وسم ELv2 في `src/` أو `public/`، ويمنع اسم الحزمة من `package.json`.
4. **AGPL-3.0-only** (`langcore-live2d-studio`): مصدر سابق مسجّل ولم يُنسخ منه كود؛ أصوله مرخَّصة منفصلًا، لذلك لا ينطبق ترخيص واحد على الحزمة كلها.
5. **بلا ترخيص** (`easy-vibe`): غياب `LICENSE` يعني أن الأصل محفوظ الحقوق افتراضيًا؛ سُجّل الاستبعاد صراحةً بدل تركه «معلومة فقط».
6. **العلامات والأصول البصرية:** تحليلات التصميم في `awesome-design-md` تخصّ علامات تجارية لجهات أخرى ولا يغطيها ترخيص MIT الخاصّ بملفات المستودع. يُستلهم **نوع** الرموز (ألوان/تباعد/تدرّج) فقط، والهوية البصرية لـ Celasay منفصلة ومملوكة للمالك.
7. **OSNL-0.2** (`desloppify`): الاستخدام الداخلي مجاني دائمًا لأي جهة (§2(a))، ولا يُوزَّع البرنامج مع هذا المستودع ولا يُشحن ضمن المنتج/الخدمة، فلا تُفعَّل مستويات §2(c) التجارية. تثبيت CI بإصدار مثبَّت من PyPI فقط، والأكواد تبقى خارج الشجرة.

## 3) الفصل بين بيئة التطوير والمنتج

- الأدوات أعلاه **Dev-time Skills** على جهاز المالك، لا مكتبات داخل المنتج المنشور.
- في هذه البيئة (Arena.ai Agent Mode) **لا يوجد** `~/.claude/skills`، وأي ملف خارج `/home/user/celasay` **لا يُحفظ بين الجولات**؛ لذلك لم يُثبَّت أي شيء داخل الشجرة، واكتُفي بالتسجيل والتدقيق.
- لم تُضف اعتمادية npm، ولم يُفتح مسار شبكة جديد، ولم يُنشأ `child_process`، ولم يُلمس `src/`، ولم يُنشر شيء.
- ادعاء «تقليل استهلاك السياق 99%» ادعاء بائع **لم يُقَس** في هذا المستودع، ولا يُكتب هنا كحقيقة.

## 4) أوامر إعادة التحقق

```sh
python3 tools/externalSourceGuard.py --check
python3 -m unittest discover -s tests -p 'test_external_source_guard.py'
npm run artefacts:check
```

**إسناد:** أسماء المشاريع والعلامات الواردة تخصّ أصحابها؛ لا تدّعي هذه الوثيقة شراكة أو تكاملًا أو اعتمادًا من أي جهة. الأنماط المعمارية المُستلهمة موثّقة في [`docs/EXTERNAL-SOURCE-REGISTER-AR.md`](docs/EXTERNAL-SOURCE-REGISTER-AR.md) و[`docs/EXECUTION-PLAN-FROM-HERE-AR.md`](docs/EXECUTION-PLAN-FROM-HERE-AR.md) §0-أ.
