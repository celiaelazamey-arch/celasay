# خطة فصل طبقة الثقافة → مستودع `celasay-culture` (البند [9])

> **الحالة:** ⚠️ **بدأ — الجزء غير المنفَّذ مُعلَن هنا بلا زوال.** المُنجَز:
> (1) هذا المستند بالمخزون المقاس والاقترانات الحاسمة؛ (2) حارس العزلة
> `tests/cultureIsolation.test.ts` الذي يُثبت أن الوصولات الثقافية أوراق صفر
> مستوردين خارج الثقافة (شرط القلع)؛ (3) أمر الأرشفة القابل للتكرار في §5.
> **غير المنفَّذ (planned):** إنشاء المستودع البعيد + القطع الفعلي — والقبول
> «البناء ينجح بدونها» **لم يتحقق بعد** ولا يُدَّعى.
>
> **تعارض مع EXECUTION-PLAN:** لا يوجد — EXECUTION-PLAN لا يذكر الفصل إطلاقاً
> (فُحص 2026-12-15)، فالنص الموجِّه هو البند [9] في الموجة الثالثة.

## 1) المخزون المقاس (المصدر: هذا الشجرة عند `b562793`)

| الطبقة | المسارات |
|---|---|
| مسارات الصفحات | `src/app/quran` · `src/app/legends` · `src/app/learn/*` (7) · `src/app/system` (مختلط — §3) |
| الوصولات + بياناتها | `src/lib/{aiHistory,aiRoadmap,elzeroJourney,legendLaws,legendsMirror,surahquran,neuralNetwork,rightTool}.ts` + `src/data/*.json` المقابلة |
| محركات البناء | `tools/{surahquran_engine,legends_mirror,ai_history_engine,ai_roadmap_engine,elzero_journey_engine,legend_laws_engine,neural_network_engine,right_tool_engine}.py` |
| اختباراتها | ملفات `tests/` المطابقة لـ`aiHistory\|aiRoadmap\|elzero\|legend\|learnHub\|neural\|quranPage\|rightTool\|surahquran\|systemPage` + `tests/test_*_labs.py` و`test_legends_mirror` و`test_surahquran_engine` و`test_system_completion_audit` |
| وثائقها | `docs/{QURAN-SOURCES,QURAN-CHARTER,QURAN-UNIT-EVALUATION,LEGENDS-MIRROR,*-PYTHON-MAGIC-AR}.md` + لقطات `docs/evidence/*` المطابقة |

**المحرّكات + لقطاتها + اختباراتها =75 ملفاً** في الأرشفة القابلة للتكرار (§5).

## 2) ما يتحرك في البوابة مع القطع (قائمة إغلاق إلزامية)

1. `tools/precommit.mjs` — خطوة `state dossier` و`nation_builder` (STATE-DOSSIER+svg ينتقلان).
2. `tools/auto_ship.py` — gate7 `nation_builder --write` + أي قراءة للدفتر.
3. `tools/gate.mjs` + `.github/workflows/ci.yml` — **الخطوتان معاً بالاسم نفسه** (حارس `gateCoverage` يفرض التطابق والترتيب).
4. `tests/{gateCoverage,precommit.test.mjs,repoConsistency,test_verification_report_guard}.py|ts` — توقّعات الدفتر/الخطوات.
5. `tools/capabilityTable.mjs` + `README.md` صفوف القدرات الثقافية (`capabilities:check` يفرض المطابقة).
6. `tools/nexus_map.py` + `src/data/nexusMap.json` + `tools/theories_gate.py` (مرساة المبادئ إن كانت ثقافية) + `tools/readinessScore` counts (يُعاد توليدها تلقائياً).
7. الصفحات والبطاقات: روابط `/quran`,`/legends`,`/learn`,`/system#…` من الواجهة الرئيسية ولوحة الإعدادات + `sitemap.ts`/`robots.ts`.

## 3) الاقترانات الحاسمة (مقيسة — تمنع قلعاً أعمى)

| الاقتران | المستوردون خارج الثقافة | الخلاصة |
|---|---|---|
| **`@/lib/quranCharter`** | `src/app/api/agent/route.ts` · `api/connectors/google-drive/route.ts` · `api/supabase/route.ts` · `src/app/page.tsx` · `src/lib/agentEngine.ts` | **ليس ثقافة** — الميثاق حوكمة المنتج. يبقى في الأساس، أو يُستخرج لاحقاً كحزمة مستقلة `@celasay/charter`. مقيَّضاً في `cultureIsolation.test.ts`. |
| **`@/lib/sunnah`** | `src/app/api/agent/route.ts` · `src/lib/offlineQueue.ts` | **ليس ثقافة** — يخدم الوكيل وطابور دون الاتصال. يبقى في الأساس. مقيَّضاً في الاختبار نفسه. |
| `src/app/system` | الصفحة ممزوجة: أدلة (`cvab/verify/eval`) + لوحات ثقافية | القطع = **قصّ اللوحات الثقافية فقط** (`#quran,#legends,#ai-history,…`) وإبقاء قسم الأدلة — لا حذف الصفحة. |

> حارس `tests/cultureIsolation.test.ts` يفرض: (أ) الورقية صفر-خارج-الثقافة
> للوصولات الثمانية؛ (ب) بقاء الاقترانين معلنين — فإن زال أحدهما سقط الحارس
> ووجب تحديث هذا القسم، وإن ظهر مستورد جديد لأي ورقة ثقافية سقط قبل البناء.

## 4) أمر الأرشفة + القبول (بعد القطع)

```bash
# 0) خطوة المالك: إنشاء المستودع (token التكامل رفض createRepository في الجلسة:
#    "Resource not accessible by integration" — أُثبت 2026-12-15):
gh repo create celiaelazamey-arch/celasay-culture --private

# 1) أرشفة الطبقة (مُجربة وناجحة عند إعداد §1 —75 ملفاً):
git archive HEAD <مسارات §1> | tar -x -C /path/to/celasay-culture

# 2) القطع في celasay حسب §2 ثم:
npm run build          # ← معيار القبول: البناء ينجح بدونها
npm test               # كل البوابات خضراء بعد حذف اختباراتها
node tools/envParity.mjs && node tools/readinessScore.mjs --json --execute
```

**معيار القبول النصي للبند:** «البناء ينجح في المستودع الأساسي بدونها» —
يتحقق عند: `npm run build` أخضر بعد القطع الكامل §2، ويُسجَّل هنا بتاريخه.

## 5) التسليم المُنجَز في هذه الجلسة

- ✅ `tests/cultureIsolation.test.ts` (شرط القلع مفروض كبوابة).
- ✅ هذا المستند (مخزون + اقترانات + قائمة إغلاق + أوامر قبول).
- ⏸️ إنشاء `celasay-culture` — **خطوة مالك** (الدليل: رفض `gh` أعلاه).
- ⏸️ القطع الكامل — `planned`؛ **لا «تم» قبل `npm run build` أخضر بدونها**.
