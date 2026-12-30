import { createHash } from 'node:crypto';

import { canonicalJson } from '@/lib/canonicalJson';
import {
  reviewWithMakerChecker,
  type MakerCheckerBlockReason,
  type MakerCheckerClient,
} from '@/lib/makerChecker';
import { verifyPlan, type PlanStep, type ToolContract } from '@/lib/planVerifier';
import { sanitizeWorkspacePath } from '@/lib/workspace';

/**
 * بوابة الكتابة المرخّصة (الموجة 3 — طبقة AI Agent): أول أداة ذات أثر داخل
 * الحلقة، محكومة بثلاث بوابات معلنة قبل أي تطبيق:
 *
 * 1. **Dry-run ساكن:** تُبنى خطوات خطة (`write_workspace_file` لكل ملف) وتُفحص
 *    بـ`verifyPlan` مقابل العقد أدناه — أداة معروفة، معاملات مطلوبة، مسارات
 *    معقّمة. مجموعة الموافقات في هذه الخطوة افتراضية (`grantedApprovals`
 *    كاملة) لعزل الصلاحية التركيبية فقط؛ هي لا تُخوّل شيئًا.
 * 2. **Maker–Checker مستقل:** مراجعة ثانية على بصمات المحتوى (لا المحتوى
 *    الخام): مسار + طول + SHA-256 لكل ملف. الرفض أو أي شك ⟵ حظر كامل
 *    (`reviewWithMakerChecker` فاشل-مغلق بطبيعته).
 * 3. **إثبات مربوط:** `snapshotHash` على المجموعة المطبّقة فعلًا (مسار +
 *    بصمة محتوى) مع `traceId` التشغيل — أي تطبيق لاحق بلا هذه البصمة بات
 *    مكشوفًا بالمقارنة.
 *
 * **الحدود الصلبة:** الكتابة داخل مساحة العمل الحالية فقط (نفس `files`
 * المغلّف النهائي القائم — لا شبكة، لا أوامر، لا موصّلات). أي أثر خارجي
 * يبقى محجوبًا بشروط عزل موثّقة في
 * `docs/TASK-DOSSIER-TRUSTED-RUNNER-DESIGN-AR.md` — هذه البوابة لا تفتحه.
 *
 * العلم `FF_EXEC_TOOLS=on` يفعّل البوابة في الحلقة؛ غيابه = كتابات المغلّف
 * النهائي تمر كما اليوم بلا بوابة إضافية (المسار السابق حرفيًا).
 */

export const EXEC_TOOLS_FLAG_ENV = 'FF_EXEC_TOOLS';
/** مفعّل فقط بالقيمة الحرفية `on` — مطفأ افتراضيًا (نفس نمط أعلام FF_). */
export function isExecToolsEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return (env.FF_EXEC_TOOLS || '').trim().toLowerCase() === 'on';
}

export const WORKSPACE_WRITE_TOOL_NAME = 'write_workspace_file' as const;

/**
 * عقد أداة الكتابة الأولى: أثر مساحة عمل، موافقة إلزامية، قابل للتراجع
 * (الكتابة تستبدل ملفًا في مساحة العمل فيُسترد الأصل من `currentFiles`).
 */
export const WORKSPACE_WRITE_CONTRACT: ToolContract = {
  name: WORKSPACE_WRITE_TOOL_NAME,
  permission: 'WRITE_SAFE',
  requiredParams: ['path', 'content'],
  effect: 'write-workspace',
  requiresApproval: true,
  reversible: true,
};

export interface ProposedWorkspaceWrite {
  path: string;
  content: string;
}

export type WriteGateBlockReason = 'dry-run-invalid' | MakerCheckerBlockReason;

/** إثبات البوابة — يُرفق بنتيجة الحلقة (`AgentTurnResult.writeGate`). */
export interface WriteGateProof {
  tool: typeof WORKSPACE_WRITE_TOOL_NAME;
  /** traceId تشغيل الحلقة الذي مرّت به الكتابات. */
  traceId: string;
  dryRunValid: boolean;
  checkerAllowed: boolean;
  checkerFingerprint: string | null;
  blockReason: WriteGateBlockReason | null;
  planProblems: string[];
  /** بصمة المجموعة المطبّقة (SHA-256 على JSON قانوني)؛ `''` عند الحظر. */
  snapshotHash: string;
  appliedPaths: string[];
  blockedPaths: string[];
}

export interface WriteGateOutcome<T extends ProposedWorkspaceWrite> {
  allowed: boolean;
  applied: T[];
  proof: WriteGateProof;
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/**
 * Dry-run: خطوات خطة تركيبية لكل كتابة مقترحة. الموافقات الممنوحة هنا
 * افتراضية لعزل الفحص التركيبي — التخويل الحقيقي هو حكم الـChecker لاحقًا.
 */
export function planWorkspaceWrites(writes: readonly ProposedWorkspaceWrite[]): {
  steps: PlanStep[];
  valid: boolean;
  problems: string[];
} {
  const steps: PlanStep[] = writes.map((write, i) => ({
    stepId: `write-${i + 1}`,
    toolName: WORKSPACE_WRITE_TOOL_NAME,
    params: { path: write.path, content: write.content },
    dependsOn: [],
  }));
  const result = verifyPlan(
    steps,
    [WORKSPACE_WRITE_CONTRACT],
    new Set(steps.map((step) => step.stepId))
  );
  return {
    steps,
    valid: result.valid,
    problems: result.problems.map((problem) => `${problem.code}:${problem.stepId}`),
  };
}

/**
 * البوابة الكاملة: تعقيم مسارات ← dry-run ← Maker–Checker ← بصمة لقطة.
 * فاشلة-مغلقة: أي خطوة مشكوك فيها تفرّغ المطبَّق كليًا (`applied: []`)
 * مع سبب معلن — لا تطبيق جزئي صامت.
 */
export async function gateWorkspaceWrites<T extends ProposedWorkspaceWrite>(input: {
  writes: readonly T[];
  checker: MakerCheckerClient;
  traceId: string;
  signal?: AbortSignal;
}): Promise<WriteGateOutcome<T>> {
  const baseProof: Omit<WriteGateProof, 'dryRunValid' | 'checkerAllowed' | 'blockReason' | 'planProblems' | 'snapshotHash' | 'appliedPaths' | 'blockedPaths'> = {
    tool: WORKSPACE_WRITE_TOOL_NAME,
    traceId: input.traceId,
    checkerFingerprint: null,
  };

  // 1) تعقيم المسارات بنفس دالّة المحرك القائمة؛ مسار فاسد = حظر المعلن.
  const sanitized: T[] = [];
  const blockedPaths: string[] = [];
  for (const write of input.writes) {
    const clean = sanitizeWorkspacePath(write.path);
    if (!clean || typeof write.content !== 'string') {
      blockedPaths.push(typeof write.path === 'string' ? write.path : '(invalid)');
      continue;
    }
    sanitized.push({ ...write, path: clean });
  }
  if (blockedPaths.length > 0) {
    return {
      allowed: false,
      applied: [],
      proof: {
        ...baseProof,
        dryRunValid: false,
        checkerAllowed: false,
        blockReason: 'dry-run-invalid',
        planProblems: blockedPaths.map((path) => `INVALID_PATH:${path}`),
        snapshotHash: '',
        appliedPaths: [],
        blockedPaths,
      },
    };
  }

  // 2) Dry-run تركيبي قبل أي مراجعة نموذج — الخطأ الرخيص يُكتشف مجانًا.
  const dryRun = planWorkspaceWrites(sanitized);
  if (!dryRun.valid) {
    return {
      allowed: false,
      applied: [],
      proof: {
        ...baseProof,
        dryRunValid: false,
        checkerAllowed: false,
        blockReason: 'dry-run-invalid',
        planProblems: dryRun.problems,
        snapshotHash: '',
        appliedPaths: [],
        blockedPaths: sanitized.map((write) => write.path),
      },
    };
  }

  // 3) Maker–Checker على بصمات المحتوى فقط — لا نصوص ملفات تصل المدقق.
  const verdict = await reviewWithMakerChecker({
    toolName: WORKSPACE_WRITE_TOOL_NAME,
    args: {
      writes: sanitized.map((write) => ({
        path: write.path,
        chars: write.content.length,
        contentSha256: sha256Hex(write.content),
      })),
      traceId: input.traceId,
    },
    permission: WORKSPACE_WRITE_CONTRACT.permission,
    checker: input.checker,
    signal: input.signal,
  });
  if (!verdict.allowed) {
    return {
      allowed: false,
      applied: [],
      proof: {
        ...baseProof,
        dryRunValid: true,
        checkerAllowed: false,
        checkerFingerprint: verdict.fingerprint || null,
        blockReason: verdict.reason,
        planProblems: [],
        snapshotHash: '',
        appliedPaths: [],
        blockedPaths: sanitized.map((write) => write.path),
      },
    };
  }

  // 4) إثبات: بصمة المجموعة المطبّقة كما ستظهر في مساحة العمل.
  const snapshotHash = sha256Hex(
    canonicalJson(
      sanitized.map((write) => ({
        path: write.path,
        contentSha256: sha256Hex(write.content),
      }))
    )
  );
  return {
    allowed: true,
    applied: sanitized,
    proof: {
      ...baseProof,
      dryRunValid: true,
      checkerAllowed: true,
      checkerFingerprint: verdict.fingerprint,
      blockReason: null,
      planProblems: [],
      snapshotHash,
      appliedPaths: sanitized.map((write) => write.path),
      blockedPaths: [],
    },
  };
}
