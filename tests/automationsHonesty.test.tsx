// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import AutomationsView from '@/components/AutomationsView';

afterEach(() => {
  cleanup();
});

const SOURCE = readFileSync(join(process.cwd(), 'src/components/AutomationsView.tsx'), 'utf8');

describe('automations start empty and never claim a run history they do not have', () => {
  it('renders no fabricated run counters', () => {
    render(<AutomationsView lang="ar" onBackToChat={() => {}} />);
    const text = document.body.textContent || '';
    // The old UI asserted "عدد مرات التشغيل: 14" for work that never happened.
    expect(text).not.toMatch(/عدد مرات التشغيل/);
    expect(text).not.toMatch(/آخر تشغيل/);
    expect(text).not.toMatch(/Today, 09:00/);
  });

  it('starts empty in Arabic: no design seeds are presented as automations', () => {
    render(<AutomationsView lang="ar" onBackToChat={() => {}} />);
    expect(screen.getByTestId('automations-empty-state')).toBeDefined();
    expect(document.body.textContent || '').not.toContain('مثال · لم يُشغَّل');
  });

  it('starts empty in English too, so the claim is not language-dependent', () => {
    render(<AutomationsView lang="en" onBackToChat={() => {}} />);
    expect(screen.getByTestId('automations-empty-state')).toBeDefined();
    expect(document.body.textContent || '').not.toContain('Example · never run');
  });

  it('a user-created automation appears, honestly marked never-run, with a real run control', () => {
    const run = vi.fn();
    const { container } = render(
      <AutomationsView lang="ar" onBackToChat={() => {}} onRunAutomationInChat={run} />
    );
    fireEvent.click(screen.getByText('جدولة زمنية (Schedule)'));
    fireEvent.change(screen.getByPlaceholderText(/مزامنة يومية/), {
      target: { value: 'مراجعة يومية للمستودع' },
    });
    fireEvent.change(screen.getByPlaceholderText(/اكتب ما تود/), {
      target: { value: 'شغّل فحص الجاهزية ووثّق النتيجة' },
    });
    const form = container.querySelector('form');
    expect(form).toBeTruthy();
    fireEvent.submit(form as HTMLFormElement);

    expect(screen.queryByTestId('automations-empty-state')).toBeNull();
    expect(screen.getByText(/أُنشئ الآن · لم يُشغَّل/)).toBeDefined();
    fireEvent.click(screen.getAllByText('تشغيل الآن')[0]);
    expect(run).toHaveBeenCalled();
  });

  it('has no unbacked run counters or demo seeds in the source at all', () => {
    // A guard on the shape, not on today's values: reintroducing a counter field
    // or a demo seed is the failure, because there is still no schedule reading it.
    expect(SOURCE).not.toMatch(/runsCount\s*:/);
    expect(SOURCE).not.toMatch(/lastRun(Ar|En)\s*:/);
    expect(SOURCE).not.toMatch(/demo:\s*true,/);
    expect(SOURCE).toContain('useState<AutomationItem[]>([])');
  });
});
