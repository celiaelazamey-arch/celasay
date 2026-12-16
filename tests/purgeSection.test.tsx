// @vitest-environment jsdom
/**
 * عقد واجهة المحو المحكوم:
 * - العلم المعطل يخفي الواجهة fail-closed.
 * - لا موافقة أخيرة بلا preview حقيقية معروضة.
 * - النجاح لا يظهر إلا مع outcome=verified.
 * - partial/unknown يقفل الإعادة العمياء ولا يقول «لم يُحذف شيء».
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import PurgeDataSection from '@/components/PurgeDataSection';

type Call = { url: string; body: Record<string, unknown> };

const PREVIEW = {
  sessions: 1,
  messages: 2,
  files: 1,
  connectors: 1,
  idempotencyRows: 0,
  responseCacheRows: 0,
  offlineQueueRows: 0,
  totalTargets: 5,
};

function stubFetch(
  handler: (body: Record<string, unknown>) => { status: number; json: unknown },
  enabled = true
) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') {
        return new Response(JSON.stringify({ ok: true, enabled }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      calls.push({ url: String(input), body });
      const { status, json } = handler(body);
      return new Response(JSON.stringify(json), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    })
  );
  return calls;
}

const onVerifiedPurge = vi.fn();

beforeEach(() => {
  onVerifiedPurge.mockReset();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PurgeDataSection', () => {
  it('يعلن المعطّل بدل إخفائه: تنبيه صريح وصفر أوامر حذف عندما يكون العلم معطّلًا', async () => {
    const calls = stubFetch(() => ({ status: 500, json: {} }), false);
    render(<PurgeDataSection lang="ar" onVerifiedPurge={onVerifiedPurge} />);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    // [8] المعطّل يُعلَن لا يُخفى: لا نموذج خطر، لكن القارئ يعرف أن المسار موجود ومعطّل.
    expect(await screen.findByTestId('purge-disabled-notice')).toBeTruthy();
    expect(screen.getByText(/PURGE_OPS_ENABLED=false/)).toBeTruthy();
    expect(screen.queryByText(/منطقة الخطر/)).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('يعطّل زر المعاينة حتى تُكتب الكلمة حرفيًا', async () => {
    stubFetch(() => ({
      status: 200,
      json: { ok: true, step: 'preview', confirmToken: 't', preview: PREVIEW },
    }));
    render(<PurgeDataSection lang="ar" onVerifiedPurge={onVerifiedPurge} />);

    const button = await screen.findByRole('button', { name: /أنشئ معاينة المحو/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    const input = screen.getByLabelText(/اكتب «احذف» لطلب المعاينة/) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'احذ' } });
    expect(button.disabled).toBe(true);
    fireEvent.change(input, { target: { value: 'احذف' } });
    expect(button.disabled).toBe(false);
  });

  it('يعلن النطاق والاستثناءات قبل زر المعاينة', async () => {
    stubFetch(() => ({ status: 200, json: { ok: true, step: 'preview', confirmToken: 't', preview: PREVIEW } }));
    render(<PurgeDataSection lang="ar" onVerifiedPurge={onVerifiedPurge} />);
    const button = await screen.findByRole('button', { name: /أنشئ معاينة المحو/ });
    const scope = document.querySelector('ul')?.textContent ?? '';
    expect(scope).toContain('يبقى حساب الدخول');
    expect(scope).toContain('لا يُلغى تفويض');
    expect(scope).toContain('localStorage');
    const list = document.querySelector('ul');
    expect(list).toBeTruthy();
    expect(list!.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('يعرض preview ثم يرسل الموافقة النهائية منفصلة', async () => {
    const calls = stubFetch((body) =>
      body.step === 'commit'
        ? {
            status: 200,
            json: {
              ok: true,
              step: 'done',
              outcome: 'verified',
              deleted: { deletedSessions: 1 },
            },
          }
        : {
            status: 200,
            json: { ok: true, step: 'preview', confirmToken: 'tok-1', preview: PREVIEW },
          }
    );
    render(<PurgeDataSection lang="ar" onVerifiedPurge={onVerifiedPurge} />);

    fireEvent.change(await screen.findByLabelText(/اكتب «احذف» لطلب المعاينة/), { target: { value: 'احذف' } });
    fireEvent.click(screen.getByRole('button', { name: /أنشئ معاينة المحو/ }));

    await screen.findByText(/sessions=1/);
    const commit = screen.getByRole('button', { name: /امحُ النطاق المعروض نهائيًا/ });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({ url: '/api/supabase/purge', body: { confirm: 'احذف' } });

    fireEvent.click(commit);
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1].body).toEqual({ confirm: 'احذف', step: 'commit', confirmToken: 'tok-1' });
    expect(await screen.findByText(/اكتمل المحو وتحقق الخادم/)).toBeTruthy();
    expect(screen.getByText(/deletedSessions=1/)).toBeTruthy();
    expect(onVerifiedPurge).toHaveBeenCalledTimes(1);
  });

  it('يتراجع بعد المعاينة بلا إرسال commit', async () => {
    const calls = stubFetch(() => ({
      status: 200,
      json: { ok: true, step: 'preview', confirmToken: 'tok-1', preview: PREVIEW },
    }));
    render(<PurgeDataSection lang="ar" onVerifiedPurge={onVerifiedPurge} />);
    fireEvent.change(await screen.findByLabelText(/اكتب «احذف» لطلب المعاينة/), { target: { value: 'احذف' } });
    fireEvent.click(screen.getByRole('button', { name: /أنشئ معاينة المحو/ }));
    await screen.findByRole('button', { name: /امحُ النطاق المعروض نهائيًا/ });

    fireEvent.click(screen.getByRole('button', { name: /تراجع/ }));
    expect(screen.getByRole('button', { name: /أنشئ معاينة المحو/ })).toBeTruthy();
    expect(calls).toHaveLength(1);
  });

  it('يقول إن التنفيذ لم يبدأ إذا فشلت المعاينة أو الحد', async () => {
    stubFetch(() => ({ status: 429, json: { ok: false, error: 'rate-limited' } }));
    render(<PurgeDataSection lang="ar" onVerifiedPurge={onVerifiedPurge} />);
    fireEvent.change(await screen.findByLabelText(/اكتب «احذف» لطلب المعاينة/), { target: { value: 'احذف' } });
    fireEvent.click(screen.getByRole('button', { name: /أنشئ معاينة المحو/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('لم يُنفَّذ حذف');
  });

  it('partial يقفل إعادة الإرسال ويعرض الباقي دون ادعاء النجاح', async () => {
    stubFetch((body) =>
      body.step === 'commit'
        ? {
            status: 409,
            json: {
              ok: false,
              error: 'purge-partial',
              outcome: 'partial',
              remaining: { ...PREVIEW, sessions: 0, messages: 0, files: 0, connectors: 0, totalTargets: 1, offlineQueueRows: 1 },
            },
          }
        : { status: 200, json: { ok: true, step: 'preview', confirmToken: 'tok-1', preview: PREVIEW } }
    );
    render(<PurgeDataSection lang="ar" onVerifiedPurge={onVerifiedPurge} />);
    fireEvent.change(await screen.findByLabelText(/اكتب «احذف» لطلب المعاينة/), { target: { value: 'احذف' } });
    fireEvent.click(screen.getByRole('button', { name: /أنشئ معاينة المحو/ }));
    fireEvent.click(await screen.findByRole('button', { name: /امحُ النطاق المعروض نهائيًا/ }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('جزئية أو غير محسومة');
    expect(alert.textContent).toContain('totalTargets=1');
    expect(screen.queryByRole('button', { name: /امحُ النطاق/ })).toBeNull();
    expect(screen.queryByText(/اكتمل المحو/)).toBeNull();
    expect(onVerifiedPurge).not.toHaveBeenCalled();
  });

  it('انقطاع المتصفح بعد commit يُعرض كـunknown لا «لم يُحذف شيء»', async () => {
    let posts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        if ((init?.method ?? 'GET') === 'GET') {
          return new Response(JSON.stringify({ ok: true, enabled: true }), { status: 200 });
        }
        posts += 1;
        if (posts === 1) {
          return new Response(JSON.stringify({ ok: true, step: 'preview', confirmToken: 'tok', preview: PREVIEW }), { status: 200 });
        }
        throw new TypeError('connection lost');
      })
    );
    render(<PurgeDataSection lang="ar" onVerifiedPurge={onVerifiedPurge} />);
    fireEvent.change(await screen.findByLabelText(/اكتب «احذف» لطلب المعاينة/), { target: { value: 'احذف' } });
    fireEvent.click(screen.getByRole('button', { name: /أنشئ معاينة المحو/ }));
    fireEvent.click(await screen.findByRole('button', { name: /امحُ النطاق المعروض نهائيًا/ }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('النتيجة غير محسومة');
    expect(alert.textContent).not.toContain('لم يُحذف شيء');
    expect(onVerifiedPurge).not.toHaveBeenCalled();
  });
});
