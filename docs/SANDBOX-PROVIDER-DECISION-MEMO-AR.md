# مذكرة قرار مزوّد الرمل (Sandbox) — Daytona مقابل E2B

- **التاريخ:** 2027-01-01
- **الفرع/الأساس:** `arena/2302251b-celasay` @ `272bbc4`
- **النوع:** مذكرة إدخالات قرار (Decision Inputs) — **ليست قرار مالك ولا إذن تنفيذ**
- **البوابة المرتبطة:** §3 «P0 — قبل تجربة أي تنفيذ شيفرة غير موثوقة» من [`CELIA-MANUS-2027-RELEASE-READINESS-AR.md`](CELIA-MANUS-2027-RELEASE-READINESS-AR.md)، والمادة 10/6 من [`AGENT_CONSTITUTION.md`](../AGENT_CONSTITUTION.md)
- **الحكم الحالي:** **NO-GO لم يتغيّر**؛ بوابة P0 تبقى OPEN حتى يصدر قرار المالك ثم POC واختبارات عدائية
- **النطاق:** بحث بمصادر أولية + قراءة حيّة لصفحات الثقة والوثائق؛ **لا حساب، لا مفتاح، لا عقد، لا اعتمادية، لا تعديل على `src/` أو أعلام الإنتاج**

## 1. الخلاصة — أين يقع الفارق الحقيقي؟

الفارق بين المزوّدين **ليس سيادةً قانونية**، بل **تحكم جغرافي/شبكي مقابل قوة العزل الافتراضي**:

| البُعد | الحكم الموثّق |
|---|---|
| الولاية القضائية | **متساوية**: `Daytona Platforms Inc.` (نيويورك، الولايات المتحدة) [[1]](#r1) و`FoundryLabs, Inc.` (ديلاوير، الولايات المتحدة) [[5]](#r5). اختيار منطقة `eu` يمنح **Data Residency** للبيانات المخزّنة/المعالجة، لا سيادة قانونية منفصلة عن أوامر السلطات الأمريكية (CLOUD Act)؛ يُعالَج ذلك بـSCCs وتقييم نقل لا باسم المنطقة وحدها [[3]](#r3) [[4]](#r4). |
| قوة العزل المبدئي | **E2B أقوى افتراضيًا**: كل جلسة Firecracker microVM بنواة مستقلة وحدّاد hypervisor، حصريًا على كل الباقات [[5]](#r5) [[7]](#r7). لدى Daytona فئة **Container** (نواة مضيف مشتركة) وفئة **VM** (نواة مستقلة بالافتراضية العتادية) [[2]](#r2) [[8]](#r8)، والتفوق المبدئي لـE2B ينطبق على الفئة الافتراضية لا على كل فئات Daytona. |
| التحكم الشبكي | **Daytona أوضح وأمرن**: جدار حماية على المضيف خارج الضيف (`networkBlockAll` في v0 / `network_policy.block_all` في v2)، قوائم CIDR/نطاقات، بروكسي صادر، ومناطق EU متاحة ضمن الرصيد المجاني [[2]](#r2) [[9]](#r9) [[10]](#r10). E2B يملك allow/deny لكل sandbox وبروكسي مملوك للمستخدم، لكنه **لا ينشر CIDRs خروج ثابتة** (عناوين مؤقتة دوّارة) [[6]](#r6) [[7]](#r7). |
| الأسرار | E2B يحقن الأسرار عند بروكسي الخروج فلا تحملها الجلسة [[7]](#r7)؛ Daytona لا يوفر حقنًا مماثلًا مدمجًا ويلزم ربط `outboundProxyUrl`/`outbound_proxy` ببروكسي نملكه مع قائمة نطاقات صارمة [[2]](#r2) [[10]](#r10). |
| قابلية التدقيق/الاستمرارية | E2B: نواة Apache-2.0 وSOC 2 Type II وتقارير تحت NDA [[5]](#r5) [[11]](#r11). Daytona: مستودع `daytonaio/daytona` **مؤرشف** مقيسًا عبر GitHub API في 2027-01-01 (`archived: true`, `license: null`) [[12]](#r12)، مع SOC 2 Type II حسب مصدر ثانوي [[4]](#r4). |

## 2. استكمال فحص صفحة ثقة E2B (بند كان معلَّقًا)

فُحصت `https://e2b.dev/security` و`https://trust.e2b.dev` و`https://trust.e2b.dev/subprocessors` و`https://docs.e2b.dev/faq/egress-ip-ranges` بتاريخ 2027-01-01. النتائج:

### 2.1 حسم تعارض «AWS أم Google Cloud»: **كلاهما**
- جدول المناطق الرسمي [[6]](#r6): `US-East-1` و`US-West-2` على **AWS**؛ `US-West-1` و`EU-West-1` (`europe-west1`) و`AP-Southeast-1` على **Google Cloud**.
- صفحة الأمان [[3]](#r3) تنص صراحةً: «E2B's managed sandboxes run on Google Cloud and AWS»، والتشفير عند الراحة بتشفير مزوّد السحابة الافتراضي **بلا مفتاح مادي من E2B**، وTLS في النقل.
- قائمة المعالجات الفرعية في مركز الثقة [[11]](#r11) تُظهر `Google Cloud Platform` و`AWS` و`Aiven` بـ«United States, Belgium»، و`Vercel Inc.` بـ«Global»، و`PostHog` و`Stripe` بـ«United States»، و`Ory` بـ«Customer-selected region»، و`Plain` بـ«United Kingdom» (8 معالجات). إذن السؤال لم يكن «أيّهما» بل «أيّ منطقة تُشغَّل على أيّ سحابة».

### 2.2 الوثائق المتاحة وقيودها
| الوثيقة | الحالة على مركز الثقة |
|---|---|
| SOC 2 Type II | تقرير كامل **تحت NDA** عبر نموذج الطلب؛ مراقبة مستمرة عبر Vanta [[5]](#r5) [[11]](#r11) |
| SOC 2 Bridge Letter | **مفتوحة بلا طلب** [[5]](#r5) |
| تقرير اختبار الاختراق | تحت NDA [[11]](#r11) |
| DPA | قالب/طلب عبر المركز أو نسخة موقّعة عبر `trust@e2b.dev`؛ HIPAA BAA على باقة Enterprise [[5]](#r5) |
| قائمة المعالجات الفرعية | منشورة علنًا [[11]](#r11) |

### 2.3 تصحيحان على المعطيات المتداولة سابقًا (تسجيل صدق لا تجميل)
1. **المنطقة الافتراضية للباقة المجانية:** مراجعة ثانوية [[13]](#r13) ذكرت أن `us-west1` هو الافتراضي على كل الباقات وأن EU يتطلب باقة Pro ($150/شهر) وطلب دعم. الوثيقة الرسمية الحالية [[6]](#r6) تقول إن `US-East-1` (AWS) هو الافتراضي **للمشاريع الجديدة على Hobby وPro**، و`US-West-1` (GCP) هو الافتراضي **للمشاريع Enterprise الجديدة**، و`EU-West-1` متاح «على كل الباقات» بشرط **التحقق بحساب بإضافة وسيلة دفع + طلب دعم**. لا يجوز إذن الجزم بـ«حصر المنطقة الأمريكية على الرصيد المجاني» قبل تجربة إنشاء مشروع فعلي؛ ما يثبت رسميًا هو أن EU **ليست بنقرة واحدة** وتخضع لتحقق وطلب دعم.
2. **الاختبار العدائي على الخدمة المُدارة:** شروط خدمة E2B تشترط **موافقة كتابية مسبقة** قبل أي اختبار أو فحص للخدمة [[5]](#r5). هذا يؤثر مباشرة على بند P0/3 (الاختبارات العدائية): لا يُنفَّذ أي مسح أو استغلال على E2B Cloud بلا إذن كتابي، ويُنقل ذلك إلى بيئة POC مملوكة أو عقد مسبق.

### 2.4 ما لا يوفّره E2B من بواباتنا
لا توجد نقطة موافقة بشرية أو تصعيد داخل جلسة E2B؛ التحكم هو عزل + سياسة خروج يضبطها المطوّر [[14]](#r14). كما أن غياب CIDRs ثابتة [[6]](#r6) يعني أن قائمة السماح عندنا لا تستطيع حصر حركة الخروج بعناوين E2B وحدها دون بروكسي نملكه.

## 3. التحقق من يومنا (Daytona) — مصادر أولية

- **الكيان والولاية:** DPA آخر تحديث `2026-10-13` بين العميل و`Daytona Platforms Inc.`، العنوان `224 W 35th St, Ste 500 #297, New York, NY 10001, United States`، بصفته **Processor**، مع **EU SCCs** (EU 2021/914) و**UK Addendum**، والهيئة الإشرافية المختصة `Irish Data Protection Commission` [[1]](#r1). المادة 13 تمنع إرسال **Sensitive/Special Category Personal Data**، والمادة 14 تُحيل المعالجات الفرعية إلى `trust.daytona.io` [[1]](#r1). مصدر ثانوي يذكر Leaseweb/Latitude.sh/OVHcloud/AWS كأجهزة استضافة [[4]](#r4) — لا تُعدّ قائمة نهائية قبل فحص مركز ثقة Daytonا مباشرةً.
- **المناطق:** `eu`, `eu-central`, `eu-central-fra-1`, `eu-central-prg-1`, `eu-west-dub-1` (بمعاملات 1.15×–2.0×) إضافة إلى `us` وBYOC region [[10]](#r10). رصيد تجريبي مجاني `$200` موثّق في مصدر ثانوي [[4]](#r4) [[15]](#r15)، ويُتيح اختيار منطقة أوروبية دون باقة مدفوعة وفق الوثائق الرسمية للمناطق.
- **العزل — تعارض موثّق يُحال إلى POC:** وثيقة `daytona.io/docs/en/isolation/` [[8]](#r8) تميّز صراحةً بين فئة **Container** («Isolated container with dedicated namespaces and enforced resource limits. Code runs as root inside the sandbox without affecting the runner») وفئة **VM sandboxes** («Full virtual machine with its own kernel»)؛ ووثيقة `daytona.com/docs/isolation` [[2]](#r2) الأحدث تقول «Each sandbox is a hardware-isolated virtual machine with its own kernel». في المقابل، مراجعة حوكمة مستقلة (2026-10-16) [[4]](#r4) توثّق أن الإنتاج يستخدم **Sysbox-hardened containers** على bare metal وتطرح صراحةً سؤال «كيف يتسق ذلك مع لغة «dedicated kernel»؟». **الحكم: لا يُحسم هذا التعارض لصالح أيٍّ من المصدرين بالقراءة وحدها**؛ شرط القبول في POC هو إثبات نواة مستقلة داخل الضيف وحدّاد عتادي فعلي لفئة الساندبوكس التي سنستخدمها.
- **الشبكة:** `networkBlockAll` (v0) / `network_policy.block_all` (v2) قوائم CIDR/نطاقات متنافية حصريًا، وبروكسي صادر [[2]](#r2) [[9]](#r9). على Tier 1–2 القيود على مستوى المؤسسة ولا يمكن تجاوزها من الطلب؛ على Tier 3–4 الخروج مفتوح افتراضيًا لكن قائمة السماح أو `block_all` على مستوى الساندبوكس **صارمة** ولا تستثني حتى الخدمات الأساسية (GitHub/npm/PyPI) إلا بذكرها [[9]](#r9). الجدار مُطبَّق خارج الضيف فلا تستطيع الشيفرة تعطيله [[15]](#r15). تحت أي سياسة، لا يصل الساندبوكس إلى cloud metadata أو العناوين الخاصة/الرابط المحلي أو المضيف أو الساندبوكسات الأخرى [[2]](#r2).
- **مصدر القلق الاستراتيجي — الأرشفة:** فحص حيّ لـ`api.github.com/repos/daytonaio/daytona` في 2027-01-01 أعاد `archived: true` و`license: null` [[12]](#r12)، وهو ما يطابق توثيق المراجعة المستقلة لتوقف الصيانة ونقل التطوير إلى مستودع خاص في يونيو 2026 وأرشفة الـREADME في أكتوبر 2026 [[4]](#r4). الأثر: لا يُبنى التزامنا على إمكانية self-hosting أو تدقيق كود مفتوح من هذا المستودع، ويُلزم أي اختيار لـDaytona بخطة خروج ومراجعة مخاطر تبعية مزوّد صغير.
- **الامتثال:** SOC 2 Type II (تقرير `2026-07-28` من Insight Assurance، تحت الطلب) حسب [[4]](#r4)؛ إدعاءات ISO/IEC 27001 وHIPAA وGDPR على مركز الثقة **بلا نطاق موثّق** في المصدر نفسه، فتُسجَّل «غير متحقَّقة النطاق» لا «مُعتمدة».

## 4. مقارنة مباشرة مقابل بوابات P0

| بند P0 في وثيقة الجاهزية [[16]](#r16) | Daytona | E2B |
|---|---|---|
| 1. قرار مالك للمزوّد وموقع البيانات + threat model + مراجعة أمنية مستقلة | **معلومات جاهزة، قرار المالك لم يصدر**؛ كيان أمريكي + منطقة EU + SCCs + خطر الأرشفة | **معلومات جاهزة، قرار المالك لم يصدر**؛ كيان أمريكي + GCP/AWS + DPA/SOC 2 تحت NDA |
| 2. POC بلا أسرار أو شبكة، حدود زمن/موارد، kill/cleanup، اختبار تلوث عابر | متاح بتكلفة مجانية ومنطقة EU، **بشرط التحقق من فئة VM**؛ `block_all` قابل للضبط | microVM مؤكدة، لكن EU تحتاج تحققًا وطلب دعم؛ لا CIDRs ثابتة |
| 3. اختبار عدائي (prompt injection، SSRF/metadata، filesystem escape، fork bomb، ذاكرة، تسرب، قتل، فشل مزوّد) | لم يُجرَ؛ يُجرى في POC معزول | لم يُجرَ؛ **يتطلب موافقة كتابية مسبقة** لاختبار الخدمة المُدارة [[5]](#r5) |
| 4. منع الإنتاج حتى اجتياز البوابات | **سارٍ** | **سارٍ** |
| عزل الأسرار عن النموذج (§1 في وثيقة الجاهزية) | يحتاج بروكسي خارجي نملكه + `domainAllowList` | Secrets عند بروكسي الخروج + مفتاح لروابط المعاينة [[7]](#r7) |
| لا تنفيذ shell لشيفرة غير موثوقة داخل Next/Vercel | **محظور حتى POC** | **محظور حتى POC** |

## 5. التوصية المشروطة (للمالك — لا تُنفَّذ تلقائيًا)

1. **ترتيب POC:** ابدأ بـDaytona لقياس التحكم الشبكي ومنطقة `eu` ضمن الرصيد المجاني، بالتوازي مع تقييم E2B كمرشح مرجعي لعزل microVM. لا يُعمَّم أيٌّ منهما قبل قياس فعلي.
2. **شروط قبول لا تقبل التفاوض في أي POC** (تُضاف إلى شروط ADR-0001 §8 [[17]](#r17) ومواصفة العقد [[18]](#r18)):
   - إثبات نواة مستقلة وحدّاد افتراضية عتادية لكل مهمة من **داخل الضيف نفسه** (يُسقط ادعاء « dedicated kernel» إن ظهر نواة المضيف أو Sysbox فقط)؛
   - حظر egress افتراضيًا (`block_all`/allow-list صارم) مُختبَر من داخل الجلسة، مع حظر metadata وloopback المضيف؛
   - الأسرار خارج الضيف بالكامل، وقيّد زمني/مالي/موارد لكل مهمة، وقتل شجرة العمليات وتنظيف موثّق؛
   - DPA/SCCs + قائمة معالجات فرعية + تقييم أثر CLOUD Act قبل أي بيانات شخصية حقيقية؛
   - خطة خروج مكتوبة (تصدير/تدمير/بديل) تحسب أرشفة `daytonaio/daytona` وغياب CIDRs ثابتة من E2B؛
   - قياس تكلفة فعلية لكل مهمة قبل رفع أي سقف أو فتح استخدام مدفوع (المادة 10).
3. **ما لا يفعله هذا المستند:** لا يغيّر الحكم **NO-GO**، ولا يختار مزوّدًا باسم المالك (المادة 10/6)، ولا يحدّث جدول الفرض في المادة 8 من الدستور — ذلك يحدث فقط عند صدور قرار المالك الموثّق، ولا يفتح حسابًا ولا يضيف مفتاحًا أو اعتمادية.

## 6. سجل المصادر (فُحصت 2027-01-01)

**أولية (مزوّد / عقد / مستودع):**
- <a id="r1"></a>**[1]** Daytona DPA (آخر تحديث 2026-10-13): <https://www.daytona.io/dpa> — الكيان، العنوان، SCCs، Irish DPC، حظر البيانات الحساسة، المعالجات الفرعية.
- <a id="r2"></a>**[2]** Daytona Isolation: <https://www.daytona.com/docs/isolation> — VM بنواة مستقلة، network policy، حظر metadata/الخاص، الأسرار الخام.
- <a id="r3"></a>**[3]** E2B Security: <https://e2b.dev/security> — FoundryLabs Inc.، Firecracker، Google Cloud + AWS، SOC 2، BYOC، شرط الموافقة الكتابية قبل الاختبار.
- <a id="r5"></a>**[5]** E2B Docs — FAQ Security & Compliance: <https://docs.e2b.dev/faq/security-and-compliance> — يؤكد الكيان والمزوّدين ووثائق الثقة والاستضافة حسب المنطقة.
- <a id="r6"></a>**[6]** E2B Docs — egress IP ranges / regions: <https://docs.e2b.dev/faq/egress-ip-ranges> — جدول المناطق ومزوّد كل منها، غياب CIDRs ثابتة.
- <a id="r7"></a>**[7]** E2B Enterprise: <https://e2b.dev/enterprise> — per-sandbox egress، الأسرار عند الخروج، BYOC، مناطق US/EU/APAC.
- <a id="r8"></a>**[8]** Daytona Isolation (v0/docs/en): <https://www.daytona.io/docs/en/isolation/> — الفرق الصريح بين فئة Container وفئة VM sandbox.
- <a id="r9"></a>**[9]** Daytona Network Limits: <https://www.daytona.io/docs/en/network-limits/> — `networkBlockAll`، قيود Tier 1–2، صرامة Tier 3–4.
- <a id="r10"></a>**[10]** Daytona Regions: <https://www.daytona.com/docs/regions> — مناطق `eu`/`eu-central`/المدن، BYOC.
- <a id="r11"></a>**[11]** E2B Trust Center + Subprocessors: <https://trust.e2b.dev/> · <https://trust.e2b.dev/subprocessors> — الوثائق و8 معالجات فرعية ومواقعها.
- <a id="r12"></a>**[12]** GitHub REST API — `daytonaio/daytona`: <https://api.github.com/repos/daytonaio/daytona> — `archived: true`, `license: null` (قياس حي 2027-01-01).

**ثانوية (تفسير/مقارنة، لا تُقدَّم كحكم أولي) ومراجع داخلية:**
- <a id="r4"></a>**[4]** Druce.ai Governance Wiki — Daytona (2026-10-16): <https://druce.ai/governance/wiki/vendors/daytona> — Sysbox، الأرشفة، SOC 2، التسعير، الأسئلة المفتوحة.
- <a id="r13"></a>**[13]** Balázs Csorba — E2B review: <https://balazscsorba.com/blog/e2b> — وصف قديم لـ`us-west1` كافتراضي وEU كباقة Pro (صُحِّح في §2.3).
- <a id="r14"></a>**[14]** Agentic Index — E2B: <https://agenticindex.io/vendors/e2b> — غياب خطوة موافقة بشرية داخل الجلسة.
- <a id="r15"></a>**[15]** Andrew.ooo — Sandbox network & secrets control (2026-11-16): <https://andrew.ooo/answers/best-agent-sandbox-platforms-network-secrets-management-2026/> — الجدار خارج microVM، `networkBlockAll`، `$200` مجانًا.
- <a id="r16"></a>**[16]** [`CELIA-MANUS-2027-RELEASE-READINESS-AR.md`](CELIA-MANUS-2027-RELEASE-READINESS-AR.md) §3 و§1.
- <a id="r17"></a>**[17]** [`docs/adr/0001-local-execution-isolation-ar.md`](adr/0001-local-execution-isolation-ar.md) §8.
- <a id="r18"></a>**[18]** [`CELASAY-EXECUTION-CONTRACT-V1-AR.md`](CELASAY-EXECUTION-CONTRACT-V1-AR.md).
- **سياق إضافي:** Thomas Metz, «Where does your AI agent's code run?» (2026-12-13): <https://dev.to/thomasmetz/where-does-your-ai-agents-code-run-sandboxes-and-data-residency-for-eu-teams-k7n> — الفرق بين Data Residency والولاية القضائية (CLOUD Act)؛ **ليست استشارة قانونية**.

> «ليست استشارة قانونية»: الوقائع أعلاه هي ما هو منشور في المصادر المذكورة بتاريخها، والبتّ القانوني في نقل البيانات والأسواق المستهدفة يبقى قرار المالك بعد مراجعة مختصة.
