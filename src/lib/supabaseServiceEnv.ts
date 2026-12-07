/**
 * بيئة Supabase للخدمة — مصدر واحد لكل ميزات الخادم (كاش الاستجابات، طابور
 * الوضع غير المتصل). أي ميزة تحتاج `service_role` تقرأ من هنا، فلا تتفرّع
 * أسماء المتغيّرات أو منطق التطبيع بين الملفات.
 */
export interface SupabaseServiceEnv {
  url: string;
  serviceKey: string;
}

export function resolveServiceEnv(
  env: Record<string, string | undefined> = process.env
): SupabaseServiceEnv | null {
  const url = (env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceKey) return null;
  return { url, serviceKey };
}
