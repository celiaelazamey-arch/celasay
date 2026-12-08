// @vitest-environment jsdom
/**
 * عقد واجهة «احذف بياناتي» — ما لا يجوز أن ينكسر في أي إعادة كتابة:
 *
 *   1. الزرّ **معطّل** حتى تُكتب الكلمة حرفيًا.
 *   2. الخطوة الأولى **لا تحذف**: تطلب رمزًا فقط.
 *   3. لا حذف بلا ضغط صريح على «احذف نهائيًا الآن» بعد الرمز.
 *   4. الفشل يقول «لم يُحذف شيء» — لا رسالة غامضة بعد عملية لا رجعة فيها.
 *
 * الشبكة وحدها مزيّفة؛ المكوّن يعمل كما هو.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import PurgeDataSection from '@/components/PurgeDataSection';

type Call = { url: string; body: Record<string, unknown> };

function stubFetch(handler: (body: Record<string, unknown>) => { status: number; json: unknown }) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      calls.push({ url: String(input), body });
      const { status, json } = handler(body);
      return new Response(JSON.stringify(json), { status });
    })
  );
  return calls;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PurgeDataSection', () => {
  it('يعطّل زرّ الحذف حتى تُكتب الكلمة حرفيًا', async () => {
    stubFetch(() => ({ status: 200, json: { ok: true, step: 'confirm', confirmToken: 't' } }));
    render(<PurgeDataSection lang="ar" />);

    const button = screen.getByRole('button', { name: /متابعة إلى التأكيد الأخير/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    const input = screen.getByLabelText(/اكتب «احذف» للتأكيد/) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'احذ' } });
    expect(button.disabled).toBe(true);

    fireEvent.change(input, { target: { value: 'احذف' } });
    expect(button.disabled).toBe(false);
  });

  it('يعلن نطاق الحذف قبل الزر: ما لن يُحذف أيضًا', async () => {
    // الاحتكاك الإيجابي ليس تحذيرًا عامًّا: المستخدم يجب أن يعرف ما **لن**
    // يُحذف بأكثر مما يعرف ما سيُحذف، لأن التوقع الخاطئ («حذف حسابي») هو
    // مصدر الندم الأول. القائمة مرآة `docs/DATA-RETENTION.md` §3-ب.
    stubFetch(() => ({ status: 200, json: { ok: true, confirmToken: 't' } }));
    render(<PurgeDataSection lang="ar" />);
    const scope = document.querySelector('ul')?.textContent ?? '';
    expect(scope).toContain('يبقى حساب الدخول');
    expect(scope).toContain('لا يُلغى تفويض');
    expect(scope).toContain('localStorage');
    // النطاق يظهر قبل الزر في ترتيب DOM لا بعده.
    const button = screen.getByRole('button', { name: /متابعة إلى التأكيد الأخير/ });
    const list = document.querySelector('ul');
    expect(list).toBeTruthy();
    expect(list!.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('ينفّذ خطوتين: طلب رمز ثم تأكيد نهائي منفصل', async () => {
    const calls = stubFetch((body) =>
      body.step === 'commit'
        ? { status: 200, json: { ok: true, step: 'done', deleted: { deletedSessions: 2 } } }
        : { status: 200, json: { ok: true, step: 'confirm', confirmToken: 'tok-1' } }
    );
    render(<PurgeDataSection lang="ar" />);

    fireEvent.change(screen.getByLabelText(/اكتب «احذف» للتأكيد/), { target: { value: 'احذف' } });
    fireEvent.click(screen.getByRole('button', { name: /متابعة إلى التأكيد الأخير/ }));

    // بعد الخطوة الأولى: لا نداء حذف، بل ظهر زرّ التأكيد النهائي.
    await screen.findByRole('button', { name: /احذف نهائيًا الآن/ });
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toEqual({ confirm: 'احذف' });
    expect(calls[0].url).toBe('/api/supabase/purge');

    fireEvent.click(screen.getByRole('button', { name: /احذف نهائيًا الآن/ }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1].body).toEqual({ confirm: 'احذف', step: 'commit', confirmToken: 'tok-1' });
    expect(await screen.findByText(/deletedSessions=2/)).toBeTruthy();
  });

  it('يتراجع بلا حذف حين يُضغط «تراجع»', async () => {
    const calls = stubFetch(() => ({
      status: 200,
      json: { ok: true, step: 'confirm', confirmToken: 'tok-1' },
    }));
    render(<PurgeDataSection lang="ar" />);
    fireEvent.change(screen.getByLabelText(/اكتب «احذف» للتأكيد/), { target: { value: 'احذف' } });
    fireEvent.click(screen.getByRole('button', { name: /متابعة إلى التأكيد الأخير/ }));
    await screen.findByRole('button', { name: /احذف نهائيًا الآن/ });

    fireEvent.click(screen.getByRole('button', { name: /تراجع/ }));
    expect(screen.getByRole('button', { name: /متابعة إلى التأكيد الأخير/ })).toBeTruthy();
    expect(calls).toHaveLength(1);
  });

  it('يقول صراحةً إن شيئًا لم يُحذف عند تجاوز الحدّ', async () => {
    stubFetch(() => ({ status: 429, json: { ok: false, error: 'purge-rate-limited' } }));
    render(<PurgeDataSection lang="ar" />);
    fireEvent.change(screen.getByLabelText(/اكتب «احذف» للتأكيد/), { target: { value: 'احذف' } });
    fireEvent.click(screen.getByRole('button', { name: /متابعة إلى التأكيد الأخير/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('لم يُحذف شيء');
  });

  it('يعود إلى الحالة الأولى حين يُرفض الرمز في الخطوة الثانية', async () => {
    stubFetch((body) =>
      body.step === 'commit'
        ? { status: 403, json: { ok: false, error: 'token-expired' } }
        : { status: 200, json: { ok: true, step: 'confirm', confirmToken: 'tok-1' } }
    );
    render(<PurgeDataSection lang="en" />);
    fireEvent.change(screen.getByLabelText(/Type .* to confirm/), { target: { value: 'احذف' } });
    fireEvent.click(screen.getByRole('button', { name: /Continue to final confirmation/ }));
    await screen.findByRole('button', { name: /Delete permanently now/ });
    fireEvent.click(screen.getByRole('button', { name: /Delete permanently now/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('Nothing was deleted');
    expect(screen.getByRole('button', { name: /Continue to final confirmation/ })).toBeTruthy();
  });
});
