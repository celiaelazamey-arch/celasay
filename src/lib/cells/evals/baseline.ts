// Regression floor. Raise it deliberately; never lower it to make CI pass.
// intent: كان 0.85 منذ البذرة، ثم 0.925 بعد إصلاح أولوية أفعال الطلب وحارس
// النفي. المقيس الآن 0.950 (38/40؛ الفجوتان معجميتان: «اعمللي» و«مش فاهم»).
// الرقم هنا أدنى من المقيس بفارق 0.025 — هامش حالة واحدة — ولا يجوز خفضه.
export const BASELINE = { intent: 0.925, numbers: 1, normalize: 1 };
