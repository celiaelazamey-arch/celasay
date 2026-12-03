import type { Language } from '@/types/arena';

export interface VercelStatusResponse {
  configured?: boolean;
  state?: string;
  url?: string;
  error?: string;
}

export interface ResolvedVercelStatus {
  isLive: boolean;
  label: string;
  url: string | null;
}

/**
 * Resolves the UI status for Vercel deployment based strictly on a real
 * verification response from `/api/vercel`. Never claims "Live" without
 * `configured === true`, `state === 'READY'`, and a verified `url`.
 */
export function resolveVercelStatus(
  data: VercelStatusResponse | null,
  lang: Language
): ResolvedVercelStatus {
  if (
    data &&
    data.configured === true &&
    data.state === 'READY' &&
    typeof data.url === 'string' &&
    data.url.startsWith('https://')
  ) {
    return {
      isLive: true,
      label: lang === 'ar' ? `الإنتاج الحي نشط: ${data.url.replace(/^https?:\/\//, '')}` : `Production Live: ${data.url.replace(/^https?:\/\//, '')}`,
      url: data.url,
    };
  }

  return {
    isLive: false,
    label: lang === 'ar' ? 'تعذّر التحقق' : 'Unable to verify',
    url: null,
  };
}
