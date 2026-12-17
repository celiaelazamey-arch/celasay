import type { Language } from '@/types/arena';

/** User-safe message and a non-sensitive diagnostic code (never upstream text). */
export class AgentDisplayError extends Error {
  constructor(message: string, readonly detail: string) { super(message); }
}

export function presentAgentError(error: unknown, lang: Language): { message: string; detail: string } {
  if (error instanceof AgentDisplayError) return { message: error.message, detail: error.detail };
  const raw = error instanceof Error ? error.message : '';
  const http = /^HTTP ([1-5]\d\d)$/.exec(raw);
  if (http) {
    const status = Number(http[1]);
    let message = lang === 'ar' ? 'تعذّر إكمال الطلب. يرجى المحاولة مرة أخرى.' : 'Could not complete the request. Please try again.';
    if (status === 400 || status === 422) {
      message = lang === 'ar' ? 'تحقّق من طلبك وحاول مرة أخرى.' : 'Check your request and try again.';
    } else if (status === 403) {
      message = lang === 'ar' ? 'لا تملك صلاحية لهذا الإجراء.' : 'You do not have permission for this action.';
    } else if (status === 404) {
      message = lang === 'ar' ? 'تعذّر العثور على الخدمة المطلوبة. يرجى المحاولة لاحقًا.' : 'The requested service was not found. Please try again later.';
    }
    return { message, detail: `HTTP ${http[1]}` };
  }
  if (raw === 'stream-error') return {
    message: lang === 'ar' ? 'انقطع الرد قبل اكتماله. يرجى المحاولة مرة أخرى.' : 'The response was interrupted. Please try again.',
    detail: 'stream-error',
  };
  const network = /\b(ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND)\b/i.exec(raw);
  if (error instanceof TypeError || network || /network|fetch failed/i.test(raw)) return {
    message: network?.[1].toUpperCase() === 'ECONNREFUSED'
      ? (lang === 'ar' ? 'تعذّر الوصول إلى الخدمة. حاول بعد قليل، أو تحقّق من اتصالك إن استمرت المشكلة.' : 'Could not reach the service. Try again shortly, or check your connection if the problem persists.')
      : (lang === 'ar' ? 'تعذّر الاتصال. تحقّق من اتصالك بالإنترنت ثم حاول مرة أخرى.' : 'Could not connect. Check your internet connection and try again.'),
    detail: network ? network[1].toUpperCase() : 'network-error',
  };
  return {
    message: lang === 'ar' ? 'تعذّر إكمال الطلب. يرجى المحاولة مرة أخرى.' : 'Could not complete the request. Please try again.',
    detail: 'request-failed',
  };
}
