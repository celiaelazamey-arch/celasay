// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import AgentChatPanel from '@/components/AgentChatPanel';
import { presentAgentError } from '@/lib/agentUiError';
import { sanitizeMessage } from '@/lib/storage';
import type { AgentProgress } from '@/types/arena';

afterEach(() => { cleanup(); vi.useRealTimers(); });
function panel(progress?: AgentProgress, detail?: string) {
  return <AgentChatPanel lang="ar" mode="agent" onChangeMode={vi.fn()} selectedModelId="auto"
    onChangeModel={vi.fn()} messages={detail ? [{ id: 'e', role: 'assistant', content: 'تعذّر إكمال الطلب. يرجى المحاولة مرة أخرى.', timestamp: 'now', errorDetail: detail }] : [{ id: 'u', role: 'user', content: 'hello', timestamp: 'now' }]}
    isRunning={!detail} progress={progress} onStop={vi.fn()} onNewSession={vi.fn()} connectors={[]}
    onOpenConnectors={vi.fn()} onSendPrompt={vi.fn()} onVoteBattle={vi.fn()} workspaceOpen={false}
    onToggleWorkspace={vi.fn()} onFocusFileInStudio={vi.fn()} repoName="test" branchName="main" />;
}

describe('honest progress and readable failures', () => {
  it('a slow response remains neutral without events; real events alone update the label', () => {
    vi.useFakeTimers();
    const view = render(panel());
    act(() => { vi.advanceTimersByTime(12_000); });
    expect(screen.getByRole('status').textContent).toContain('جارٍ العمل');
    expect(screen.queryByText('التنفيذ المعزول')).toBeNull();
    expect(screen.queryByText('المعاينة الحية')).toBeNull();
    view.rerender(panel('tool-ok'));
    expect(screen.getByRole('status').textContent).toContain('أبلغ الخادم عن اكتمال خطوة أداة');
    expect(screen.queryByText('المعاينة الحية')).toBeNull();
  });
  it('shows neutral progress and an active stop control even before a message appears', () => {
    const onStop = vi.fn();
    render(React.cloneElement(panel(), { messages: [], isRunning: true, onStop }));
    expect(screen.getByRole('status').textContent).toContain('جارٍ العمل');
    expect(screen.queryByTestId('launcher-home')).toBeNull();
    fireEvent.click(screen.getByLabelText('إيقاف التنفيذ'));
    expect(onStop).toHaveBeenCalledOnce();
  });
  it.each([
    ['HTTP 500', 'HTTP 500'], ['stream-error', 'stream-error'], ['ECONNREFUSED at private host', 'ECONNREFUSED'],
  ])('maps %s to a safe message with a sanitized diagnostic', (raw, detail) => {
    const result = presentAgentError(new Error(raw), 'ar');
    expect(result.detail).toBe(detail);
    expect(result.message).not.toMatch(/500|stream-error|ECONNREFUSED/);
    expect(result.message).toMatch(/حاول|المحاولة/);
  });
  it('describes ECONNREFUSED without assuming the user is offline', () => {
    const result = presentAgentError(new Error('ECONNREFUSED'), 'ar');
    expect(result.message).toBe('تعذّر الوصول إلى الخدمة. حاول بعد قليل، أو تحقّق من اتصالك إن استمرت المشكلة.');
    expect(result.detail).toBe('ECONNREFUSED');
  });
  it.each([
    [400, 'تحقّق من طلبك وحاول مرة أخرى.'],
    [422, 'تحقّق من طلبك وحاول مرة أخرى.'],
    [403, 'لا تملك صلاحية لهذا الإجراء.'],
    [404, 'تعذّر العثور على الخدمة المطلوبة. يرجى المحاولة لاحقًا.'],
    [500, 'تعذّر إكمال الطلب. يرجى المحاولة مرة أخرى.'],
  ])('presents HTTP %s with an appropriate explanation', (status, message) => {
    expect(presentAgentError(new Error(`HTTP ${status}`), 'ar')).toEqual({ message, detail: `HTTP ${status}` });
  });
  it('renders a restored message without a technical code or an undefined placeholder', () => {
    const restored = sanitizeMessage({ id: '1', role: 'assistant', content: 'تعذّر إكمال الطلب. يرجى المحاولة مرة أخرى.', timestamp: 'now' });
    const view = render(React.cloneElement(panel(), { messages: [restored!], isRunning: false }));
    expect(screen.getByText('تعذّر إكمال الطلب. يرجى المحاولة مرة أخرى.')).toBeDefined();
    expect(screen.queryByText('تفاصيل تقنية')).toBeNull();
    expect(view.container.textContent).not.toContain('undefined');
  });
  it('shows diagnostic codes only inside initially closed details and restores safe codes', () => {
    render(panel(undefined, 'HTTP 500'));
    const summary = screen.getByText('تفاصيل تقنية');
    const details = summary.closest('details')!;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain('HTTP 500');
    expect(sanitizeMessage({ id: '1', role: 'assistant', content: 'failed', timestamp: 'now', errorDetail: 'HTTP 500' })?.errorDetail).toBe('HTTP 500');
    expect(sanitizeMessage({ id: '1', role: 'assistant', content: 'failed', timestamp: 'now', errorDetail: 'secret url' })?.errorDetail).toBeUndefined();
  });
});
