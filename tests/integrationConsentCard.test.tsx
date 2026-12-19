// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntegrationConsentCard } from '@/components/integrations/IntegrationConsentCard';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it('does not resume on failure and permits retry', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ error: 'permission-save-failed' }, { status: 502 })).mockResolvedValueOnce(Response.json({ ok: true }));
  vi.stubGlobal('fetch', fetcher);
  const onDecision = vi.fn();
  render(<IntegrationConsentCard onDecision={onDecision} />);
  fireEvent.click(screen.getByRole('button', { name: 'Always allow globally' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Could not save');
  expect(onDecision).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Always allow globally' }));
  await waitFor(() => expect(onDecision).toHaveBeenCalledWith('always_allow'));
});
it('discloses workspace provider capabilities and uses its matching connect route', () => {
  render(<IntegrationConsentCard grant="workspace" />);
  expect(screen.getByText(/Compose and send email/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Authorize Google' }).getAttribute('href')).toContain('workspace=1');
});
