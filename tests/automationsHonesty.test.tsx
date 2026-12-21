// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

  it('marks design seeds as examples rather than as working automations', () => {
    render(<AutomationsView lang="ar" onBackToChat={() => {}} />);
    expect(screen.getAllByText(/مثال · لم يُشغَّل/).length).toBeGreaterThan(0);
  });

  it('marks examples in English too, so the claim is not language-dependent', () => {
    render(<AutomationsView lang="en" onBackToChat={() => {}} />);
    expect(screen.getAllByText(/Example · never run/).length).toBeGreaterThan(0);
  });

  it('keeps the manual run control, which performs a real action', () => {
    const run = vi.fn();
    render(<AutomationsView lang="ar" onBackToChat={() => {}} onRunAutomationInChat={run} />);
    expect(screen.getAllByText('إرسال إلى المحادثة').length).toBeGreaterThan(0);
  });

  it('clearly identifies scheduling as unavailable and local toggles as UI-only', () => {
    render(<AutomationsView lang="en" onBackToChat={() => {}} />);
    expect(screen.getByText(/Scheduling and event triggers are not active here/)).toBeTruthy();
    expect(screen.getByText('Manual start only')).toBeTruthy();
    expect(screen.queryByText(/Manus 3-Path Architecture|Offline Queue Ready/)).toBeNull();
    expect(screen.getAllByTitle(/Toggle this local draft marker only/).length).toBeGreaterThan(0);
  });

  it('has no unbacked run counters in the source at all', () => {
    // A guard on the shape, not on today's values: reintroducing a counter field
    // is the failure, because there is still no schedule reading it.
    expect(SOURCE).not.toMatch(/runsCount\s*:/);
    expect(SOURCE).not.toMatch(/lastRun(Ar|En)\s*:/);
  });
});
