import { describe, expect, it } from 'vitest';

import {
  buildTaskStateRecord,
  deriveTaskStatus,
  pendingPlanFromTaskState,
  sanitizeTaskState,
  type TaskStateRecord,
} from '@/lib/taskState';
import { sanitizeMessage, sanitizeSession } from '@/lib/storage';
import { approvePlan, approvalMatchesPlan, planFingerprint } from '@/lib/planVerifier';

/**
 * المرحلة 3 (§10) — حالة مهمة موحدة قابلة للاستئناف:
 * اشتقاق evidence-based بالتسميات الخمس، تعقيم صارم للحمولة المخزنة،
 * ذهاب/عودة (قديم بلا مفتاح ⟵ سليم بلا حالة؛ جديد ⟵ محفوظ)، واستئناف
 * بطاقة الاعتماد المعلّقة بخطواتها وبصمة اعتمادها الأصلية.
 */

const STEPS = [
  { stepId: 's1', toolName: 'read_file', params: { path: 'app.js' }, dependsOn: [] },
  { stepId: 's2', toolName: 'search_drive_index', params: { query: 'تقرير' }, dependsOn: ['s1'] },
];

describe('deriveTaskStatus — اشتقاق evidence-based', () => {
  it('الانتظار يتقدم على الجري: awaiting-approval أولًا ثم running', () => {
    expect(deriveTaskStatus({ awaitingApproval: true, running: true })).toBe('awaiting-approval');
    expect(deriveTaskStatus({ running: true })).toBe('running');
    expect(deriveTaskStatus({ awaitingApproval: true })).toBe('awaiting-approval');
  });

  it('أخطاء أدوات: نجاح جزئي ⟵ partial، وبلا أي نجاح ⟵ failed', () => {
    expect(
      deriveTaskStatus({ toolCalls: [{ status: 'completed' }, { status: 'error' }] })
    ).toBe('partial');
    expect(deriveTaskStatus({ toolCalls: [{ status: 'error' }] })).toBe('failed');
    expect(deriveTaskStatus({ toolCalls: [{ status: 'completed' }] })).toBe('done');
    expect(deriveTaskStatus({ toolCalls: [] })).toBe('done');
    expect(deriveTaskStatus({})).toBe('done');
  });

  it('إلغاء المستخدم النظيف يُغلق done (العلّة في approvalState لا في التسمية)', () => {
    expect(deriveTaskStatus({ cancelled: true })).toBe('done');
    expect(
      deriveTaskStatus({ cancelled: true, toolCalls: [{ status: 'error' }] })
    ).toBe('failed');
  });
});

describe('sanitizeTaskState — تعقيم صارم للحمولة المخزنة', () => {
  it('سجل صالح يمر كاملًا بلا تغيير (ذهاب/عودة)', () => {
    const record: TaskStateRecord = {
      status: 'awaiting-approval',
      goal: 'لخص التقرير',
      planFingerprint: planFingerprint(STEPS),
      planSteps: STEPS,
      approvalState: 'approved',
      approvalFingerprint: approvePlan(STEPS).fingerprint,
      verificationVerdict: 'passed',
      updatedAt: '2026-12-23T11:00:00.000Z',
    };
    expect(sanitizeTaskState(record)).toEqual(record);
  });

  it('حالة غير معروفة أو غياب السجل ⟵ undefined (توافق عملاء أقدم)', () => {
    expect(sanitizeTaskState(undefined)).toBeUndefined();
    expect(sanitizeTaskState(null)).toBeUndefined();
    expect(sanitizeTaskState({ status: 'weird' })).toBeUndefined();
    expect(sanitizeTaskState('running')).toBeUndefined();
  });

  it('حقول مشوّهة تُسقط وحدها والحالة تبقى', () => {
    const cleaned = sanitizeTaskState({
      status: 'running',
      goal: 42,
      approvalState: 'maybe',
      planFingerprint: 'abc',
      updatedAt: 7,
    });
    expect(cleaned?.status).toBe('running');
    expect(cleaned?.goal).toBeUndefined();
    expect(cleaned?.approvalState).toBeUndefined();
    expect(cleaned?.planFingerprint).toBe('abc');
    expect(typeof cleaned?.updatedAt).toBe('string');
  });

  it('خطوة بمعاملات متضخمة تُسقط وحدها؛ والهدف يُقتطع عند حدّه', () => {
    const cleaned = sanitizeTaskState({
      status: 'awaiting-approval',
      goal: 'x'.repeat(20_000),
      planSteps: [
        STEPS[0],
        { stepId: 's9', toolName: 'read_file', params: { path: 'y'.repeat(5_000) }, dependsOn: [] },
        { bad: true },
      ],
    });
    expect(cleaned?.goal).toHaveLength(10_000);
    expect(cleaned?.planSteps).toHaveLength(1);
    expect(cleaned?.planSteps?.[0].stepId).toBe('s1');
  });
});

describe('ذهاب/عودة عبر معقّمات التخزين (قديم ↔ جديد)', () => {
  const baseSession = {
    id: 'sess-1',
    title: 'جلسة',
    mode: 'agent',
    modelId: 'auto',
    repo: 'celiaelazamey-arch/celasay',
    branch: 'main',
    createdAt: '2026-12-23T10:00:00.000Z',
    updatedAt: '2026-12-23T10:00:00.000Z',
    messages: [],
    files: [],
    terminalLogs: [],
  };

  it('حمولة قديمة بلا taskState: جلسة صالحة بلا حالة (لا كسر)', () => {
    const session = sanitizeSession(baseSession);
    expect(session).not.toBeNull();
    expect(session!.taskState).toBeUndefined();
  });

  it('حمولة جديدة بحالة awaiting: تُحفظ بخطواتها وبصمتها', () => {
    const taskState: TaskStateRecord = {
      status: 'awaiting-approval',
      goal: 'لخص التقرير',
      planFingerprint: planFingerprint(STEPS),
      planSteps: STEPS,
      approvalState: 'pending',
      updatedAt: '2026-12-23T11:00:00.000Z',
    };
    const session = sanitizeSession({ ...baseSession, taskState });
    expect(session!.taskState).toEqual(taskState);
  });

  it('رسالة قديمة/جديدة: taskState الرسالة تُحفظ أو تتغيب بسلام', () => {
    const msg = {
      id: 'm1',
      role: 'assistant',
      content: 'تم',
      timestamp: '2026-12-23T11:00:00.000Z',
    };
    expect(sanitizeMessage(msg)?.taskState).toBeUndefined();
    const done: TaskStateRecord = {
      status: 'partial',
      updatedAt: '2026-12-23T11:01:00.000Z',
    };
    expect(sanitizeMessage({ ...msg, taskState: done })?.taskState).toEqual(done);
    expect(sanitizeMessage({ ...msg, taskState: { status: 'nope' } })?.taskState).toBeUndefined();
  });
});

describe('pendingPlanFromTaskState — استئناف البطاقة المعلّقة', () => {
  it('awaiting-approval بخطوات: تُستعاد البطاقة بالهدف والخطوات', () => {
    const restored = pendingPlanFromTaskState({
      id: 'sess-9',
      taskState: buildTaskStateRecord({
        status: 'awaiting-approval',
        goal: 'لخص التقرير',
        planSteps: STEPS,
        approvalState: 'pending',
      }),
    });
    expect(restored?.sessionId).toBe('sess-9');
    expect(restored?.prompt).toBe('لخص التقرير');
    expect(restored?.steps).toHaveLength(2);
    expect(restored?.approval).toBeUndefined();
  });

  it('اعتماد سابق على نسخة معدّلة بعد التخزين: يُستعاد ببصمته فيظهر stale', () => {
    const approval = approvePlan(STEPS);
    const edited = STEPS.map((s) =>
      s.stepId === 's2' ? { ...s, params: { query: 'معدّل' } } : s
    );
    const restored = pendingPlanFromTaskState({
      id: 'sess-9',
      taskState: buildTaskStateRecord({
        status: 'awaiting-approval',
        goal: 'لخص التقرير',
        planFingerprint: planFingerprint(edited),
        planSteps: edited,
        approvalState: 'approved',
        approvalFingerprint: approval.fingerprint,
      }),
    });
    expect(restored?.approval?.fingerprint).toBe(approval.fingerprint);
    expect(approvalMatchesPlan(restored!.approval, restored!.steps)).toBe(false);
  });

  it('اعتماد مطابق للخطوات المخزنة: يطابقها (approved عند العرض)', () => {
    const restored = pendingPlanFromTaskState({
      id: 'sess-9',
      taskState: buildTaskStateRecord({
        status: 'awaiting-approval',
        goal: 'لخص',
        planSteps: STEPS,
        approvalState: 'approved',
        approvalFingerprint: approvePlan(STEPS).fingerprint,
      }),
    });
    expect(approvalMatchesPlan(restored!.approval, restored!.steps)).toBe(true);
  });

  it('حالات أخرى أو بلا خطوات: لا استئناف', () => {
    expect(pendingPlanFromTaskState({ id: 's' })).toBeNull();
    expect(
      pendingPlanFromTaskState({
        id: 's',
        taskState: buildTaskStateRecord({ status: 'done', planSteps: STEPS }),
      })
    ).toBeNull();
    expect(
      pendingPlanFromTaskState({
        id: 's',
        taskState: buildTaskStateRecord({ status: 'awaiting-approval' }),
      })
    ).toBeNull();
  });
});
