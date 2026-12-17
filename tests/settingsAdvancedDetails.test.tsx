// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import SettingsModal from '@/components/SettingsModal';
import type { ApiSettings } from '@/types/arena';

vi.mock('@/components/MfaSecuritySection', () => ({ default: () => null }));
vi.mock('@/components/PurgeDataSection', () => ({ default: () => null }));
afterEach(() => cleanup());

const sampleKey = ['example', 'value'].join('-');
const defaults: ApiSettings = { provider: 'auto', apiKey: '', baseUrl: '', customModel: '' };
function setup(settings: ApiSettings = defaults, lang: 'ar' | 'en' = 'ar') {
  const onSave = vi.fn();
  render(<SettingsModal open lang={lang} settings={settings} onSave={onSave} onClose={vi.fn()} onVerifiedPurge={vi.fn()} />);
  return { onSave };
}

describe('advanced connection settings', () => {
  it('keeps server-key guidance visible and advanced details closed by default', () => {
    setup();
    expect(screen.getByText('يمكن استخدام مفاتيح الخادم المهيأة دون إدخال مفتاح شخصي.')).toBeDefined();
    const summary = screen.getByText('تفاصيل متقدمة');
    const details = summary.closest('details')!;
    expect(details.open).toBe(false);
    expect(details.querySelector('#settings-apikey')).not.toBeNull();
    expect(screen.queryByText(/توجد إعدادات اتصال مخصصة/)).toBeNull();
    fireEvent.click(summary);
    expect(details.open).toBe(true);
    expect(screen.getByLabelText('API Key شخصي (اختياري)')).toBeDefined();
  });
  it('signals saved settings without revealing the key and preserves them on save', () => {
    const settings: ApiSettings = { ...defaults, provider: 'openai', apiKey: sampleKey, baseUrl: 'https://example.com/v1' };
    const { onSave } = setup(settings);
    const summary = screen.getByText(/تفاصيل متقدمة/);
    expect(summary.textContent).toContain('توجد إعدادات اتصال مخصصة');
    expect(summary.textContent).not.toContain(sampleKey);
    expect(summary.closest('details')!.open).toBe(false);
    fireEvent.click(summary);
    expect((screen.getByLabelText('Base URL مخصص (اختياري · متوافق مع OpenAI)') as HTMLInputElement).value).toBe(settings.baseUrl);
    fireEvent.click(screen.getByText('حفظ الإعدادات'));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining(settings));
  });
  it('explains how to find a retained custom address in automatic mode', () => {
    setup({ ...defaults, baseUrl: 'https://example.com/v1' });
    const summary = screen.getByText(/تفاصيل متقدمة/);
    expect(summary.textContent).toContain('توجد إعدادات اتصال مخصصة');
    fireEvent.click(summary);
    expect(screen.getByText('يوجد عنوان مخصص؛ اختر مزودًا معينًا لعرضه أو تعديله.')).toBeDefined();
    fireEvent.change(screen.getByLabelText('مزود الذكاء الاصطناعي'), { target: { value: 'openai' } });
    expect((screen.getByLabelText('Base URL مخصص (اختياري · متوافق مع OpenAI)') as HTMLInputElement).value).toBe('https://example.com/v1');
  });
  it('allows editing the connection and reflects a cleared indicator', () => {
    const { onSave } = setup({ ...defaults, provider: 'openai', apiKey: sampleKey, baseUrl: 'https://example.com' });
    const summary = screen.getByText(/تفاصيل متقدمة/);
    fireEvent.click(summary);
    fireEvent.change(screen.getByLabelText('API Key (اتركه فارغاً لاستخدام مفتاح الخادم)'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Base URL مخصص (اختياري · متوافق مع OpenAI)'), { target: { value: '' } });
    expect(screen.queryByText(/توجد إعدادات اتصال مخصصة/)).toBeNull();
    fireEvent.click(screen.getByText('حفظ الإعدادات'));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ apiKey: '', baseUrl: '' }));
  });
  it('indicates existing settings in built-in mode and keeps them when switching provider', () => {
    setup({ ...defaults, provider: 'builtin', apiKey: sampleKey });
    expect(screen.getByText('توجد إعدادات اتصال مخصصة؛ اختر مزودًا آخر لعرضها.')).toBeDefined();
    fireEvent.change(screen.getByLabelText('مزود الذكاء الاصطناعي'), { target: { value: 'openai' } });
    const summary = screen.getByText(/تفاصيل متقدمة/);
    expect(summary.textContent).toContain('توجد إعدادات اتصال مخصصة');
    fireEvent.click(summary);
    expect((screen.getByLabelText('API Key (اتركه فارغاً لاستخدام مفتاح الخادم)') as HTMLInputElement).value).toBe(sampleKey);
  });
  it('provides the English guidance and advanced disclosure', () => {
    setup(defaults, 'en');
    expect(screen.getByText('Configured server keys can be used without entering a personal key.')).toBeDefined();
    expect(screen.getByText('Advanced details').closest('details')!.open).toBe(false);
  });
});
