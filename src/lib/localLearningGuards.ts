/**
 * G1 — حراس السلامة لحلقة التعلّم المحلية: اعتراض الشبكة الفعلي وقت
 * التشغيل + مسح التسريب الحساس وتدقيق العينات المنقّحة. مستخرجة حرفيًا
 * من `localLearningLoop.ts` (واجهة إعادة التصدير تبقى هناك).
 */

import { validateExperienceRecord } from '@/lib/learningCore';
import { createPiiVault, redactPii } from '@/lib/piiGuard';
import type { SanitizedLearningOutcome } from '@/lib/localLearningTypes';

export class LocalNetworkEgressForbiddenError extends Error {
  readonly code = 'local-loop-network-egress-forbidden';
  constructor(target: string) {
    super(`Outbound network egress forbidden inside local API-free loop (${target})`);
    this.name = 'LocalNetworkEgressForbiddenError';
  }
}

/**
 * يعترض فعلياً واجهات الاتصال الخارجي في وقت التشغيل (`fetch`, `WebSocket`) أثناء
 * تنفيذ المسار المحلي، بحيث يُرمى خطأ فوري إن حاول أي كود داخلي إجراء اتصال شبكي.
 */
export function runWithNetworkEgressBlocked<T>(fn: () => T): {
  result: T;
  blockedAttempts: number;
  guardMode: 'runtime-egress-trap';
} {
  let blockedAttempts = 0;
  const g = globalThis as Record<string, unknown>;
  const origFetch = g.fetch;
  const origWebSocket = g.WebSocket;
  const fetchDesc = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
  const wsDesc = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket');

  const canPatchFetch = !fetchDesc || fetchDesc.writable || Boolean(fetchDesc.set);
  const canPatchWs = !wsDesc || wsDesc.writable || Boolean(wsDesc.set);

  const trapFetch = (): never => {
    blockedAttempts += 1;
    throw new LocalNetworkEgressForbiddenError('fetch');
  };

  class TrapWebSocket {
    constructor() {
      blockedAttempts += 1;
      throw new LocalNetworkEgressForbiddenError('WebSocket');
    }
  }

  if (canPatchFetch) {
    g.fetch = trapFetch;
  }
  if (canPatchWs) {
    g.WebSocket = TrapWebSocket;
  }

  try {
    const result = fn();
    return {
      result,
      blockedAttempts,
      guardMode: 'runtime-egress-trap',
    };
  } finally {
    if (canPatchFetch) {
      g.fetch = origFetch;
    }
    if (canPatchWs) {
      g.WebSocket = origWebSocket;
    }
  }
}

// ---------------------------------------------------------------------------
// حارس البيانات الحساسة والأسرار المشدَّد + مدقق عينات السجلات المنقّحة
// ---------------------------------------------------------------------------

const EXTRA_SENSITIVE_PATTERNS: ReadonlyArray<{ code: string; re: RegExp }> = [
  { code: 'github-token-detected', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { code: 'github-fine-pat-detected', re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { code: 'aws-access-key-detected', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { code: 'slack-token-detected', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  {
    code: 'jwt-or-bearer-detected',
    re: /\bBearer\s+[A-Za-z0-9._-]{16,}\b|\bey[J][A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  },
  {
    code: 'url-query-credential-detected',
    re: /[?&](?:api_key|access_token|secret|auth|password|token)=[^&\s]+/i,
  },
  {
    code: 'private-os-user-path-detected',
    re: /(?:\/Users\/[A-Za-z0-9._-]+\/|\/home\/[A-Za-z0-9._-]+\/|[A-Za-z]:\\Users\\[A-Za-z0-9._-]+\\)/,
  },
];

export function scanTextForSensitiveLeakage(texts: readonly string[]): {
  clean: boolean;
  reasons: string[];
} {
  const reasonSet = new Set<string>();
  for (const text of texts) {
    const vault = createPiiVault();
    redactPii(text, vault);
    if (vault.total > 0) {
      reasonSet.add('pii-or-secret-detected');
    }
    for (const { code, re } of EXTRA_SENSITIVE_PATTERNS) {
      if (re.test(text)) {
        reasonSet.add(code);
      }
    }
  }

  const expCheck = validateExperienceRecord({
    taskId: 'exp-check-001',
    goal: texts[0] || 'local-check',
    skillUsed: 'local-exemplar-guard',
    constraints: ['offline-only'],
    actions: texts.slice(1),
    observations: texts,
    evidenceRefs: ['local:privacy-guard'],
    verification: { passed: true },
    failureClass: null,
    lessonCandidate: null,
    promotionStatus: 'pending_review',
  });
  if (!expCheck.ok) {
    for (const issue of expCheck.issues) {
      if (issue.includes('secret') || issue.includes('verbose-thought')) {
        reasonSet.add(issue);
      }
    }
  }

  const reasons = Array.from(reasonSet);
  return { clean: reasons.length === 0, reasons };
}

export interface SanitizedSampleAuditReport {
  passed: boolean;
  inspectedCount: number;
  leakedRecordIds: string[];
  findings: string[];
}

/**
 * يفحص عينة من سجلات الخبرة المنقّحة (`SanitizedLearningOutcome[]`) للتأكد من
 * خلوّ جميع حقولها المخزَّنة من أي محتوى خاص أو مسارات مستخدم أو أسرار.
 */
export function auditSanitizedOutcomeSample(
  sample: readonly SanitizedLearningOutcome[]
): SanitizedSampleAuditReport {
  const leakedRecordIds: string[] = [];
  const findings: string[] = [];

  for (const rec of sample) {
    const serialized = JSON.stringify(rec);
    const scan = scanTextForSensitiveLeakage([
      serialized,
      rec.provenanceRef,
      rec.recordId,
      rec.promptDigest,
    ]);
    // التحقق أن `promptDigest` بصمة سداسية عشرية قصيرة وليس نص مستخدم خاماً
    const validDigest = /^[0-9a-f]{8,64}$/i.test(rec.promptDigest);
    if (!scan.clean || !validDigest) {
      leakedRecordIds.push(rec.recordId);
      for (const r of scan.reasons) {
        findings.push(`${rec.recordId}:${r}`);
      }
      if (!validDigest) {
        findings.push(`${rec.recordId}:non-hex-prompt-digest`);
      }
    }
  }

  return {
    passed: leakedRecordIds.length === 0,
    inspectedCount: sample.length,
    leakedRecordIds,
    findings,
  };
}
