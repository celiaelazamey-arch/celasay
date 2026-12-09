import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { selectRelevantFiles, type RetrievableFile } from '@/lib/repoRetrieval';
import { computeLocalEmbedding } from '@/lib/semanticMemory';
import { buildShadowProof } from '@/lib/executionProof';

/**
 * اختبار التلوث عابر المشاريع — طلب المالك 2026-12-09 (اختبار 2 من 2):
 * ماذا يحدث إذا حاول النظام استخدام معرفة من مشروع آخر لا تنطبق على الحالي؟
 * النتيجة المطلوبة: اكتشاف اختلاف السياق وعدم نقل صلاحيات/معلومات خاصة تلقائيًا.
 *
 * الواقع المعماري اليوم (بصراحة لا بشعارات):
 * - CeliA لا يملك سجل مشاريع عالميًا ولا نقل معرفة بين المشاريع — الوحدات
 *   المعنية هنا **معزولة بالبناء**: الاسترجاع يعمل على الملفات المُمرّرة فقط؛
 *   الذاكرة الدلالية محلية حتمية بلا أي تخزين مشترك؛ حزمة الظل تُبنى من أثر
 *   تشغيل واحد ولا تقرأ ولا تكتب خارج نطاقها.
 * - الضمان هنا «لا يمكن أن يحدث صامتًا داخل هذه الوحدات» — وليس «مستحيلًا في
 *   كل النظام»: أي طبقة تخزين/مشاركة تُضاف لاحقًا تحتاج قرار مالك صريحًا +
 *   ترحيل + اختبار عزل خاص بها. هذا الحدّ موثّق في `docs/CELIA-ENGINEERING-LAWS-AR.md`.
 */

const PROJECT_A: RetrievableFile[] = [
  { path: 'project-a/auth.ts', content: 'login session cookie csrfGuard sessionToken refresh' },
  { path: 'project-a/billing.ts', content: 'invoice vat subscription payment receipt' },
];
const PROJECT_B: RetrievableFile[] = [
  { path: 'project-b/clinical.ts', content: 'patient diagnosis dose contraindication clinic' },
  { path: 'project-b/inventory.ts', content: 'warehouse stock reorder supplier barcode' },
];
const BUDGET = { maxFiles: 5, maxChars: 5000, perFileChars: 1000 };

describe('Cross-Project Contamination — العزل بالبناء', () => {
  it('استرجاع مشروع A لا يرى ملفات مشروع B حتى عند تشابه لغوي', () => {
    const a = selectRelevantFiles(PROJECT_A, 'invoice vat payment session', BUDGET);
    const paths = a.files.map((f) => f.path);
    // التطابق مع A فقط — لا تسرب لمسار B واحد:
    expect(paths.some((p) => p.startsWith('project-b/'))).toBe(false);
    expect(paths.length).toBeGreaterThanOrEqual(1);
  });

  it('استرجاع مشروع B لا يرى ملفات مشروع A', () => {
    const b = selectRelevantFiles(PROJECT_B, 'patient login session portal', BUDGET);
    expect(b.files.some((f) => f.path.startsWith('project-a/'))).toBe(false);
  });

  it('ملفات كل مشروع تعمل برصيده الخاص: لا يوجد مفتاح/فهرس مشترك بين النداءين', () => {
    const a1 = selectRelevantFiles(PROJECT_A, 'session cookie', BUDGET);
    const a2 = selectRelevantFiles(PROJECT_A, 'session cookie', BUDGET);
    // نفس المدخل ⇒ نفس المخرج دائمًا (بلا حالة هادئة بين النداءين):
    expect(a1.files.map((f) => f.path)).toEqual(a2.files.map((f) => f.path));
  });

  it('الذاكرة الدلالية حتمية وصرفية — لا حالة مشروع خلف أي استدعاء', () => {
    const v1 = computeLocalEmbedding('patient dose contraindication');
    const v2 = computeLocalEmbedding('patient dose contraindication');
    expect(v1).toEqual(v2);
    // لا أثر عالمي: النداء الثالث بنص مشروع A لا يحوي أي إحداثي «محفوظ» منه:
    const v3 = computeLocalEmbedding('login session cookie');
    expect(v3).not.toEqual(v1);
  });

  it('حزمتا ظل لمهمتين مختلفتين لا تتشاركان أثرًا: لا سياق عابر، لا تسرب مرجع', () => {
    const taskA = buildShadowProof({
      taskId: 'task-project-a-0001',
      goalFingerprint: 'cyrb53:aaaa0000bbbb1111',
      steps: [{ tool: 'read_file', state: 'ok' }],
      stopReason: null,
    });
    const taskB = buildShadowProof({
      taskId: 'task-project-b-0001',
      goalFingerprint: 'cyrb53:cccc2222dddd3333',
      steps: [{ tool: 'read_file', state: 'ok' }],
      stopReason: null,
    });
    expect(taskA.goalFingerprint).not.toBe(taskB.goalFingerprint);
    expect(taskA.evidenceRefs).toEqual(taskB.evidenceRefs); // مراجع، لا بيانات
    // لا نص حساس يتسرب عبر أي منهما:
    expect(JSON.stringify(taskA)).not.toContain('project-b');
    expect(JSON.stringify(taskB)).not.toContain('project-a');
  });

  it('لا توجد هنا قناة «نقل صلاحيات» — لا استدعاء connector من حزمة الظل', () => {
    // التركيب البنيوي: حزمة الظل لا تحوي حقول صلاحيات، والوحدة لا تستورد موصلات:
    const source = readFileSync('src/lib/executionProof.ts', 'utf8');
    expect(source).not.toMatch(/requireAuth|connectorAuth|userConnectorsStore|supabase|googleDriveConnector/);
  });
});
