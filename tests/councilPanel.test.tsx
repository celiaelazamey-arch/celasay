// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import CouncilPanel from '@/components/CouncilPanel';
import type { CouncilRecord } from '@/types/arena';

/**
 * [8] وسم الصدق على السطح نفسه: اللواء الاستشاري لا يُعرض دون بيان أنه
 * توصية لا تنفيذ — والاختبار يقرأ الـHTML المُصيَّر لا النيّة.
 */

const RECORD: CouncilRecord = {
  prompt: 'اختبار',
  opinions: [],
  decision: 'proceed-with-conditions',
  rationale: 'سبب تجريبي',
  liveSeats: 1,
  simulatedSeats: 2,
};

describe('CouncilPanel — advisory scope is on the panel itself', () => {
  it('renders the no-execution-authority banner in Arabic', () => {
    const html = renderToStaticMarkup(createElement(CouncilPanel, { council: RECORD, lang: 'ar' }));
    expect(html).toContain('data-testid="council-scope"');
    expect(html).toContain('المجلس استشاري');
    expect(html).toContain('سلطة تنفيذ');
    expect(html).toContain('CELIA-ENGINEERING-LAWS-AR.md');
  });

  it('renders the same scope in English', () => {
    const html = renderToStaticMarkup(createElement(CouncilPanel, { council: RECORD, lang: 'en' }));
    expect(html).toContain('The council is advisory');
    expect(html).toContain('no execution authority');
  });
});
