// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import AutomationsView from '@/components/AutomationsView';

afterEach(() => {
  cleanup();
});

const SOURCE = readFileSync(join(process.cwd(), 'src/components/AutomationsView.tsx'), 'utf8');

describe('automations never claim a run history they do not have', () => {
  it('renders no fabricated run counters', () => {
    render(<AutomationsView lang="ar" onBackToChat={() => {}} />);
    const text = document.body.textContent || '';
    // The old UI asserted "عدد مرات التشغيل: 14" for work that never happened.
    expect(text).not.toMatch(/عدد مرات التشغيل/);
    expect(text).not.toMatch(/آخر تشغيل/);
    expect(text).not.toMatch(/Today, 09:00/);
  });

  it('starts empty and does not claim that a scheduler exists', () => {
    render(<AutomationsView lang="ar" onBackToChat={() => {}} />);
    expect(screen.getByText(/لا تخزين دائم أو جدولة/)).toBeTruthy();
    expect(screen.queryByText(/مثال · لم يُشغَّل/)).toBeNull();
    expect(screen.queryByText('تشغيل الآن')).toBeNull();
  });

  it('reports the scheduler boundary in English too', () => {
    render(<AutomationsView lang="en" onBackToChat={() => {}} />);
    expect(screen.getByText(/in-memory drafts; no persistence or scheduler/)).toBeTruthy();
    expect(screen.queryByText(/Example · never run/)).toBeNull();
  });

  it('has no unbacked run counters in the source at all', () => {
    // A guard on the shape, not on today's values: reintroducing a counter field
    // is the failure, because there is still no schedule reading it.
    expect(SOURCE).not.toMatch(/runsCount\s*:/);
    expect(SOURCE).not.toMatch(/lastRun(Ar|En)\s*:/);
  });
});
