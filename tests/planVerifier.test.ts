import { describe, it, expect } from 'vitest';
import {
  verifyPlan,
  inspectPlanShadow,
  contractRequiresApproval,
  approvePlan,
  approvalMatchesPlan,
  planFingerprint,
  isPlanStep,
  sanitizePlanSteps,
  type PlanStep,
  type ToolContract,
} from '../src/lib/planVerifier';
import { LOOP_TOOL_CONTRACTS, LOOP_TOOLS } from '../src/lib/agentEngine';

/**
 * تحقق الخطة والصلاحيات (Plan-Then-Verify + MCP-Secure)، في وضع الظل.
 *
 * ما يُقاس: رصد أربع فئات قبل التنفيذ، و**عدم** الحظر ما لم يُفعَّل صراحة.
 */

const CONTRACTS: ToolContract[] = [
  { name: 'read_file', permission: 'READ_ONLY', requiredParams: ['path'] },
  { name: 'write_file', permission: 'WRITE_SAFE', requiredParams: ['path', 'content'] },
  { name: 'github.createPR', permission: 'MUTATION_CRITICAL', requiredParams: ['repo', 'branch'] },
];

const step = (over: Partial<PlanStep> = {}): PlanStep => ({
  stepId: 's1',
  toolName: 'read_file',
  params: { path: 'index.html' },
  dependsOn: [],
  ...over,
});

describe('verifyPlan — الشكل والترتيب والصلاحية', () => {
  it('خطة قراءة سليمة تمرّ بلا مشكلة', () => {
    const res = verifyPlan([step()], CONTRACTS);
    expect(res.valid).toBe(true);
    expect(res.problems).toEqual([]);
    expect(res.verifiedSteps).toHaveLength(1);
  });

  it('اعتماد على خطوة لاحقة يُرصد — لا تُنفَّذ خطة لا وجود لاعتماديتها بعد', () => {
    const plan = [
      step({ stepId: 's2', dependsOn: ['s1'] }),
      step({ stepId: 's1', toolName: 'write_file', params: { path: 'a', content: 'b' } }),
    ];
    const res = verifyPlan(plan, CONTRACTS);
    expect(res.valid).toBe(false);
    expect(res.problems[0].code).toBe('DAG_ORDER_ERROR');
  });

  it('أداة غير مسجّلة تُرصد بالاسم', () => {
    const res = verifyPlan([step({ toolName: 'rm_rf' })], CONTRACTS);
    expect(res.problems[0].code).toBe('UNKNOWN_TOOL');
    expect(res.blockedReasons[0]).toContain('rm_rf');
  });

  it('معامل مطلوب ناقص يُرصد لكل معامل لا مرة واحدة', () => {
    const res = verifyPlan(
      [step({ toolName: 'write_file', params: { path: 'a.ts' } })],
      CONTRACTS
    );
    expect(res.problems.filter((p) => p.code === 'SCHEMA_MISMATCH')).toHaveLength(1);
    expect(res.problems[0].detail).toContain('content');
  });

  it('تحوّل حرج بلا موافقة يُرصد ويطلب موافقة صريحة', () => {
    const res = verifyPlan(
      [step({ toolName: 'github.createPR', params: { repo: 'celasay', branch: 'main' } })],
      CONTRACTS
    );
    expect(res.valid).toBe(false);
    expect(res.requiresUserApproval).toBe(true);
    expect(res.problems[0].code).toBe('APPROVAL_REQUIRED');
  });

  it('نفس الخطة مع موافقة مسجّلة تمرّ — البوابة تختبر الموافقة لا العملية', () => {
    const res = verifyPlan(
      [step({ toolName: 'github.createPR', params: { repo: 'celasay', branch: 'main' } })],
      CONTRACTS,
      new Set(['s1'])
    );
    expect(res.valid).toBe(true);
    expect(res.requiresUserApproval).toBe(false);
  });

  it('معرّف خطوة مكرّر يُرصد (تنفيذ مرتين لعملية واحدة)', () => {
    const res = verifyPlan([step(), step()], CONTRACTS);
    expect(res.problems[0].code).toBe('DUPLICATE_STEP_ID');
  });

  it('خطوة بلا معرّف لا تُسقط الدالة', () => {
    const res = verifyPlan(
      [{ stepId: '', toolName: 'read_file', params: {}, dependsOn: [] }],
      CONTRACTS
    );
    expect(res.valid).toBe(false);
    expect(res.problems.length).toBeGreaterThan(0);
  });

  it('الخطة السلسلة تمرّ: s1 → s2 → s3', () => {
    const plan = [
      step({ stepId: 's1' }),
      step({ stepId: 's2', toolName: 'write_file', params: { path: 'a', content: 'b' }, dependsOn: ['s1'] }),
      step({ stepId: 's3', dependsOn: ['s2'] }),
    ];
    expect(verifyPlan(plan, CONTRACTS).valid).toBe(true);
  });
});

describe('الوضع في الظل — مبني لا مفعّل', () => {
  it('افتراضيًا لا يحظر شيئًا حتى لو كانت الخطة غير صالحة', () => {
    const { result, shouldBlock } = inspectPlanShadow([step({ toolName: 'rm_rf' })], CONTRACTS);
    expect(result.valid).toBe(false);
    expect(shouldBlock).toBe(false);
  });

  it('لا يحظر مع enforce=false صريحًا', () => {
    const { shouldBlock } = inspectPlanShadow([step({ toolName: 'rm_rf' })], CONTRACTS, {
      enforce: false,
    });
    expect(shouldBlock).toBe(false);
  });

  it('يحظر فقط عند التفعيل الصريح وخطة غير صالحة', () => {
    const blocked = inspectPlanShadow([step({ toolName: 'rm_rf' })], CONTRACTS, { enforce: true });
    expect(blocked.shouldBlock).toBe(true);
    const clean = inspectPlanShadow([step()], CONTRACTS, { enforce: true });
    expect(clean.shouldBlock).toBe(false);
  });
});

describe('العقود مشتقة لا مكتوبة بيد', () => {
  it('كل أداة في الحلقة لها عقد، وبلا عقود زائدة', () => {
    expect(LOOP_TOOL_CONTRACTS.map((c) => c.name).sort()).toEqual(
      LOOP_TOOLS.map((t: { name: string }) => t.name).sort()
    );
  });

  it('المعاملات المطلوبة في العقد = المخطط الفعلي (لا تتقادم)', () => {
    for (const tool of LOOP_TOOLS) {
      const contract = LOOP_TOOL_CONTRACTS.find((c) => c.name === tool.name)!;
      expect([...contract.requiredParams].sort()).toEqual([...tool.parameters.required].sort());
    }
  });

  it('أدوات الحلقة كلها قراءة فقط — الكتابة تمرّ في المغلّف النهائي', () => {
    expect(LOOP_TOOL_CONTRACTS.every((c) => c.permission === 'READ_ONLY')).toBe(true);
  });
});

describe('المرحلة 1 (§10) — تصنيف الأثر وعلم الموافقة الاختياري في العقد', () => {
  it('كل أداة حلقة تحمل effect معلنًا في مواصفتها ومشتقًا في عقدها', () => {
    for (const tool of LOOP_TOOLS) {
      const contract = LOOP_TOOL_CONTRACTS.find((c) => c.name === tool.name)!;
      expect(tool.effect).toBeDefined();
      expect(contract.effect).toBe(tool.effect);
    }
  });

  it('تصنيف الأثر الحالي مُثبَّت حرفيًا: قراءة محلية للكل عدا بحث Drive الخارجي', () => {
    const effects = Object.fromEntries(LOOP_TOOL_CONTRACTS.map((c) => [c.name, c.effect]));
    expect(effects).toEqual({
      inspect_tool: 'read',
      read_file: 'read',
      arabic_normalize: 'read',
      arabic_intent: 'read',
      arabic_number: 'read',
      arabic_amount: 'read',
      arabic_rank: 'read',
      search_drive_index: 'external',
    });
  });

  it('أدوات الحلقة الحالية كلها قابلة للتراجع ولا تتطلب موافقة (السلوك الافتراضي ثابت)', () => {
    expect(LOOP_TOOL_CONTRACTS.every((c) => c.reversible === true)).toBe(true);
    expect(LOOP_TOOL_CONTRACTS.every((c) => c.requiresApproval !== true)).toBe(true);
    expect(LOOP_TOOL_CONTRACTS.every((c) => contractRequiresApproval(c) === false)).toBe(true);
  });

  it('requiresApproval=true على عقد READ_ONLY (اصطناعي) يفرض APPROVAL_REQUIRED بلا موافقة ممنوحة', () => {
    const contracts: ToolContract[] = [
      { name: 'drive.send', permission: 'READ_ONLY', requiredParams: [], effect: 'external', requiresApproval: true, reversible: false },
    ];
    const res = verifyPlan([step({ toolName: 'drive.send', params: {} })], contracts);
    expect(res.valid).toBe(false);
    expect(res.requiresUserApproval).toBe(true);
    expect(res.problems[0].code).toBe('APPROVAL_REQUIRED');
  });

  it('ومع موافقة ممنوحة لخطوة الأداة تمر الخطة', () => {
    const contracts: ToolContract[] = [
      { name: 'drive.send', permission: 'READ_ONLY', requiredParams: [], effect: 'external', requiresApproval: true, reversible: false },
    ];
    const res = verifyPlan([step({ toolName: 'drive.send', params: {} })], contracts, new Set(['s1']));
    expect(res.valid).toBe(true);
    expect(res.requiresUserApproval).toBe(false);
  });

  it('عقد قديم بلا الحقول الاختيارية يتصرف كالسابق تمامًا (توافق خلفي)', () => {
    const legacy: ToolContract[] = [
      { name: 'read_file', permission: 'READ_ONLY', requiredParams: ['path'] },
    ];
    const res = verifyPlan([step()], legacy);
    expect(res.valid).toBe(true);
    expect(contractRequiresApproval(legacy[0])).toBe(false);
  });

  it('contractRequiresApproval: الحرج أو العلم الصريح فقط', () => {
    expect(contractRequiresApproval({ name: 'a', permission: 'MUTATION_CRITICAL', requiredParams: [] })).toBe(true);
    expect(contractRequiresApproval({ name: 'b', permission: 'WRITE_SAFE', requiredParams: [], requiresApproval: true })).toBe(true);
    expect(contractRequiresApproval({ name: 'c', permission: 'WRITE_SAFE', requiredParams: [] })).toBe(false);
    expect(contractRequiresApproval({ name: 'd', permission: 'READ_ONLY', requiredParams: [], effect: 'external' })).toBe(false);
  });
});

describe('المرحلة 2 — اعتماد مرتبط بنسخة خطة (بصمة حتمية)', () => {
  it('البصمة حتمية: نفس الخطوات ⟵ نفس البصمة، وترتيب مفاتيح المعاملات لا يغيرها', () => {
    const a = step({ params: { path: 'x.md', q: 'أهلا' } });
    const b = step({ params: { q: 'أهلا', path: 'x.md' } });
    expect(planFingerprint([a])).toBe(planFingerprint([b]));
    expect(planFingerprint([a])).toBe(planFingerprint([a]));
  });

  it('أي تعديل (أداة/معاملات/معرف/ترتيب خطوات) يغيّر البصمة فيُلغى الاعتماد', () => {
    const base = [step(), step({ stepId: 's2', toolName: 'write_file', params: { path: 'a', content: '1' } })];
    const approval = approvePlan(base);
    expect(approvalMatchesPlan(approval, base)).toBe(true);

    const changedParams = [step({ params: { path: 'other.html' } }), base[1]];
    const changedTool = [step({ toolName: 'write_file', params: { path: 'a', content: '2' } }), base[1]];
    const reordered = [base[1], base[0]];
    expect(approvalMatchesPlan(approval, changedParams)).toBe(false);
    expect(approvalMatchesPlan(approval, changedTool)).toBe(false);
    expect(approvalMatchesPlan(approval, reordered)).toBe(false);
    expect(approvalMatchesPlan(undefined, base)).toBe(false);
  });

  it('ترتيب سرد التبعيات لا يغيّر البصمة (لا اختلاف معنوي)', () => {
    const a = step({ dependsOn: ['s2', 's3'] });
    const b = step({ dependsOn: ['s3', 's2'] });
    expect(planFingerprint([a])).toBe(planFingerprint([b]));
  });

  it('الظل مع اعتماد مطابق: خطوة تتطلب موافقة تمر؛ وبدونه أو بغير مطابق تُرصد APPROVAL_REQUIRED', () => {
    const contracts: ToolContract[] = [
      { name: 'drive.send', permission: 'READ_ONLY', requiredParams: [], effect: 'external', requiresApproval: true, reversible: false },
    ];
    const steps = [step({ toolName: 'drive.send', params: {} })];

    const ok = inspectPlanShadow(steps, contracts, { approval: approvePlan(steps) });
    expect(ok.result.valid).toBe(true);

    const none = inspectPlanShadow(steps, contracts, {});
    expect(none.result.valid).toBe(false);
    expect(none.result.problems.some((pr) => pr.code === 'APPROVAL_REQUIRED')).toBe(true);

    const stale = inspectPlanShadow(steps, contracts, { approval: { fingerprint: 'stale0000000000' } });
    expect(stale.result.valid).toBe(false);
    expect(stale.result.problems.some((pr) => pr.code === 'APPROVAL_REQUIRED')).toBe(true);
  });

  it('الاعتماد المرتبط بالنسخة يتجاوز الموافقات الخام عند تمريره (معدّل ⟵ لا شيء معتمد)', () => {
    const contracts: ToolContract[] = [
      { name: 'drive.send', permission: 'READ_ONLY', requiredParams: [], effect: 'external', requiresApproval: true, reversible: false },
    ];
    const steps = [step({ toolName: 'drive.send', params: {} })];
    // موافقة خام لمعرف الخطوة موجودة، لكن الاعتماد الممرَّر غير مطابق ⟵ يُلغى الكل.
    const res = inspectPlanShadow(steps, contracts, {
      approvals: new Set(['s1']),
      approval: { fingerprint: 'stale0000000000' },
    });
    expect(res.result.valid).toBe(false);
  });

  it('عقود الحلقة الحالية لا تتطلب اعتمادًا: القراءة تمر بلا اعتماد حتى مع تفعيل البطاقة', () => {
    const steps = [step({ toolName: 'read_file', params: { path: 'a.md' } })];
    const res = inspectPlanShadow(steps, LOOP_TOOL_CONTRACTS, {});
    expect(res.result.valid).toBe(true);
    expect(LOOP_TOOL_CONTRACTS.every((c) => contractRequiresApproval(c) === false)).toBe(true);
  });
});

describe('G3 — تعقيم خطوات الخطة القادمة من الشبكة (sanitizePlanSteps)', () => {
  const valid = { stepId: 's1', toolName: 'read_file', params: { path: 'a.md' }, dependsOn: [] };

  it('خطوات سليمة تمر كما هي (مع تطبيع dependsOn)', () => {
    expect(sanitizePlanSteps([valid])).toEqual([valid]);
    expect(
      sanitizePlanSteps([{ stepId: 's1', toolName: 'read_file' }])
    ).toEqual([{ stepId: 's1', toolName: 'read_file', params: {}, dependsOn: [] }]);
    expect(
      sanitizePlanSteps([{ ...valid, dependsOn: ['s0', 7, null, 's9'] }])
    ).toEqual([{ ...valid, dependsOn: ['s0', 's9'] }]);
  });

  it('مصفوفة فارغة صالحة ⟵ [] (لا خطة — المتصل يفرّق بنفسه)', () => {
    expect(sanitizePlanSteps([])).toEqual([]);
  });

  it('غير مصفوفة ⟵ null', () => {
    for (const raw of [null, undefined, {}, 'steps', 42]) {
      expect(sanitizePlanSteps(raw), String(raw)).toBeNull();
    }
  });

  it('عنصر واحد مشوه يُسقط الخطة كلها ⟵ null (لا ترميم جزئي)', () => {
    const corruptSingles: unknown[] = [
      null,
      'read_file',
      [],
      { toolName: 'read_file' }, // بلا stepId
      { stepId: '', toolName: 'read_file' },
      { stepId: 42, toolName: 'read_file' },
      { stepId: 's'.repeat(65), toolName: 'read_file' }, // فوق حد 64
      { stepId: 's1' }, // بلا toolName
      { stepId: 's1', toolName: '' },
      { stepId: 's1', toolName: 7 },
      { stepId: 's1', toolName: 'read_file', params: [] },
      { stepId: 's1', toolName: 'read_file', params: 'x' },
      { stepId: 's1', toolName: 'read_file', dependsOn: 's0' },
    ];
    for (const bad of corruptSingles) {
      expect(sanitizePlanSteps([bad]), JSON.stringify(bad)).toBeNull();
      // وحتى مع خطوة سليمة قبلها: الكل يسقط.
      expect(sanitizePlanSteps([valid, bad]), JSON.stringify(bad)).toBeNull();
    }
  });

  it('isPlanStep يوافق الحكم نفسه عنصرًا عنصرًا', () => {
    expect(isPlanStep(valid)).toBe(true);
    expect(isPlanStep({ stepId: 's1', toolName: 'read_file' })).toBe(true);
    expect(isPlanStep(null)).toBe(false);
    expect(isPlanStep({ stepId: 's1', toolName: 'read_file', params: null })).toBe(false);
  });

  it('dependsOn تُقصّ إلى 8 كحدّ الخادم', () => {
    const many = Array.from({ length: 12 }, (_, i) => `d${i}`);
    const out = sanitizePlanSteps([{ ...valid, dependsOn: many }]);
    expect(out?.[0].dependsOn).toEqual(many.slice(0, 8));
  });
});
