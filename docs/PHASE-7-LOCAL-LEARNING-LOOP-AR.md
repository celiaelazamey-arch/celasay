# المرحلة السابعة (`Phase 7`) — حلقة تعلّم محلية خوارزمية بلا API (`Local API-Free Verified Learning Loop`)

**حالة الفرع والنشر (دقة الإبلاغ):**
- **الإنتاج الفعلي على `main`:** `8ebe5cef897c2201b7e8eae3f5d303563b14784f` (`PR #200` مدمج ومنشور).
- **هذه المرحلة (`PR #201`):** مفتوحة للمراجعة على فرع `arena/0fde5cdf-celasay` (فحص المعاينة فقط؛ **لم تدخل `main` ولم تُنشر كإصدار إنتاجي بعد**).

**الوحدات المتكاملة:** `src/lib/localLearningLoop.ts` · `src/lib/learningCore.ts` · `src/lib/semanticMemory.ts` · `src/lib/repoRetrieval.ts` · `src/lib/patchProposal.ts` · `src/lib/piiGuard.ts` · `src/lib/agentEngine.ts`.

---

## ١. تحرير المصطلح وحدود المصنّف ذي 128 بُعداً

منعاً لأي خلط منهجي بين **توجيه الأدوات** و**التعلّم اللغوي التوليدي**:
- المصنّف المحلي `LocalSpecialistClassifier` ذو 128 بُعداً موسوم برمجياً في البنية والتقارير بالوصف الصريح:
  - `capabilityClass: 'non-generative-tool-router'`
  - `generativeReasoningTrained: false`
- وظيفته منحصرة في **تصنيف فئة المهمة واختيار الأداة المحلية المناسبة** عندما لا تحسم القواعد المعجمية الصريحة نوع الطلب؛ وهو **لا يولّد نصوصاً ولا يتعلّم مهارات استدلال لغوي حر**.

---

## ٢. الضوابط الأربعة المشروطة ونتائج التحقق التجريبي

### الضابط الأول — عزل الشبكة الفعلي في بيئة التشغيل وطبقة المقابس (`Runtime & Socket Egress Lock`)
- لا يعتمد النظام على العدّاد `externalApiCalls: 0` وحده، بل يلفّ التنفيذ المحلي (`runLocalAlgorithmicTurn`) والتدريب الدفعي (`trainAndEvaluateLocalSpecialistBatch`) داخل **`runWithNetworkEgressBlocked`** الذي يعترض فعلياً `globalThis.fetch` و`globalThis.WebSocket` ويرمي فوراً الاستثناء `LocalNetworkEgressForbiddenError` (`local-loop-network-egress-forbidden`).
- يتحقق الاختبار `Gate A` في `tests/localLearningLoop.test.ts` على أربع طبقات متزامنة:
  1. فحص ثابت لمصدر `src/lib/localLearningLoop.ts` يثبت خلوّه التام من استيراد `http`, `https`, `net`, `tls`, `dns`, `undici`, `llmTransport`.
  2. حقن محاولة اتصال داخل `runWithNetworkEgressBlocked` والتثبّت من رمي `LocalNetworkEgressForbiddenError`.
  3. عملية Node فرعية معزولة تغلق `net.Socket.prototype.connect`, `tls.connect`, `http.request`, `https.request`, `dns.lookup`.
  4. تشغيل فعلي للدالة `runBuiltinAgent` مع استبدال دوال المقابس وDNS في وقت التشغيل (`osLayerBlockedCount === 0`, `networkGuardMode === 'runtime-egress-trap'`).

### الضابط الثاني — العزل رباعي الطبقات لحزمة `Holdout` (`verifyHoldoutIsolation`)
يرفض `verifyHoldoutIsolation` الدفعة فوراً (`disjointVerified: false`, `promotionVerdict: 'reject'`, `trainedSpecialist: null`) عند رصد أيٍّ من صور التسرب الأربع:
1. **`exact-id-overlap`:** تطابق معرّف المثال مع معرّف حالة التقييم.
2. **`same-project-or-source-group`:** اشتراك حالة التقييم مع مثال تدريب في نفس المشروع أو مصدر البيانات (`sourceGroup`) حتى لو اختلفت الصياغة كلياً.
3. **`stem-near-duplicate`:** تشابه معجمي جذعي مرتفع (`stem Jaccard > 0.55`) يكشف إعادة الصياغة السطحية.
4. **`semantic-near-duplicate`:** تشابه متجهي مرتفع (`cosine > 0.82`).

### الضابط الثالث — القياس التفصيلي لكل فئة مقابل خط الأساس وسلوك الرجوع عند انخفاض الثقة
- يتحقق `classifyLocalTask` من `confidence >= minConfidence` (`0.22`) و`margin >= minMargin` (`0.05`). عند الإخلال بأحدهما يتراجع صراحةً (`classifiedBy: 'low-confidence-fallback'`, `lowConfidenceFallbackApplied: true`) إلى المسار المحافظ الحتمي دون مغامرة بتعديل ملف أو أداة خاطئة.
- نتائج حزمة `Holdout` المعزولة (`15` حالة عبر `15` مجموعة مصدر مستقلة، `3` حالات لكل فئة):

| الفئة (`LocalTaskKind`) | العدد (`N`) | `F1` خط الأساس (قواعد فقط) | `F1` المصنّف المتخصص | الفرق (`ΔF1`) | إصابة استرجاع الأمثلة (`Recall Hit Rate`) | مرات الرجوع المحافظ (`Fallback`) |
|---|---:|---:|---:|---:|---:|---:|
| `calculation` | `3` | `1.0000` | `1.0000` | `0.0000` | `—` (أداة حتمية مباشرة) | `0` |
| `workspace-search` | `3` | `0.5000` | `1.0000` | `+0.5000` | `0.5000` (`1/2`) | `0` |
| `code-edit` | `3` | `0.5000` | `1.0000` | `+0.5000` | `0.5000` (`1/2`) | `0` |
| `question` | `3` | `1.0000` | `1.0000` | `0.0000` | `1.0000` (`2/2`) | `3` (رجوع آمن لقواعد الأسئلة) |
| `other` | `3` | `0.6000` | `1.0000` | `+0.4000` | `—` (خارج النطاق) | `3` (رجوع آمن لإعلان الحدود) |
| **الإجمالي (`Holdout`)** | **`15`** | **`73.33%`** | **`100.00%`** | **`+26.67%`** | **`66.67%` (`4/6`)** | **`40.00%` (`6/15`)** |

> **قيد منهجي صريح على حجم العينة ونطاق الادعاء:** نتيجة `100.00% F1` المرصودة أعلاه مقيسة على عينة أولية صغيرة مكوّنة من **`15` حالة فقط (`3` حالات لكل فئة)**. تُعامل هذه النتيجة بوصفها **إشارة أولية اتجاهية (`Preliminary Directional Signal`)** على سلامة منطق التوجيه المحلي واسترجاع الخبرات الموثّقة، **لا قياساً إحصائياً كافياً للتعميم الواسع ولا دليلاً على تفوق عام أو تدريب نموذج توليدي**؛ ويلزم الاستمرار في توسيع حزمة `Holdout` بحالات مستقلة من مشاريع ومصادر جديدة.

### الضابط الرابع — مراجعة عينة السجلات المنقّحة (`Sanitized Sample Audit`)
- يجمع `scanTextForSensitiveLeakage` بين `piiGuard.ts` و`learningCore.ts` وبين أنماط مفاتيح المزودين، وتوكنات GitHub وAWS وSlack، وتوكنات `Bearer`/JWT، وبيانات الاعتماد في عناوين URL (`?api_key=...`)، ومسارات المستخدم الخاصة في نظام التشغيل (`/Users/...`, `/home/...`, `C:\Users\...`).
- يُقتطع `promptDigest` إلى بصمة سداسية عشرية ثابتة الطول (`16` محرفاً فقط دون إلحاق طول النص الأصلي) منعاً لتسريب بصمة طول المدخلات الخاصة.
- عينة فعلية مفحوصة عبر `auditSanitizedOutcomeSample` (`passed: true`, `inspectedCount: 8`, `leakedRecordIds: []`, `findings: []`) بعد تمرير مدخلات اختبار تحوي مفاتيح سرية وبريداً إلكترونياً وهاتفاً ومسارات نظام خاصة:

```json
{
  "recordId": "loc-dfb10855186abdc0-1",
  "promptDigest": "dfb10855186abdc0",
  "taskKind": "other",
  "solverUsed": "honest-local-boundary",
  "testsPassed": false,
  "userAccepted": null,
  "durationMs": 0,
  "resources": {
    "cpuSteps": 1,
    "memoryBytes": 586,
    "externalApiCalls": 0,
    "networkGuardMode": "runtime-egress-trap",
    "blockedEgressAttempts": 0
  },
  "securityPassed": true,
  "privacyPassed": true,
  "provenanceRef": "solver:honest-local-boundary",
  "exemplarIdUsed": null,
  "reward": 0
}
```

---

## ٣. أوامر التحقق الآلي

```bash
npx vitest run tests/localLearningLoop.test.ts
npm test
```
