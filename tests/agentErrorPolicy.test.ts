import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  isRetryableAutoProviderError as retryFromEngine,
  sanitizeFallbackReason as sanitizeFromEngine,
} from '../src/lib/agentEngine';
import {
  autoAttemptTimeout,
  isRetryableAutoProviderError,
  sanitizeFallbackReason,
} from '../src/lib/agentErrorPolicy';

describe('المرحلة 1 — هوية إعادة التصدير', () => {
  it('الربط المصدَّر من المحرك هو عين ربط الوحدة الجديدة', () => {
    expect(sanitizeFromEngine).toBe(sanitizeFallbackReason);
    expect(retryFromEngine).toBe(isRetryableAutoProviderError);
  });
});

describe('sanitizeFallbackReason — جدول الحالات', () => {
  it('مهلة: الرمز الصريح وأي رسالة تحوي timeout', () => {
    expect(sanitizeFallbackReason(new Error('llm-timeout'))).toBe('upstream-timeout');
    expect(sanitizeFallbackReason(new Error('LLM request timeout after 60s'))).toBe(
      'upstream-timeout'
    );
  });

  it('حدود الحجم الصريحة تمر كما هي', () => {
    expect(sanitizeFallbackReason(new Error('upstream-response-too-large'))).toBe(
      'upstream-response-too-large'
    );
    expect(sanitizeFallbackReason(new Error('upstream-stream-line-too-long'))).toBe(
      'upstream-stream-line-too-long'
    );
  });

  it('عنوان مخصص غير صالح', () => {
    expect(sanitizeFallbackReason(new Error('Custom baseUrl must use HTTPS'))).toBe(
      'invalid-custom-base-url'
    );
  });

  it('رموز الحلقة الصادقة تمر كما هي للتليمترية', () => {
    expect(sanitizeFallbackReason(new Error('loop-step-cap'))).toBe('loop-step-cap');
    expect(sanitizeFallbackReason(new Error('loop-oscillation'))).toBe('loop-oscillation');
  });

  it('استجابة فارغة وHTTP وخطأ بث', () => {
    expect(sanitizeFallbackReason(new Error('LLM API returned an empty completion'))).toBe(
      'upstream-empty-response'
    );
    expect(sanitizeFallbackReason(new Error('LLM API (openai/gpt-6-luna) returned HTTP 502'))).toBe(
      'upstream-http-502'
    );
    expect(sanitizeFallbackReason(new Error('Upstream stream error'))).toBe('upstream-stream-error');
  });

  it('لا تسرّب: مجهول وغير Error يصيران external-llm-error', () => {
    expect(sanitizeFallbackReason(new Error('token=sk-123 https://internal.example/x'))).toBe(
      'external-llm-error'
    );
    expect(sanitizeFallbackReason('llm-timeout')).toBe('external-llm-error');
    expect(sanitizeFallbackReason(undefined)).toBe('external-llm-error');
  });
});

describe('isRetryableAutoProviderError — جدول الحالات', () => {
  it('HTTP القابلة للاسترجاع عبر مزود آخر: 400 و404 و429', () => {
    for (const status of [400, 404, 429]) {
      expect(isRetryableAutoProviderError(new Error(`LLM API returned HTTP ${status}`))).toBe(true);
    }
  });

  it('HTTP الخادم: 500 و502', () => {
    for (const status of [500, 502]) {
      expect(isRetryableAutoProviderError(new Error(`LLM API returned HTTP ${status}`))).toBe(true);
    }
  });

  it('HTTP المصادقة والصلاحيات لا تُعاد محاولتها: 401 و403', () => {
    for (const status of [401, 403]) {
      expect(isRetryableAutoProviderError(new Error(`LLM API returned HTTP ${status}`))).toBe(false);
    }
  });

  it('الإجهاض العميل لا يُعاد: AbortError ورسالة aborted', () => {
    const abort = new Error('The operation was aborted');
    abort.name = 'AbortError';
    expect(isRetryableAutoProviderError(abort)).toBe(false);
    expect(isRetryableAutoProviderError(new Error('request aborted by user'))).toBe(false);
  });

  it('أصناف أخرى: شبكة حقيقية نعم، صلاحية وعنوان مخصص وغير Error لا، مهلة نعم', () => {
    expect(isRetryableAutoProviderError(new TypeError('fetch failed'))).toBe(true);
    expect(isRetryableAutoProviderError(new Error('socket hang up'))).toBe(true);
    expect(isRetryableAutoProviderError(new Error('llm-timeout'))).toBe(true);
    expect(isRetryableAutoProviderError(new Error('permission denied'))).toBe(false);
    expect(isRetryableAutoProviderError(new Error('Custom baseUrl must use HTTPS'))).toBe(false);
    expect(isRetryableAutoProviderError('llm-timeout')).toBe(false);
  });
});

describe('autoAttemptTimeout — توزيع الميزانية (Date.now مثبّت)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('يقسم المتبقي على عدد المرشحين المتبقين', () => {
    vi.spyOn(Date, 'now').mockReturnValue(10_000);
    expect(autoAttemptTimeout(16_000, 1)).toBe(6_000);
    expect(autoAttemptTimeout(16_000, 2)).toBe(3_000);
    expect(autoAttemptTimeout(16_000, 3)).toBe(2_000);
  });

  it('عدد مرشحين صفري يُعامَل كمرشح واحد', () => {
    vi.spyOn(Date, 'now').mockReturnValue(10_000);
    expect(autoAttemptTimeout(16_000, 0)).toBe(6_000);
  });

  it('موعد نهائي فائت يعطي 1ms لا صفرًا ولا سالبًا', () => {
    vi.spyOn(Date, 'now').mockReturnValue(10_000);
    expect(autoAttemptTimeout(9_000, 5)).toBe(1);
  });
});
