# حزمة تقييم للمشتري أو الشريك — `docs/compliance/`

- **لمن:** جهة تفكّر في شراء ترخيص تجاري أو الشراكة أو التخصيص (`LICENSE.md` §3)، أو مدقّق يفكّر نيابة عنها.
- **ما هذه الوثيقة:** خريطة **ادعاء → دليل → أمر يعيد إنتاجه → حدوده**. كل صف يمكنك فتحه وتشغيله بنفسك.
- **ما ليست:** ليست تدقيقًا معتمدًا، ولا تقرير اختراق، ولا استشارة قانونية.

> **القاعدة الحاكمة:** لا ادعاء هنا بلا ملف. وأي ادعاء لا يوجد له صف ليس ادعاءً مني.
>
> إشعارات الجهات الخارجية وبصمات مراجعة التراخيص: [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md) · [`thirdPartyLicenseAudit.json`](../evidence/thirdPartyLicenseAudit.json).

---

## 1. كيف تتحقق في 5 دقائق (بلا مفاتيح سرية ولا شبكة)

```bash
git clone https://github.com/celiaelazamey-arch/celasay && cd celasay
npm ci
npm test            # المتوقع: صفر فشل — العدد يطبعه Vitest، لا رقم ثابت في الأمر
npm run proof:retry # المتوقع: PASS — 2 passed, 0 failed
git diff --exit-code docs/evidence/retry-proof.json && echo "الدليل حتمي"
```

> آخر قياس: 2026-12-16 · النوع: **مُنفَّذ** · المصدر: `npm test` — اقرأ العدد
> المطبوع، ولا تُثبّته هنا؛ آخر لقطة مُؤرَّخة في [`ONE-PAGER.md`](../ONE-PAGER.md).
> العدد **المُعلَن** الثابت من نوع آخر يُقرأ من `node tools/readinessScore.mjs`،
> ولا يُقارن بعدد التنفيذ. الحارس: [`tests/liveDocNumbers.test.ts`](../../tests/liveDocNumbers.test.ts).

لا تحتاج `OPENAI_API_KEY` ولا `SUPABASE_SERVICE_ROLE_KEY` لذلك. الاختبارات تعمل على PGlite محلي وعلى `fetch` مُستبدل.

## 2. جدول الأدلة

| # | الادعاء | الدليل (ملف) | أمر إعادة الإنتاج | حدوده |
|---|---|---|---|---|
| 1 | الكتابة الجلسة **ذرّية واحدة**، وتُرفض كتابة غير المالك دون تغيير صف | `supabase/migrations/20261204000000_atomic_session_sync.sql` · `tests/supabaseAtomic.test.ts` | `npx vitest run tests/supabaseAtomic.test.ts` | PGlite محلي، لا Supabase حي |
| 2 | **إعادة المحاولة بعد ضياع الـ HTTP لا تكتب مرتين** (`claim`) | `tests/claimRetryThroughRoute.test.ts` · `docs/evidence/retry-proof.json` | `npm run proof:retry` | **النقل الشبكي محاكى**؛ لا TLS ولا وسيط |
| 3 | المفتاح **مقيّد بالفاعل**، وبصمة مختلفة ⇒ خطأ صريح لا نتيجة قديمة | `supabase/migrations/20261207000000_claim_idempotency.sql` · `tests/claimIdempotency.test.ts` | `npx vitest run tests/claimIdempotency.test.ts` | PGlite؛ لا سياسة احتياج/انتهاء للمفاتيح |
| 4 | عزل المستخدمين: **RLS مفعّل وصفر policies** على الجداول الحساسة | `tests/claimIdempotency.test.ts` (§ hardening) · `supabase/migrations/*` | `npx vitest run tests/claimIdempotency.test.ts` | يفحص المخطط المُنشأ محليًا؛ قد تختلف grants في نشر قائم |
| 5 | **كل مسار API محمي** بـ `requireUser` عدا سطح المصادقة | `src/app/api/**/route.ts` | `node tools/readinessScore.mjs` | 34/34 مسارًا + 7 مستثناة صراحةً (قياس 2026-12-16؛ الرقم مُولَّد لا منسوخ) |
| 6 | **فشل مغلق**: لا مسار بديل صامت عند تعطّل الخدمة الخارجية | `src/app/api/supabase/route.ts` · `tests/supabaseIsolation.test.ts` | `npx vitest run tests/supabaseIsolation.test.ts` | HTTP وauth مُستبدلان؛ لا يثبت عدم commit |
| 7 | **عقد موصّلات موحّد** عبر 5 موصّلات | `src/app/api/connectors/*/status/route.ts` | `find src/app/api/connectors -name route.ts` | حالة «غير مهيأ» تُعلن في `README.md` و`docs/ONE-PAGER.md` وقت القياس؛ لا عدد ثابت هنا لأن الإعداد بيد المالك |
| 8 | **مفاتيح المزودين من بيئة الخادم** (تُقرأ من env، لا من العميل) | `src/lib/models.ts` — دالة `serverKeyForProvider` · `AUDIT_2027` P0-3 | مراجعة الكود | `disable_signup=true` مُتحقَّق منه حيًا (2026-12-06) + تنظيف `uri_allow_list`؛ تحقق دوريًا عبر `npm run verify:owner-settings` |
| 9 | **عتبة الكاش الدلالي مقيسة** ومعروفة الثقب: فخّان متضادان يمرّان عند 0.92، وبوابة CI تمنع أي انحدار صامت | `tools/semanticLayerProbe.mjs` · `tests/fixtures/semanticLayerBaseline.json` · `docs/SEMANTIC-CACHE-THRESHOLD-AR.md` | `npm run gate:semantic` | 42 زوجاً مكتوبة يدوياً؛ لا رسائل مستخدمين حقيقية، ولا معدل خطأ إنتاجي |
| 10 | **حزمة معايير 2027 المصغّرة** (AgentDojo · ToolSandbox · MRCR): عزل الحقن، الصلاحيات الأدنى، الاسترجاع عبر جولات مشتتة | `evals/benchmarkSuiteTasks.json` · `tests/benchmarkSuite.test.ts` · `docs/evidence/benchmark-suite-report.json` | `npm run eval:benchmarks` | مصغّرات محلية حتمية بلا نموذج ولا شبكة: تقيس عقود النظام الدفاعية، ولا تُعدّ درجات المعايير الأصلية ولا جودة أي نموذج |
| 11 | **مصغّرات GAIA وτ-bench على حلقة الوكيل**: ترتيب خطوات متعدد، تغذية النتائج، خطة بلا انحراف، منع الأدوات والمسارات، كاشف التذبذب، ووسم الحقن | `evals/agentSuiteTasks.json` · `tests/agentSuite.test.ts` · `docs/evidence/agent-suite-report.json` | `npm run eval:agents` | تسع مهام بسكربت مُبرمَج عبر `runAgentLoop` الحقيقية: تقيس عقود النظام أثناء المهمة، ولا تُعدّ درجات GAIA/τ-bench ولا جودة أي نموذج |
| 12 | **مصغّر SWE-bench المعزول**: كاشف فشل←نجاح على مستودع مُجمَّع، عقد تطبيق رقعة (بصمة/نطاق/مسارات/حجم) بلا تنفيذ، وإثبات عزل العملية والمجلد | `evals/sweSuiteTasks.json` · `tests/sweSuite.test.ts` · `evals/fixtures/swe-mini/` · `docs/evidence/swe-suite-report.json` | `npm run eval:swe` | ثماني مهام على كود مُؤلَّف مسبقًا: الرقعة المرشحة تُعلَّم applied-unverified ولا تُشغَّل (قرار D1)، ولا نسبة نجاح SWE-bench ولا جودة نموذج |
| 13 | **مصغّرا RULER وFRAMES**: إبرة داخل ميزانية معلنة (8/32/128KB حرفية)، سلسلة خطوتين (ZULU←42)، مجاميع عدّية (7 علامات)، قوس نافذة `scanChars` (داخل مُتّجَه/خارج غير مُتّجَه/رمز خارج مُتّجَه)، واتحاد/نقص/دقة/مقاومة مشوّشات لثلاثة مصادر محلية | `evals/rulerFramesTasks.json` · `tests/rulerFramesSuite.test.ts` · `docs/evidence/ruler-frames-report.json` | `npm run eval:ruler-frames` | عشر مهام حتمية على نصوص مُولَّدة بلا نموذج وبلا شبكة وبلا مصادر خارجية (D4): لا درجة RULER/FRAMES ولا سلوك سياق طويل ولا جودة استرجاع إنتاجية |
| 14 | حالات الفراغ والتحميل والخطأ في الشات والاستوديو، وتسميات الوصول للأدوات، ومسار إنشاء أول ملف، مع حالات GitHub التحميل والخطأ | `src/components/AgentChatPanel.tsx` · `src/components/WorkspaceStudio.tsx` · `tests/phase2Ui.test.tsx` | `npx vitest run tests/phase2Ui.test.tsx tests/workspaceUi.test.tsx tests/workspaceStudioPatch.test.tsx tests/commandDeck.test.tsx` | اختبارات jsdom فقط: لا متصفح أو هاتف حقيقي، ولا تحقق بصري من RTL/التمرير، ولا شبكة أو مزوّد، ولا تغيير Auth أو D4 |

## 3. ما لا تثبته هذه الحزمة — بصراحة

1. **لا نشر حي:** لا يوجد إثبات لسلوك الشبكة الحقيقية (TLS، وسطاء، مهل) على Supabase/PostgREST.
2. **لا اختبار اختراق:** ولم يُجرَ مراجعة أمنية خارجية.
3. **لا قياس حمل أو أداء:** لا أرقام عن زمن الاستجابة تحت ضغط أو عن استهلاك التوكنات.
4. **لا امتثال تنظيمي:** لا GDPR/SOC2/ISO. الملفات تخدم مدقّقًا، ولا تُغني عن تدقيق.
5. **الحالة الحقيقية للمستودع:** Private vulnerability reporting كان **معطّلًا** وقت القياس، وTopics فارغة، وRuleset غير مطبّق (`docs/OWNER-SETTINGS.md` §الحالة المقاسة).

## 4. ما تشتريه — وما لا تشتريه

- **تشتري:** ترخيص استخدام وفق ما يكتبه المالك في العقد، مع أساس مُثبَت قابل لإعادة التحقق، ونطاق حدود مكتوب (أعلاه).
- **لا تشتري:** ضمانًا قانونيًا، ولا امتثالًا معتمدًا، ولا دعمًا مُتفقًا عليه (يُحدَّد في العقد لا هنا)، ولا حق إعادة توزيع (`LICENSE.md` §2).

## 5. طلب تقييم موسّع أو ترخيص

- **التقييم الموسّع** (بيئة معزولة + سيناريوهات إضافية + تقرير مكتوب): خدمة منفصلة بموجب `LICENSE.md` §3.
- **قناة التواصل:** نموذج `استفسار ترخيص تجاري` في تبويب Issues (`.github/ISSUE_TEMPLATE/licensing.yml`) لأي أمر غير سرّي، أو بريد المالك `celiaelazamey@gmail.com` عند الحاجة لخصوصية. لا يطلب أي منهما بيانات مالية.
- **ما لا يُقبل في أي قناة عامة:** أرقام محافظ أو هواتف، بيانات بطاقات، أو مفاتيح. الشروط المالية والفوترة تُدار خارج المستودع بعد اتفاق مكتوب، وأي بيانات من هذا النوع تُحذف بلا تنفيذ.
