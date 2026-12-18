// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import WideResearchView from '@/components/WideResearchView';

afterEach(cleanup);

describe('Wide Research reports only real results', () => {
  it('starts with no generated scores and refuses to fabricate a completed batch', () => {
    render(<WideResearchView lang="ar" onBackToChat={() => {}} />);
    expect(screen.getByText('لا توجد نتائج حقيقية بعد.')).toBeTruthy();
    expect(screen.queryByText('9.8')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /تحقق من توفر البحث الحي/ }));
    expect(screen.getByRole('status').textContent).toMatch(/لم تُنشأ نتائج أو تقييمات/);
    expect(screen.queryByText('9.8')).toBeNull();
  });

  it('disables export until a real result set exists', () => {
    render(<WideResearchView lang="en" onBackToChat={() => {}} />);
    expect(screen.getByRole('button', { name: /Copy Markdown/ }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: /Save to Library/ }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('Not connected')).toBeTruthy();
  });
});
