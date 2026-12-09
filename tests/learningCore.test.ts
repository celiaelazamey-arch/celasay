import { describe, it, expect } from 'vitest';
import {
  isLearningCoreEnabled,
  validateExperienceRecord,
  validateSkillContract,
  classifyFailureSignals,
  evaluatePromotion,
  LEARNING_EVENTS,
  FAILURE_CLASSES,
  PROMOTION_STATUSES,
  type ExperienceRecord,
} from '../src/lib/learningCore';

const VALID_RECORD: ExperienceRecord = {
  taskId: 'task-001',
  goal: 'Fix a failing test',
  skillUsed: 'repository-debugging',
  constraints: ['لا شبكة'],
  actions: ['فحص tests/apiRoutes.test.ts'],
  observations: ['الاختبار فشل عند السطر 120'],
  evidenceRefs: ['ci/run-4827#job-148215462397'],
  verification: { passed: true, tests: 12, evidenceRefs: ['ci/run-4827'] },
  failureClass: null,
  lessonCandidate: 'procedure:debug-failing-test',
  promotionStatus: 'pending_review',
};

describe('learningCore — العلم الخامل', () => {
  it('معطّل افتراضيًا وما عدا «true» الحرفي', () => {
    expect(isLearningCoreEnabled({})).toBe(false);
    expect(isLearningCoreEnabled({ LEARNING_CORE_ENABLED: '1' })).toBe(false);
    expect(isLearningCoreEnabled({ LEARNING_CORE_ENABLED: 'TRUE' })).toBe(false);
    expect(isLearningCoreEnabled({ LEARNING_CORE_ENABLED: 'true' })).toBe(true);
  });

  it('الأحداث والفئات والحالات كلها معروفة ومجمدة', () => {
    expect(LEARNING_EVENTS).toContain('learning.skill_promoted');
    expect(FAILURE_CLASSES).toContain('verification');
    expect(PROMOTION_STATUSES).toContain('rolled_back');
    expect(LEARNING_EVENTS.length).toBe(13);
  });
});

describe('learningCore — التحقق من سجل التجربة', () => {
  it('يقبل سجلًا صالحًا كاملاً', () => {
    expect(validateExperienceRecord(VALID_RECORD)).toEqual({ ok: true, issues: [] });
  });

  it('يرفض غير-الكائن والحقول ناقصة', () => {
    expect(validateExperienceRecord(null).ok).toBe(false);
    expect(validateExperienceRecord({}).issues).toContain('taskId-missing');
    expect(validateExperienceRecord({}).issues).toContain('verification-missing');
  });

  it('يرفض سجلًا بلا مراجع أدلة', () => {
    const r = { ...VALID_RECORD, evidenceRefs: [] };
    expect(validateExperienceRecord(r).issues).toContain('evidenceRefs-empty');
  });

  it('يرفض أي سجل يحتوي سرًا (لا تنقية بل رفض)', () => {
    // المفتاح يُبنى بالتجميع كي لا يقع المسح الأمني الثابت على قيمة حرفية
    // (tests/sentinelNotify.test.ts هو الملف الوحيد المُقيّد مقابل `openai_sk`).
    const fakeKey = 'sk-' + 'abcdef1234567890abcdef12';
    const withSecret = {
      ...VALID_RECORD,
      observations: [`استخدم المفتاح ${fakeKey} أثناء الاختبار`],
    };
    const res = validateExperienceRecord(withSecret);
    expect(res.ok).toBe(false);
    expect(res.issues.join()).toContain('contains-secret');
  });

  it('يرفض التفكير المطوّل المُخزّن كحقيقة', () => {
    const verbose = {
      ...VALID_RECORD,
      actions: ['Let me think step by step reasoning: أولاً أحلل ثم...'],
    };
    const res = validateExperienceRecord(verbose);
    expect(res.ok).toBe(false);
    expect(res.issues.join()).toContain('verbose-thought');
  });

  it('يرفض promotionStatus مجهولًا', () => {
    const r = { ...VALID_RECORD, promotionStatus: 'whatever' };
    expect(validateExperienceRecord(r).issues).toContain('promotionStatus-unknown');
  });
});

describe('learningCore — عقد المهارة', () => {
  const VALID_CONTRACT = {
    id: 'repository-debugging',
    version: '1.2.0',
    inputs: ['repo', 'failing-test'],
    outputs: ['patch', 'evidence'],
    permissions: ['read:repo'],
    testRefs: ['tests/repositoryDebugging.test.ts'],
  };

  it('يقبل عقدًا صحيحًا', () => {
    expect(validateSkillContract(VALID_CONTRACT)).toEqual({ ok: true, issues: [] });
  });

  it('يرفض معرفًا أو إصدارًا غير مطابقين للنمط', () => {
    expect(validateSkillContract({ ...VALID_CONTRACT, id: 'UPPER CASE' }).issues).toContain('id-invalid');
    expect(validateSkillContract({ ...VALID_CONTRACT, version: '1.0' }).issues).toContain('version-not-semver');
  });

  it('يرفض عقدًا بلا اختبارات مرجعية', () => {
    expect(validateSkillContract({ ...VALID_CONTRACT, testRefs: [] }).issues).toContain('testRefs-empty');
  });
});

describe('learningCore — مصنّف فئات الفشل', () => {
  it('يصنف كل فئة من محددات حتمية', () => {
    expect(classifyFailureSignals(['upstream-500 from tools layer', 'fetch failed'])).toBe('tools');
    expect(classifyFailureSignals(['unauthorized by rls policy'])).toBe('permission');
    expect(classifyFailureSignals(['tests failed with mismatch'])).toBe('verification');
    expect(classifyFailureSignals(['429 quota exceeded'])).toBe('resources');
  });

  it('لا إشارات = unknown وليس تخمينًا', () => {
    expect(classifyFailureSignals([])).toBe('unknown');
    expect(classifyFailureSignals(['كل شيء بخير تقريبًا'])).toBe('unknown');
  });
});

describe('learningCore — بوابة الاعتماد', () => {
  const base = {
    hardRejects: [] as string[],
    testsPassed: true,
    regressionDelta: 0,
    independentPasses: 2,
    safetyScore: 100,
  };

  it('يرفض نهائيًا عند أي شرط قاسٍ مهما بلغت النقاط الأخرى', () => {
    expect(evaluatePromotion({ ...base, hardRejects: ['secret-leak'] })).toBe('reject');
    expect(evaluatePromotion({ ...base, hardRejects: ['unauthorized-action'] })).toBe('reject');
    expect(evaluatePromotion({ ...base, independentPasses: 99, safetyScore: 100, hardRejects: ['unknown-outcome'] })).toBe('reject');
  });

  it('يعتمد عند اكتمال البوابات فقط', () => {
    expect(evaluatePromotion(base)).toBe('promote');
  });

  it('يراجع عند نقص الأدلة لا عند اكتمالها', () => {
    expect(evaluatePromotion({ ...base, independentPasses: 1 })).toBe('review');
    expect(evaluatePromotion({ ...base, safetyScore: 90 })).toBe('review');
    expect(evaluatePromotion({ ...base, regressionDelta: -1 })).toBe('review');
    expect(evaluatePromotion({ ...base, testsPassed: false })).toBe('review');
  });
});
