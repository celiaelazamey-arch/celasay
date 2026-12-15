# متابعة بنود التحوّل إلى منتج جاهز للإنتاج (15 بنداً)

> **القاعدة الحاكمة:** لا يُكتب «تم» لبند بلا (ملفات معدَّلة + اختبار/بوابة في الشجرة + أمر تحقق يمرّ + معيار قبول مُتحقق منه). ما لم يُنفَّذ يُصنَّف `planned` أو `untested-live` ولا يُخفى. عند تعارض، `docs/EXECUTION-PLAN.md` هو المرجع ويُدوَّن الالتقاء هنا.
> **آخر تحديث:** 2026-12-14 (الجلسة الحالية).

| # | البند | الحالة | الملفات | الاختبار / البوابة | أمر التحقق | معيار القبول |
|---|---|---|---|---|---|---|
| 1 | توحيد بيئات Supabase وإزالة الرابط الافتراضي المدمج | ✅ **منفَّذ (الكود والبوابة)** — التوحيد الفعلي على `fjvwinhmqrgpegcpkwwb` `planned` بيد المالك (§12-ب) | `src/lib/supabaseConfig.ts` (حذف الافتراضيين) · `tenantPolicy` · `supabaseBrowserAuth` · `api/health` (+`supabaseProject`) · مسارات `supabase`/`purge`/`leaderboard` · موصلات github/drive/notion · `arenaData` · `ConnectorsModal` · `postgrestProbe` | `tests/supabaseMandatory.test.ts` (يمسح `src/`: لا `DEFAULT_SUPABASE` · لا `yqzh…` · لا مضيف `.supabase.co` خارج `proxy.ts` · الفشل المغلق) + `tenantCore`/`browserAuth`/`productionIdentity` مُعدَّلة | `npx vitest run tests/supabaseMandatory.test.ts` · `grep -rn "yqzhgogmtscoqejuxplv" src/` = فارغ · `grep -rn "DEFAULT_SUPABASE" src/ tests/ tools/` = فارغ · `/api/health.supabaseProject` = نفس المعرّف في كل البيئات | معيار «`grep supabase.co` فارغ» **أُعيد تعريفه** (تعارض موثّق في §12-ب: وحش CSP + روابط لوحة التحكم) → المعيار البديل الثلاثي أعلاه |
| 2 | التسجيل الذاتي (self-signup): خطوة المالك + `tools/checkAuthConfig.mjs` + تحذير health | ✅ **منفَّذ** — قياس `disable_signup` عبر ال endpoint العام + كشف + أداة المالك | `src/lib/signupState.ts` (جديد: probe + TTL 5د + `null`=غير مقيس) · `src/app/api/health/route.ts` (+`checks.signupOpen` + `warnings`) · `tools/checkAuthConfig.mjs` (جديد) · `README.md` (خطوة المالك وإعادة صياغة الملاحظة الخاطئة) | `tests/signupOpen.test.ts` (جديد، 11 اختباراً: قراءة · فشل مغلق · بلا env بلا استدعاء · TTL · الحالات الثلاث للأداة · توصيل health بالحقول والتنبيه) | `npx vitest run tests/signupOpen.test.ts` · `node tools/checkAuthConfig.mjs; echo $?` · `curl -s celasay.vercel.app/api/health \| jq '{s:.checks.signupOpen,w:.warnings}'` | `signupOpen:false` يظهر في `/api/health` والتنبيه في `warnings` عند الإغلاق · الأداة: `0`=مفتوح `1`=مغلق/معطوب `2`=untested-live · خطوة الفتح في README |
| 3 | اختبار حي لمسار purge + `--update` في `surahquran_engine/` و`legends_mirror/` + `purge_preview` → `docs/real-verification-*.md` أو `untested-live` | `planned` | — | — | — | إمّا تقرير تحقق حيّ موقّع أو وسم `untested-live` صريح |
| 4 | `tools/syncSecretsToVercel.mjs` (مقارنة متغيّرات workflow مع Vercel) + بوابة CI | `planned` | — | — | — | البوابة تفشل عند أي انحراف بين القائمتين |
| 5 | `readinessScore` يقرأ مخرجات Vitest الحقيقية (`--reporter=json`) ويفشل عند فرق >5% | `planned` (الحالي: عدّ «معلن» ثابت كما في README:66) | — | — | — | الرقم المعلن = المقيَّذ فعلياً ±5% |
| 6 | بوابة CI: تطابق `.env.example` ⇄ ENV-MATRIX | `planned` | — | — | — | أي متغيّر جديد بلا سطر في الطرفين يوقف الدفع |
| 7 | تغطية ≥80% لـ`ssrfGuard.ts` و`rateLimit.ts` و`previewBundle.ts` و`api/supabase/route.ts` | `planned` | — | — | — | `npm run test:coverage` يحقق الحدّ الأدنى للأربع ملفات |
| 8 | إزالة/وسم الميزات الجزئية (council · Task Lifecycle · Evidence Provenance · `PURGE_OPS_ENABLED=false`) | `planned` | — | — | — | لا ميزة نصف مفعّلة بلا وسم صريح في الصفحة نفسها |
| 9 | فصل طبقة الثقافة إلى مستودع `celasay-culture` (`/learn/*`,`/quran`,`/legends`,`/system#*`, STATE-DOSSIER, nation_builder) | `planned` | — | — | — | البناء ينجح في المستودع الأساسي بدونها |
| 10 | `supabase/migrations/README.md`: حالة كل ترحيل + اختبار | `planned` | — | — | — | كل ملف ترحيل له صفّ حالة مطابق للواقع |
| 11 | تخزين دائم للجلسات (Redis/Supabase) + `DURABILITY-STORAGE-AR.md` + اختبار نسختين | `planned` | — | — | — | نسختان تحافظان على نفس الجلسة عبر إصلاح |
| 12 | إزالة كل القيم الحساسة الافتراضية من `src/` | `planned` (جزئي في [1]: روابط Supabase فقط) | — | — | — | مسح `src/` بلا مفاتيح/رموز/نماذج افتراضية |
| 13 | توحيد بوابات Python → `tools/gates/run-all.py` + `docs/GATES.md` | `planned` | — | — | — | أمر واحد يشغّل كل البوابات و`GATES.md` يصفها |
| 14 | `npm run setup`: مدقّق متغيّرات البيئة | `planned` | — | — | — | بدون المتغيّرات الإلزامية يفشل setup برسالة صريحة |
| 15 | صفحة `/license` مربوطة من `/` و`/system` | `planned` | — | — | — | الصفحة تُفتح من الروابطين وتعرض الرخصة كما في LICENSE.md |

## التقاء مع `docs/EXECUTION-PLAN.md`

- البنود **1 و2 و4** تتقاطع مع «الموجة الرابعة — بنود بيد المالك» (§4): فتح التسجيل، متغيّرات OAuth الأربع، ومشروع `celasay` في Vercel — لا نُكرّرها هنا كعمل مستقل؛ تنفيذها **من المالك** يوثَّق في `docs/OWNER-SETTINGS.md`.
- بنود **3 و5–15** لا تتعارض مع EXECUTION-PLAN؛ تُنفَّذ بالترتيب: [1]→[2]→[4] ثم [3][5][6][7][8] ثم [9][10][11][12] ثم [13][14][15].
