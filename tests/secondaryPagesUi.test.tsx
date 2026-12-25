// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import SecondaryPageShell from '@/components/SecondaryPageShell';

afterEach(() => cleanup());

describe('SecondaryPageShell', () => {
  it('provides a labelled RTL navigation region and marks the current section', () => {
    const { rerender } = render(
      <SecondaryPageShell current="learn">
        <h1>مسار تعليمي</h1>
      </SecondaryPageShell>,
    );

    const main = screen.getByRole('main');
    expect(main.getAttribute('dir')).toBe('rtl');
    expect(main.getAttribute('lang')).toBe('ar');

    const navigation = screen.getByRole('navigation', {
      name: 'التنقل بين أقسام Celasay',
    });
    expect(navigation.getAttribute('dir')).toBe('rtl');
    expect(screen.getByRole('link', { name: 'التعلم' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'مساحة العمل' }).getAttribute('href')).toBe('/');
    expect(screen.getByRole('link', { name: 'جولة Manus' }).getAttribute('href')).toBe(
      '/manus-tour',
    );
    expect(screen.getByRole('heading', { name: 'مسار تعليمي' })).toBeTruthy();

    rerender(
      <SecondaryPageShell current="learn" currentPath="/learn/ai-history">
        <h1>مسار تعليمي</h1>
      </SecondaryPageShell>,
    );
    expect(screen.getByRole('link', { name: 'التعلم' }).getAttribute('aria-current')).toBe(
      'location',
    );
  });

  it('keeps the dark document variant and uses normal document scrolling', () => {
    render(
      <SecondaryPageShell current="manus-tour" variant="dark" width="xl">
        <p>مستند</p>
      </SecondaryPageShell>,
    );

    const main = screen.getByRole('main');
    expect(main.className).toContain('min-h-dvh');
    expect(main.className).not.toMatch(/(?:^|\s)h-dvh(?:\s|$)/);
    expect(main.className).not.toContain('overflow-y-auto');
    expect(main.className).toContain('bg-arena-bg');
    expect(screen.getByRole('link', { name: 'جولة Manus' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });
});
