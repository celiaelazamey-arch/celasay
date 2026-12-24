/**
 * سجل تشغيلي مهيكل بسطر JSON واحد — نقطة العبور الوحيدة لسجلات الخادم
 * التي تُبث إلى stdout (منصات الاستضافة تجمعها). الحمولة مغلقة المحتوى:
 * الحدث والنتيجة وبيانات تشغيلية محدودة يمررها المتصل؛ وممنوع قطعًا تمرير
 * معرّفات مستخدمين أو رموز أو أي سر. فشل السجل (أو فشل تسلسل الحقول)
 * لا يُسقط الطلب أبدًا — يُبتلع صامتًا كما كان السلوك قبل هذا الاستخراج.
 */
export function logStructuredEvent(
  event: string,
  outcome: string,
  extra: Record<string, unknown> = {}
): void {
  try {
    console.log(
      JSON.stringify({
        at: new Date().toISOString(),
        event,
        outcome,
        ...extra,
      })
    );
  } catch {
    /* السجل لا يُسقط الطلب */
  }
}
