# تأطير المعاينة — `PREVIEW_FRAME_ANCESTORS`

**الافتراضي في الإنتاج:** الصفحة **لا تُؤطَّر من أي أصلٍ آخر**.
يرسل `src/proxy.ts` ترويسة `X-Frame-Options: SAMEORIGIN` وسياسة
`frame-ancestors 'self'` مع كل صفحة، و`/api/*` يبقى `frame-ancestors 'none'`.
لا شيء من هذا يتغيّر إن لم يُضبط المتغيّر أدناه.

**الاستثناء المقصود:** بيئة المعاينة (Arena وغيرها) تعرض التطبيق داخل iframe من
أصل مختلف (`https://<port>-<sandbox>.e2b.app`)، فيمنعه `SAMEORIGIN`. لتشغيل
المعاينة فقط:

```bash
PREVIEW_FRAME_ANCESTORS='https://*.e2b.app' npm run start
```

ما يحدث وقت الطلب:

| الحالة | `X-Frame-Options` | `frame-ancestors` |
|---|---|---|
| بلا متغيّر | `SAMEORIGIN` | `'self'` |
| `PREVIEW_FRAME_ANCESTORS='https://*.e2b.app'` | **غير مُرسَل** | `'self' https://*.e2b.app` |
| قيمة غير https (مثل `http://` أو `javascript:`) | `SAMEORIGIN` | `'self'` — تُرفض القيمة |

## لماذا لا يوجد في `next.config.mjs`

ترويسات `next.config.mjs` تُخبَز في `.next/routes-manifest.json` أثناء البناء،
فتتجمّد قيمتها عند زمن البناء ولا تصلح لقرار يعتمد على بيئة التشغيل. لذلك يملك
`src/proxy.ts` هذه الترويسة وحدها (مصدر حقيقة واحد)، ويُختبر السلوكان في
`tests/previewFrameAncestors.test.ts`:

- الافتراضي: `frame-ancestors 'self'` + `X-Frame-Options: SAMEORIGIN`.
- التفعيل: إضافة الأصل + حذف `X-Frame-Options` (وجوده يُبطل `frame-ancestors`).

## ما لا يفعله هذا المتغيّر

- لا يفتح CORS: `Access-Control-Allow-Origin` لا يُرسَل أبدًا من هذا التطبيق.
- لا يمسّ `/api/*` (`frame-ancestors 'none'` تبقى).
- لا يمسّ سياسة النصوص (`nonce` + `strict-dynamic`) ولا `connect-src`.
- لا يُفعَّل تلقائيًا في الإنتاج على Vercel: يحتاج ضبطًا صريحًا للمتغيّر.
