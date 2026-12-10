import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const redisState = vi.hoisted(() => ({
  configured: false,
  client: null as null | {
    incr: (key: string) => Promise<number>;
    expire: (key: string, seconds: number) => Promise<number>;
    mget: (...keys: string[]) => Promise<(number | string | null)[]>;
  },
}));

vi.mock('@/lib/redis', () => ({
  isRedisConfigured: () => redisState.configured,
  getRedis: () => redisState.client,
}));

import {
  CONNECTOR_LATENCY_BUCKETS,
  CONNECTOR_METRIC_OUTCOMES,
  CONNECTOR_METRIC_SERVICES,
  classifyConnectorFailure,
  connectorLatencyBucket,
  connectorMetricKey,
  connectorMetricsUtcDay,
  getConnectorMetrics,
  observeConnectorOperation,
  recordConnectorMetric,
  resetConnectorMetrics,
} from '@/lib/connectorMetrics';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  resetConnectorMetrics();
  redisState.configured = false;
  redisState.client = null;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('closed, privacy-safe metric dimensions', () => {
  it('uses only fixed service, outcome, and latency labels in keys', () => {
    const day = '2026-12-09';
    const keys: string[] = [];
    for (const service of CONNECTOR_METRIC_SERVICES) {
      for (const outcome of CONNECTOR_METRIC_OUTCOMES) {
        keys.push(connectorMetricKey(day, service, outcome));
      }
      for (const bucket of CONNECTOR_LATENCY_BUCKETS) {
        keys.push(connectorMetricKey(day, service, `latency-${bucket}`));
      }
    }

    const allowed = new RegExp(
      `^celasay:metrics:connector:${day}:(${CONNECTOR_METRIC_SERVICES.join('|')}):` +
        `(${CONNECTOR_METRIC_OUTCOMES.join('|')}|latency-(${CONNECTOR_LATENCY_BUCKETS.join('|')}))$`
    );
    expect(keys).toHaveLength(
      CONNECTOR_METRIC_SERVICES.length *
        (CONNECTOR_METRIC_OUTCOMES.length + CONNECTOR_LATENCY_BUCKETS.length)
    );
    for (const key of keys) expect(key).toMatch(allowed);
  });

  it('never places user data, resources, URLs, errors, content, or secrets in Redis writes', async () => {
    const incr = vi.fn(async () => 1);
    const expire = vi.fn(async () => 1);
    redisState.configured = true;
    redisState.client = { incr, expire, mget: async () => [] };

    const forbidden = [
      'user-9f882',
      'person@example.com',
      'resource_123456789',
      'https://provider.example/private',
      'raw provider error detail',
      'private prompt content',
      'access-token-secret',
      'refresh-token-secret',
    ];
    await observeConnectorOperation('github', 'read', async () => {
      throw new Error(forbidden.join(' | '));
    }).catch(() => undefined);
    recordConnectorMetric('person@example.com' as never, 'success', 1);
    recordConnectorMetric('github', 'access-token-secret' as never, 1);
    await flush();

    expect(incr).toHaveBeenCalledTimes(2);
    const redisPayload = JSON.stringify({
      incr: incr.mock.calls,
      expire: expire.mock.calls,
    }).toLowerCase();
    for (const value of forbidden) expect(redisPayload).not.toContain(value.toLowerCase());
    expect(redisPayload).not.toMatch(/@|https?:\/\//);
    expect(redisPayload).toMatch(/github:failure/);
    expect(redisPayload).toMatch(/github:latency-(lt250|lt1000|lt3000|lt8000|gte8000)/);

    const reportPayload = JSON.stringify(await getConnectorMetrics()).toLowerCase();
    for (const value of forbidden) expect(reportPayload).not.toContain(value.toLowerCase());
    expect(reportPayload).not.toMatch(/@|https?:\/\//);
  });

  it('uses UTC day keys without identifiers', () => {
    const now = Date.UTC(2026, 11, 9, 23, 59, 59);
    expect(connectorMetricsUtcDay(now)).toBe('2026-12-09');
    expect(connectorMetricKey('2026-12-09', 'linear', 'success')).toBe(
      'celasay:metrics:connector:2026-12-09:linear:success'
    );
  });
});

describe('recording and best-effort isolation', () => {
  it('records outcomes and closed latency buckets in process memory', async () => {
    recordConnectorMetric('dropbox', 'success', 249);
    recordConnectorMetric('dropbox', 'timeout', 250);
    recordConnectorMetric('dropbox', 'rate-limited', 1000);
    recordConnectorMetric('dropbox', 'refresh-failed', 3000);
    recordConnectorMetric('dropbox', 'failure', 8000);

    const report = await getConnectorMetrics();
    const stats = report.services.dropbox;
    expect(report.source).toBe('memory');
    expect(report.window).toBe('process');
    expect(stats.total).toBe(5);
    expect(stats.failures).toBe(4);
    expect(report.failures).toBe(4);
    expect(stats.outcomes).toEqual({
      success: 1,
      failure: 4,
      timeout: 1,
      'rate-limited': 1,
      'refresh-failed': 1,
    });
    expect(stats.latency).toEqual({
      lt250: 1,
      lt1000: 1,
      lt3000: 1,
      lt8000: 1,
      gte8000: 1,
    });
    expect(stats.state).toBe('degraded');
    expect(report.state).toBe('degraded');
  });

  it('returns no-data honestly and active before the minimum degradation sample', async () => {
    expect((await getConnectorMetrics()).state).toBe('no-data');
    recordConnectorMetric('notion', 'failure', 10);
    const report = await getConnectorMetrics();
    expect(report.services.notion.state).toBe('active');
    expect(report.services.notion.failureRate).toBe(1);
  });

  it('never changes the measured operation value or original error', async () => {
    await expect(
      observeConnectorOperation('gmail', 'read', async () => ({ unchanged: true }))
    ).resolves.toEqual({ unchanged: true });

    const original = new Error('provider detail that must not become a label');
    await expect(
      observeConnectorOperation('gmail', 'read', async () => {
        throw original;
      })
    ).rejects.toBe(original);

    const stats = (await getConnectorMetrics()).services.gmail;
    expect(stats.outcomes.success).toBe(1);
    expect(stats.outcomes.failure).toBe(1);
  });

  it('swallows synchronous and asynchronous Redis write failures', async () => {
    redisState.configured = true;
    redisState.client = {
      incr: () => {
        throw new Error('sync redis failure');
      },
      expire: async () => 1,
      mget: async () => {
        throw new Error('read failure');
      },
    };
    expect(() => recordConnectorMetric('calendar', 'success', 12)).not.toThrow();
    expect((await getConnectorMetrics()).services.calendar.outcomes.success).toBe(1);
  });
});

describe('classification and Redis rolling window', () => {
  it('classifies refresh, timeout, rate-limit, and generic failures into closed outcomes', () => {
    expect(classifyConnectorFailure(new Error('anything'), 'refresh')).toBe('refresh-failed');
    expect(classifyConnectorFailure(new DOMException('aborted', 'AbortError'), 'read')).toBe(
      'timeout'
    );
    expect(classifyConnectorFailure(new Error('provider-failed-429'), 'read')).toBe(
      'rate-limited'
    );
    expect(classifyConnectorFailure(new Error('private detail'), 'read')).toBe('failure');
  });

  it('counts overlapping refresh and timeout failure dimensions once in the total', async () => {
    await observeConnectorOperation('linear', 'refresh', async () => {
      throw new DOMException('expired request', 'TimeoutError');
    }).catch(() => undefined);
    const stats = (await getConnectorMetrics()).services.linear;
    expect(stats.total).toBe(1);
    expect(stats.failures).toBe(1);
    expect(stats.outcomes.failure).toBe(1);
    expect(stats.outcomes.timeout).toBe(1);
    expect(stats.outcomes['refresh-failed']).toBe(1);
  });

  it('maps boundary values to the five fixed latency buckets', () => {
    expect([0, 249, 250, 999, 1000, 2999, 3000, 7999, 8000].map(connectorLatencyBucket)).toEqual([
      'lt250',
      'lt250',
      'lt1000',
      'lt1000',
      'lt3000',
      'lt3000',
      'lt8000',
      'lt8000',
      'gte8000',
    ]);
  });

  it('aggregates exactly seven UTC days and returns Redis as the source', async () => {
    const mget = vi.fn(async (...keys: string[]) =>
      keys.map((key) =>
        key.endsWith(':linear:success') || key.endsWith(':linear:latency-lt250') ? 1 : 0
      )
    );
    redisState.configured = true;
    redisState.client = { incr: async () => 2, expire: async () => 1, mget };
    const now = Date.UTC(2026, 11, 9, 9);

    const report = await getConnectorMetrics(now);
    const keys = mget.mock.calls[0] as unknown as string[];
    expect(keys).toHaveLength(
      7 *
        CONNECTOR_METRIC_SERVICES.length *
        (CONNECTOR_METRIC_OUTCOMES.length + CONNECTOR_LATENCY_BUCKETS.length)
    );
    expect(keys).toContain(connectorMetricKey('2026-12-03', 'linear', 'success'));
    expect(keys).not.toContain(connectorMetricKey('2026-12-02', 'linear', 'success'));
    expect(report.source).toBe('redis');
    expect(report.window).toBe('rolling-7d');
    expect(report.services.linear.outcomes.success).toBe(7);
    expect(report.services.linear.latency.lt250).toBe(7);
  });

  it('falls back to honest process memory when Redis reads fail', async () => {
    redisState.configured = true;
    redisState.client = {
      incr: async () => 2,
      expire: async () => 1,
      mget: async () => {
        throw new Error('upstash unavailable');
      },
    };
    recordConnectorMetric('docs', 'timeout', 9000);
    const report = await getConnectorMetrics();
    expect(report.source).toBe('memory');
    expect(report.window).toBe('process');
    expect(report.services.docs.outcomes.timeout).toBe(1);
    expect(report.services.docs.latency.gte8000).toBe(1);
  });
});
