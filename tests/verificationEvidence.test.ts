// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import VerificationBadge from '../src/components/VerificationBadge';
import type { OutputVerificationSummary } from '../src/types/arena';

/**
 * «التحقق أهم من الثقة» — الجزء الذي كان ناقصًا.
 *
 * `OutputVerification` كان يُحسب في `buildTurnResult` ثم يُهمَل عند حدود
 * الواجهة. هنا يُقاس أن نتيجته **تُعرض**، وأن الدليل المدفوع في
 * `docs/evidence/output-verification.json` لم يتقادم.
 */

const base: OutputVerificationSummary = {
  jsonValid: true,
  rejectedPaths: [],
  duplicatePaths: [],
  truncatedFileCount: 0,
  totalBytesCapped: false,
  invalidJsonFiles: [],
  externalAssetWarnings: [],
  passed: true,
};

afterEach(() => cleanup());

describe('شارة الفحص — لا «نجح» بلا فحص', () => {
  it('فحص ناجح يعرض «مخرجات محقَّقة»', () => {
    render(React.createElement(VerificationBadge, { verification: base, lang: 'ar' }));
    const badge = screen.getByTestId('verification-badge');
    expect(badge.getAttribute('data-passed')).toBe('true');
    expect(screen.getByText('مخرجات محقَّقة')).toBeTruthy();
  });

  it('مسار مرفوض واحد كافٍ لإسقاط الشارة — وذكر العدد', () => {
    render(
      React.createElement(VerificationBadge, {
        verification: { ...base, rejectedPaths: ['../etc/passwd'], passed: false },
        lang: 'ar',
      })
    );
    expect(screen.getByTestId('verification-badge').getAttribute('data-passed')).toBe('false');
    expect(screen.getByText('1 ملاحظة فحص')).toBeTruthy();
  });

  it('الأصل الخارجي المحجوب يُعدّ سببًا معلنًا لا تحذيرًا صامتًا', () => {
    render(
      React.createElement(VerificationBadge, {
        verification: {
          ...base,
          externalAssetWarnings: [{ path: 'index.html', urls: ['https://cdn.example/x.js'] }],
          passed: false,
        },
        lang: 'en',
      })
    );
    const badge = screen.getByTestId('verification-badge');
    expect(badge.getAttribute('title')).toContain('external asset');
    expect(screen.getByText('1 check issue(s)')).toBeTruthy();
  });

  it('ملف JSON تالف وغلاف غير صالح يُجمعان في العدّ', () => {
    render(
      React.createElement(VerificationBadge, {
        verification: { ...base, jsonValid: false, invalidJsonFiles: ['a.json'], passed: false },
        lang: 'en',
      })
    );
    expect(screen.getByText('2 check issue(s)')).toBeTruthy();
  });
});

describe('دليل الفحص المدفوع', () => {
  const path = 'docs/evidence/output-verification.json';

  it('الملف موجود ويحمل ok=true وأرقامًا حقيقية', () => {
    expect(existsSync(path)).toBe(true);
    const evidence = JSON.parse(readFileSync(path, 'utf8')) as {
      ok: boolean;
      passed: number;
      failed: number;
      tests: string[];
      scope: { real: string[]; simulated: string[]; notProven: string[] };
    };
    expect(evidence.ok).toBe(true);
    expect(evidence.failed).toBe(0);
    expect(evidence.passed).toBeGreaterThan(0);
    // النطاق مُعلن: لا ادعاء شبكة حقيقية.
    expect(evidence.scope.simulated.length).toBeGreaterThan(0);
    expect(evidence.scope.notProven.length).toBeGreaterThan(0);
  });

  it('لا يتقادم: بصمة كل اختبار مطابقة لملفه على القرص', () => {
    // هذا الحارس هو ما يمنع «نجاح» قديمًا يبقى مدفوعًا بعد تغيير الاختبار.
    const evidence = JSON.parse(readFileSync(path, 'utf8')) as {
      tests: string[];
      testsSha256: Record<string, string>;
    };
    for (const file of evidence.tests) {
      const actual = createHash('sha256').update(readFileSync(file)).digest('hex');
      expect(actual, `stale evidence for ${file}`).toBe(evidence.testsSha256[file]);
    }
  });

  it('الملف لا يحمل طابعًا زمنيًا (وإلا انكسر فحص الانحراف في CI)', () => {
    const raw = readFileSync(path, 'utf8');
    expect(raw).not.toMatch(/20\d\d-\d\d-\d\dT/);
  });
});

describe('الحقول الثلاثة التي طلبها المالك — تُعرض فعلاً لا تُحسب فقط', () => {
  it('قصّ الملفات يظهر كرقم في الشارة', () => {
    render(
      React.createElement(VerificationBadge, {
        verification: { ...base, truncatedFileCount: 3, passed: false },
        lang: 'en',
      })
    );
    expect(screen.getByTestId('verification-badge').getAttribute('title')).toContain('3 truncated file(s)');
  });

  it('الثلاثة معًا (JSON غير صالح + مسار مرفوض + قصّ) تُعدّ ثلاثة أسباب', () => {
    render(
      React.createElement(VerificationBadge, {
        verification: {
          ...base,
          jsonValid: false,
          rejectedPaths: ['../../etc/passwd'],
          truncatedFileCount: 1,
          passed: false,
        },
        lang: 'ar',
      })
    );
    const badge = screen.getByTestId('verification-badge');
    expect(badge.getAttribute('data-passed')).toBe('false');
    const title = badge.getAttribute('title') ?? '';
    for (const text of ['JSON', 'مسار', 'مقصوص']) expect(title).toContain(text);
  });
});

describe('شارة الظل — لا تختلط بالفحص', () => {
  it('ملاحظات الخطة تظهر كشارة مستقلة', () => {
    render(
      React.createElement(VerificationBadge, {
        verification: base,
        planShadowChecks: 2,
        lang: 'ar',
      })
    );
    expect(screen.getByTestId('plan-shadow-badge')).toBeTruthy();
    expect(screen.getByText('2 ملاحظة خطة')).toBeTruthy();
  });

  it('صفر ملاحظات = لا شارة ظل (لا «فحص نظيف» مختلق)', () => {
    render(
      React.createElement(VerificationBadge, { verification: base, planShadowChecks: 0, lang: 'ar' })
    );
    expect(screen.queryByTestId('plan-shadow-badge')).toBeNull();
  });

  it('غياب العدد = لا شارة ظل', () => {
    render(React.createElement(VerificationBadge, { verification: base, lang: 'en' }));
    expect(screen.queryByTestId('plan-shadow-badge')).toBeNull();
  });

  it('ملاحظات الظل لا تُغيّر حكم الفحص', () => {
    render(
      React.createElement(VerificationBadge, {
        verification: base,
        planShadowChecks: 5,
        lang: 'en',
      })
    );
    expect(screen.getByTestId('verification-badge').getAttribute('data-passed')).toBe('true');
  });
});
