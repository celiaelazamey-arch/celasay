'use client';

import React from 'react';
import { AlertTriangle, ShieldQuestionMark, GitCompareArrows, XCircle } from 'lucide-react';
import type { Language } from '@/types/arena';

/**
 * شارة حراس الحلقة.
 *
 * **المشكلة التي تحلّها:** الحلقة تُصدر إنذاراتها كأسطر نصية في
 * `terminalOutput` (`⚠ stale-state write`, `⚠ plan drift`, `⚠ loop-oscillation`,
 * `⚠ plan shadow`). تلك الأسطر تُخزَّن في `terminalLogs` وتُعرض **داخل تبويب
 * المحطة** — أي أن المستخدم قد يقرأ ردًّا «ناجحًا» ولا يعلم أن الحارس أعلن خطرًا.
 * الحارس الذي لا يُرى في مكان القرار لا يحمي أحدًا.
 *
 * **ثلاث قواعد:**
 * 1. **لا شارة بلا سطر حقيقي.** تُشتق من نص السجل نفسه لا من عدد يمرّره الخادم،
 *    فلا يمكن أن تعرض «محروس» بينما السجل نظيف.
 * 2. **العدد يُقرأ، لا يُلوَّن فقط.** «2 إنذار» أوضح من أيقونة صفراء.
 * 3. **«لا شيء» ليست «آمن».** غياب السطر يعني «لم يُرصد»، لا «فُحص ونجح».
 */

export interface LoopGuardFlags {
  staleChanged: number;
  staleUnverified: number;
  planDrift: number;
  oscillation: number;
  planShadow: number;
}

/** يستخرج الحراس من سطور السجل — دالة نقية، قابلة للاختبار وحدها. */
export function extractLoopGuardFlags(lines: readonly string[]): LoopGuardFlags {
  const flags: LoopGuardFlags = {
    staleChanged: 0,
    staleUnverified: 0,
    planDrift: 0,
    oscillation: 0,
    planShadow: 0,
  };
  for (const line of lines) {
    if (!line.startsWith('⚠')) continue;
    if (line.includes('stale-state write [changed]')) flags.staleChanged += 1;
    else if (line.includes('stale-state write')) flags.staleUnverified += 1;
    else if (line.includes('plan drift')) flags.planDrift += 1;
    else if (line.includes('loop-oscillation')) flags.oscillation += 1;
    else if (line.includes('plan shadow')) flags.planShadow += 1;
  }
  return flags;
}

/**
 * يقتطع أسطر الحراس من `terminalOutput` لرسالة واحدة.
 *
 * تُستدعى عند حدود الواجهة حيث يصل الرد. الفلترة بعلامة `⚠` وحدها مقصودة:
 * الحلقة تسبق كل إنذاراتها بها، والسجل النظيف يعطي مصفوفة فارغة ⇒ لا شارة.
 */
export function guardLinesFrom(terminalOutput: unknown): string[] | undefined {
  if (!Array.isArray(terminalOutput)) return undefined;
  const lines = terminalOutput.filter(
    (line): line is string => typeof line === 'string' && line.startsWith('⚠')
  );
  return lines.length > 0 ? lines : undefined;
}

export function hasAnyGuardFlag(flags: LoopGuardFlags): boolean {
  return (
    flags.staleChanged > 0 ||
    flags.staleUnverified > 0 ||
    flags.planDrift > 0 ||
    flags.oscillation > 0 ||
    flags.planShadow > 0
  );
}

export default function LoopGuardBadges({
  lines,
  lang,
}: {
  /** أسطر سجل الحلقة لهذه الرسالة تحديدًا. */
  lines: readonly string[];
  lang: Language;
}) {
  const ar = lang === 'ar';
  const flags = extractLoopGuardFlags(lines);
  if (!hasAnyGuardFlag(flags)) return null;

  // التوتر الحقيقي: [changed] دليل على كتابة على حالة قديمة، أما
  // [unverified-basis] فتحفّظ الحارس لا حكمًا — فيُعرض بلون مختلف. دمجهما في
  // عدّاد واحد يجعل التحفّظ يبدو مثل الخطر، وهو تزييف للإشارة.
  const items: {
    key: string;
    label: string;
    title: string;
    tone: string;
    Icon: typeof AlertTriangle;
  }[] = [];

  if (flags.staleChanged > 0) {
    items.push({
      key: 'stale-changed',
      label: ar
        ? `${flags.staleChanged} كتابة على حالة قديمة`
        : `${flags.staleChanged} stale-state write(s)`,
      title: ar
        ? 'أعلن النموذج بصمة أساس مخالفة لما قرأه — دليل على تعديل بُني على نسخة قديمة'
        : 'The model declared a basis fingerprint that contradicts what it read — evidence of an edit built on an outdated copy',
      tone: 'bg-brand-red-500/15 text-brand-red-600 dark:text-brand-red-400',
      Icon: XCircle,
    });
  }
  if (flags.staleUnverified > 0) {
    items.push({
      key: 'stale-unverified',
      label: ar
        ? `${flags.staleUnverified} أساس غير معلن`
        : `${flags.staleUnverified} unverified basis`,
      title: ar
        ? 'لم يُعلن النموذج البصمة التي بنى عليها الكتابة — إنذار تحفّظي، لا جزم بخطأ'
        : 'The model did not declare which content it built on — a conservative warning, not proof of error',
      tone: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
      Icon: ShieldQuestionMark,
    });
  }
  if (flags.planDrift > 0) {
    items.push({
      key: 'plan-drift',
      label: ar ? `${flags.planDrift} انحراف خطة` : `${flags.planDrift} plan drift`,
      title: ar
        ? 'ما أعلنه النموذج كخطة يخالف ما نفّذه فعلًا'
        : 'The plan the model declared diverges from what it executed',
      tone: 'bg-orange-500/15 text-orange-700 dark:text-orange-400',
      Icon: GitCompareArrows,
    });
  }
  if (flags.oscillation > 0) {
    items.push({
      key: 'oscillation',
      label: ar ? `تذبذب ${flags.oscillation}` : `oscillation ${flags.oscillation}`,
      title: ar
        ? 'رصدت الحلقة عودة إلى خطوة سابقة بلا معلومة جديدة فأوقفت الاستنزاف'
        : 'The loop detected a return to an earlier step with no new information and stopped the churn',
      tone: 'bg-violet-500/15 text-violet-600 dark:text-violet-400',
      Icon: AlertTriangle,
    });
  }
  if (flags.planShadow > 0) {
    items.push({
      key: 'plan-shadow',
      label: ar ? `${flags.planShadow} ملاحظة ظل` : `${flags.planShadow} shadow note(s)`,
      title: ar
        ? 'ملاحظات من فحص الخطة في وضع الظل — الإبلاغ مفعّل والحظر غير مفعّل'
        : 'Notes from the plan check in shadow mode — reporting is on, blocking is off',
      tone: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
      Icon: ShieldQuestionMark,
    });
  }

  return (
    <span data-testid="loop-guard-badges" className="inline-flex flex-wrap items-center gap-1">
      {items.map(({ key, label, title, tone, Icon }) => (
        <span
          key={key}
          data-testid={`guard-${key}`}
          title={title}
          className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-semibold whitespace-nowrap ${tone}`}
        >
          <Icon className="w-2.5 h-2.5" />
          {label}
        </span>
      ))}
    </span>
  );
}
