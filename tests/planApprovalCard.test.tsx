// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import PlanApprovalCard from '@/components/PlanApprovalCard';
import type { PlanStep } from '@/lib/planVerifier';

/**
 * المرحلة 2 (§10) — بطاقة خطة التنفيذ: عرض الخطوات قبل التنفيذ، وربط
 * الاعتماد بنسخة محددة؛ التعديل («تغيّرت») يُظهر بطلان الاعتماد السابق،
 * والإلغاء حدثٌ لا ينفّذ شيئًا (لا اعتماد ضمني عند النقر).
 */

afterEach(() => cleanup());

const STEPS: PlanStep[] = [
  { stepId: 's1', toolName: 'read_file', params: { path: 'a.md' }, dependsOn: [] },
  { stepId: 's2', toolName: 'search_drive_index', params: { query: 'تقرير' }, dependsOn: ['s1'] },
];

describe('PlanApprovalCard — بطاقة الخطة (المرحلة 2)', () => {
  it('pending: تعرض الخطوات وزرّي الاعتماد والإلغاء، ونقر الاعتماد يصعد الحدث', () => {
    const onApprove = vi.fn();
    render(
      <PlanApprovalCard lang="ar" steps={STEPS} state="pending" onApprove={onApprove} />
    );
    expect(screen.getByTestId('plan-approval-card')).toBeTruthy();
    expect(screen.getByText('read_file')).toBeTruthy();
    expect(screen.getByText('search_drive_index')).toBeTruthy();
    expect(screen.getByTestId('plan-state').textContent).toContain('بانتظار الاعتماد');

    fireEvent.click(screen.getByTestId('plan-approve'));
    expect(onApprove).toHaveBeenCalledTimes(1);
  });

  it('approved: بلا زر اعتماد، ومع «تعديل» عند توفره', () => {
    const onEdit = vi.fn();
    render(
      <PlanApprovalCard lang="ar" steps={STEPS} state="approved" onEdit={onEdit} />
    );
    expect(screen.queryByTestId('plan-approve')).toBeNull();
    expect(screen.getByTestId('plan-state').textContent).toContain('معتمدة');

    fireEvent.click(screen.getByTestId('plan-edit'));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('stale: تحذير صريح أن الاعتماد السابق باطل، والاعتماد الجديد متاح', () => {
    render(
      <PlanApprovalCard lang="ar" steps={STEPS} state="stale" onApprove={vi.fn()} />
    );
    expect(screen.getByTestId('plan-state').textContent).toContain('اعتماد جديد');
    expect(screen.getByText(/الاعتماد السابق باطل/)).toBeTruthy();
    expect(screen.getByTestId('plan-approve')).toBeTruthy();
  });

  it('الإلغاء: ينقر فيصعد onCancel فقط — لا اعتماد ضمني ولا تنفيذ', () => {
    const onCancel = vi.fn();
    const onApprove = vi.fn();
    render(
      <PlanApprovalCard
        lang="ar"
        steps={STEPS}
        state="pending"
        onApprove={onApprove}
        onCancel={onCancel}
      />
    );
    fireEvent.click(screen.getByTestId('plan-cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onApprove).not.toHaveBeenCalled();
  });

  it('الإنجليزية: نصوص البطاقة باللغة المطلوبة', () => {
    render(<PlanApprovalCard lang="en" steps={STEPS} state="pending" onApprove={vi.fn()} />);
    expect(screen.getByTestId('plan-approve').textContent).toContain('Approve plan');
    expect(screen.getByTestId('plan-state').textContent).toContain('Awaiting approval');
  });
});

describe('PlanApprovalCard — حذف خطوة (تعديل الخطة)', () => {
  it('يُظهر زر حذف لكل خطوة ويصعد stepId الصحيح عند النقر', () => {
    const onRemoveStep = vi.fn();
    render(
      <PlanApprovalCard
        lang="ar"
        steps={STEPS}
        state="pending"
        onApprove={vi.fn()}
        onRemoveStep={onRemoveStep}
      />
    );
    const buttons = screen.getAllByTestId('plan-remove-step');
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[1]);
    expect(onRemoveStep).toHaveBeenCalledWith('s2');
  });

  it('بلا onRemoveStep: لا أزرار حذف إطلاقًا', () => {
    render(<PlanApprovalCard lang="ar" steps={STEPS} state="pending" onApprove={vi.fn()} />);
    expect(screen.queryByTestId('plan-remove-step')).toBeNull();
  });
});

describe('PlanApprovalCard — عرض دفاعي ضد مدخلات مشوهة (G3)', () => {
  it('خطوات فارغة: حالة «لا خطوات» مصرّح بها بلا انهيار', () => {
    render(<PlanApprovalCard lang="ar" steps={[]} state="pending" />);
    expect(screen.getByTestId('plan-empty-steps').textContent).toContain('لا خطوات');
    expect(screen.getByTestId('plan-approval-card')).toBeTruthy();
  });

  it('خطوات مشوهة وقت-التشغيل (null/عدمية الحقول): تُصفَّى ولا تنهار البطاقة', () => {
    const garbage = [null, undefined, 42, { stepId: 1 }, { toolName: 'read_file' }, { stepId: '', toolName: 'x' }] as unknown as PlanStep[];
    expect(() =>
      render(<PlanApprovalCard lang="en" steps={garbage} state="pending" />)
    ).not.toThrow();
    expect(screen.getByTestId('plan-empty-steps')).toBeTruthy();
  });

  it('مزيج سليم ومشوه: يُعرض السليم فقط', () => {
    const mixed = [
      STEPS[0],
      null,
      { stepId: 'x' },
    ] as unknown as PlanStep[];
    render(<PlanApprovalCard lang="en" steps={mixed} state="pending" />);
    expect(screen.getByText('read_file')).toBeTruthy();
    expect(screen.queryByTestId('plan-empty-steps')).toBeNull();
  });

  it('steps ليست مصفوفة أصلًا (undefined عبر cast): لا انهيار', () => {
    expect(() =>
      render(
        <PlanApprovalCard
          lang="ar"
          steps={undefined as unknown as PlanStep[]}
          state="stale"
        />
      )
    ).not.toThrow();
    expect(screen.getByTestId('plan-empty-steps')).toBeTruthy();
  });
});
