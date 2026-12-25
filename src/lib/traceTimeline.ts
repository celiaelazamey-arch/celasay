import type { ChatMessage, ChatSession } from '@/types/arena';

/**
 * الخط الزمني للتنفيذ (تبويب Timeline/Trace) — مبني على ما هو موجود فعلاً:
 * رسائل الجولة (`simulated`/`toolCalls`/`taskState`/`traceId`) وسجلّ الرقع
 * المطبَّقة (`appliedPatches`). لا يخترع أرقامًا ولا حالات: كل حقل مشتق من
 * بيانات مخزّنة، والوسوم الثلاثة بصِياغة الصدق المعتمدة في الواجهة.
 */
export type TraceStatus = 'simulated' | 'executed' | 'applied-unverified';

export interface TraceEntry {
  id: string;
  /** ISO timestamp — مصدر الترتيب الزمني. */
  at: string;
  status: TraceStatus;
  /** تسمية المزوّد/النموذج إن وُجدت (رسالة) أو عدّة الملفات (رقعة). */
  detail?: string;
  /** معرّف التتبّع حين يوفّره /api/agent. */
  traceId?: string;
  /** عدد خطوات الأدوات في الرسالة. */
  tools?: number;
  /** مجموع مدد خطوات الأدوات بالميلي ثانية (قياس مخزّن فعلي). */
  toolMs?: number;
  /** عدد الملفات في الرقعة المطبَّقة. */
  files?: number;
  /** حالة المهمة الموحدة للرسالة إن وُجدت. */
  taskState?: string;
}

function toolStats(msg: ChatMessage): { tools?: number; toolMs?: number } {
  const steps = msg.toolCalls;
  if (!steps || steps.length === 0) return {};
  const toolMs = steps.reduce((sum, step) => sum + (step.durationMs || 0), 0);
  return { tools: steps.length, toolMs };
}

/**
 * يبني الخط الزمني تصاعديًا (ترتيب التنفيذ): رسائل الوكيل ثم سجلّ الرقع،
 * مدموجة زمنيًا. حالة الرسالة:
 * - `simulated === false` → `executed` (استدعاء فعلي لنموذج خارجي).
 * - `simulated === true` → `simulated` (المحرك التجريبي المدمج).
 * - غائبة تمامًا → `executed` بمسار محلي (سجلّ محلي، لا محرّك تجريبي).
 * كل رقعة في `appliedPatches` → `applied-unverified`: مُطبَّقة بلا تشغيل اختبارات.
 */
export function buildTraceTimeline(
  session: Pick<ChatSession, 'messages' | 'appliedPatches'>
): TraceEntry[] {
  const entries: TraceEntry[] = [];

  for (const msg of session.messages) {
    if (msg.role !== 'assistant') continue;
    const { tools, toolMs } = toolStats(msg);
    entries.push({
      id: msg.id,
      at: msg.timestamp,
      // true = المحرك التجريبي؛ false أو غائب = مسار تنفيذ حقيقي (استدعاء
      // خارجي أو سجلّ محلي) — نفس معنى وسم الواجهة «LLM خارجي».
      status: msg.simulated === true ? 'simulated' : 'executed',
      detail: msg.modelLabel,
      traceId: msg.traceId,
      tools,
      toolMs,
      taskState: msg.taskState?.status,
    });
  }

  for (const [index, patch] of (session.appliedPatches ?? []).entries()) {
    entries.push({
      id: `patch-${index}-${patch.at}`,
      at: patch.at,
      status: 'applied-unverified',
      files: patch.files,
    });
  }

  entries.sort((left, right) => left.at.localeCompare(right.at));
  return entries;
}
