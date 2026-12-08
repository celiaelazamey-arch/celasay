// Regression floor. Raise it deliberately; never lower it to make CI pass.
// intent: كان 0.85 منذ البذرة. بعد إصلاح أولوية أفعال الطلب وحارس النفي
// (2026-12-07) صار المقيس 0.925 (37/40، والفشل الثلاثة فجوات معجم لا أخطاء
// نية). الرقم هنا أدنى من المقيس بهامش حالة واحدة، ولا يجوز خفضه.
export const BASELINE = { intent: 0.9, numbers: 1, normalize: 1 };
