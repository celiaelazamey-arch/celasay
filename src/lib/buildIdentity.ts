/**
 * «أي بناءٍ أنا؟» — سؤال واحد، ومصدر واحد.
 *
 * قبل هذا الملف كان `GIT_SHA_RE` و«اقرأ VERCEL_GIT_COMMIT_SHA ثم بديله» مكرّرين
 * في ثلاث بوابات. التكرار هنا ليس أناقة ناقصة: لو غيّر ملفٌ قاعدته وحده،
 * لأجاب `/api/health` برقم وأجاب `/api/nexus` بآخر — ونظامٌ لا يوافق نفسه
 * على هويته لا يمكن أن يدّعي أنه يفهم نفسه.
 *
 * الالتزام يُقرأ **وقت الطلب**، لا يُخبز في ملف مولَّد: الملف المولَّد الذي
 * يحمل SHA لا يكون حاليًا إلا في اللحظة التي التُقط فيها، فينحرف مع كل
 * التزام. (هذا بالضبط ما أسقط CI قبل هذا الملف.)
 */

const GIT_SHA_RE = /^[0-9a-f]{7,40}$/i;
const BRANCH_RE = /^[A-Za-z0-9._\/-]{1,200}$/;

export interface BuildIdentity {
  /** الالتزام الذي يخدمه هذا البناء فعلًا، أو null إن لم تُصرّح المنصّة به. */
  commit: string | null;
  /** من أين جاء: `deployment` بيئيًا، و`unknown` إن لم يوجد. */
  commitSource: 'deployment' | 'unknown';
  /** الفرع المنشور، إن صرّحت به المنصّة. */
  branch: string | null;
}

/**
 * يقرأ هوية البناء من البيئة. أي قيمة لا تطابق الصيغة الصارمة تُرفض وتصير
 * `null` — لا تُصدَّر كما وردت، لأن هذا الحقل يُعاد للعميل.
 */
export function getBuildIdentity(): BuildIdentity {
  const raw = (process.env.VERCEL_GIT_COMMIT_SHA || process.env.NEXT_PUBLIC_COMMIT_SHA || '').trim();
  const commit = GIT_SHA_RE.test(raw) ? raw.toLowerCase() : null;

  const rawBranch = (process.env.VERCEL_GIT_COMMIT_REF || '').trim();
  const branch = BRANCH_RE.test(rawBranch) ? rawBranch : null;

  return {
    commit,
    commitSource: commit ? 'deployment' : 'unknown',
    branch,
  };
}
