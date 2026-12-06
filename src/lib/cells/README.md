# arabic-normalizer

مكتبة TypeScript صغيرة لمعالجة العربية بقواعد حتمية. بلا نموذج ذكاء اصطناعي، بلا تكلفة، بلا اعتماديات تشغيل.

## ماذا تفعل

| الوظيفة | مثال | الناتج |
|---|---|---|
| توحيد النص | `normalizeArabic("مُحَمَّد أحمد ٢٠٢٧")` | `محمد احمد 2027` |
| بحث مرتّب | `rank(items, "مدرسة")` | فهارس مرتبة بالصلة |
| نية الرسالة | `detectIntent("الموقع مش شغال")` | `fix` |
| رقم منطوق | `parseSpokenNumber("ميتين وخمسين")` | `250` |
| مبلغ من نص | `extractAmount("دفعت ٥ الاف جنيه")` | `5000` |

المخرجات أعلاه من تشغيل فعلي لـ `examples.ts`.

## تجربة سريعة

في الحزمة المستقلة:

```bash
npm i -D tsx
npx tsx examples.ts
npm test          # الاختبارات
npm run typecheck # فحص الأنواع
```

داخل مستودع celasay الجناح مدمج في التطبيق (المدخل `@/lib/cells`، بلا tsx):
مخرجات `examples.ts` أعلاه مثبتة حرفيًا في `tests/arabicExamples.test.ts`،
والبوابات هي `npm test` و`npm run typecheck` على مستوى المستودع.
ملاحظة دمج: `package.json` و`tsconfig.json` الخاصان بالحزمة يعيشان في أصلها
المستقل؛ هنا يسري ترخيص المستودع وإعداده، ودور `mod.ts` يقوم به `index.ts`.

## الاستخدام

```ts
import { detectIntent, createIntentDetector, ALL_PACKS } from "./index";

detectIntent("عايز ابني صفحة");                    // { intent: "build", ... }
createIntentDetector(ALL_PACKS)("ابغى صفحة");       // يشمل الخليجي والشامي
```

كخلية: `import { arabicCell } from "./cell"`. كأدوات MCP: `import { tools, callTool } from "./mcp"`.

## متى تستخدمها

- فرز الرسائل قبل استدعاء نموذج، لتوفير الحصة.
- بحث في أسماء وعناوين عربية تختلف إملاءً.
- قراءة مبالغ منطوقة في رسائل صوتية منسوخة.

## متى لا تستخدمها

- فهم المعنى أو السياق. هي تطابق كلمات فقط.
- ترجمة أو توليد نص.
- جمل بلا كلمة مفتاحية. النتيجة `unknown`، وهذا سلوك مقصود.

## حدود معروفة

انظر `LIMITATIONS.md`.

## المساهمة

انظر `CONTRIBUTING.md`.
