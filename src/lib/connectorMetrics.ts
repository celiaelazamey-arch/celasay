import { getRedis, isRedisConfigured } from '@/lib/redis';

/**
 * Content-free operational metrics for OAuth connectors.
 *
 * Keys are built exclusively from the closed enums below. They never include
 * a user/account/resource identifier, provider response, URL, prompt, token,
 * or raw error. Memory counters always work; Redis extends them to a shared
 * rolling seven-day window when the existing Upstash configuration is present.
 */

export const CONNECTOR_METRIC_SERVICES = [
  'google-drive',
  'gmail',
  'calendar',
  'docs',
  'sheets',
  'slides',
  'notion',
  'github',
  'linear',
  'dropbox',
] as const;

export type ConnectorMetricService = (typeof CONNECTOR_METRIC_SERVICES)[number];

export const CONNECTOR_METRIC_OPERATIONS = [
  'oauth-exchange',
  'refresh',
  'read',
  'write',
  'revoke',
] as const;

export type ConnectorMetricOperation = (typeof CONNECTOR_METRIC_OPERATIONS)[number];

export const CONNECTOR_METRIC_OUTCOMES = [
  'success',
  'failure',
  'timeout',
  'rate-limited',
  'refresh-failed',
] as const;

export type ConnectorMetricOutcome = (typeof CONNECTOR_METRIC_OUTCOMES)[number];
type ConnectorFailureSubtype = Exclude<ConnectorMetricOutcome, 'success' | 'failure'>;

export const CONNECTOR_LATENCY_BUCKETS = [
  'lt250',
  'lt1000',
  'lt3000',
  'lt8000',
  'gte8000',
] as const;

export type ConnectorLatencyBucket = (typeof CONNECTOR_LATENCY_BUCKETS)[number];
export type ConnectorMetricsState = 'active' | 'no-data' | 'degraded';

const CONNECTOR_SERVICE_SET = new Set<string>(CONNECTOR_METRIC_SERVICES);
const CONNECTOR_OUTCOME_SET = new Set<string>(CONNECTOR_METRIC_OUTCOMES);

function isAllowedService(service: string): service is ConnectorMetricService {
  return CONNECTOR_SERVICE_SET.has(service);
}

export const CONNECTOR_METRICS_KEY_PREFIX = 'celasay:metrics:connector';
export const CONNECTOR_METRICS_WINDOW_DAYS = 7;
const CONNECTOR_METRICS_TTL_SECONDS = (CONNECTOR_METRICS_WINDOW_DAYS + 1) * 24 * 60 * 60;
const DAY_MS = 86_400_000;
const DEGRADED_MIN_SAMPLES = 5;
const DEGRADED_FAILURE_RATE = 0.2;

type ConnectorMetricDimension = ConnectorMetricOutcome | `latency-${ConnectorLatencyBucket}`;

interface MutableServiceCounts {
  outcomes: Record<ConnectorMetricOutcome, number>;
  latency: Record<ConnectorLatencyBucket, number>;
}

export interface ConnectorServiceStats {
  total: number;
  failures: number;
  outcomes: Record<ConnectorMetricOutcome, number>;
  latency: Record<ConnectorLatencyBucket, number>;
  latencySamples: number;
  failureRate: number | null;
  state: ConnectorMetricsState;
}

export interface ConnectorMetricsReport {
  source: 'redis' | 'memory';
  window: 'rolling-7d' | 'process';
  state: ConnectorMetricsState;
  total: number;
  failures: number;
  services: Record<ConnectorMetricService, ConnectorServiceStats>;
}

function emptyServiceCounts(): MutableServiceCounts {
  return {
    outcomes: {
      success: 0,
      failure: 0,
      timeout: 0,
      'rate-limited': 0,
      'refresh-failed': 0,
    },
    latency: {
      lt250: 0,
      lt1000: 0,
      lt3000: 0,
      lt8000: 0,
      gte8000: 0,
    },
  };
}

function emptyCounts(): Record<ConnectorMetricService, MutableServiceCounts> {
  return Object.fromEntries(
    CONNECTOR_METRIC_SERVICES.map((service) => [service, emptyServiceCounts()])
  ) as Record<ConnectorMetricService, MutableServiceCounts>;
}

const memoryCounts = emptyCounts();

export function connectorMetricsUtcDay(now: number = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function connectorMetricKey(
  day: string,
  service: ConnectorMetricService,
  dimension: ConnectorMetricDimension
): string {
  return `${CONNECTOR_METRICS_KEY_PREFIX}:${day}:${service}:${dimension}`;
}

export function connectorLatencyBucket(latencyMs: number): ConnectorLatencyBucket {
  const bounded = Number.isFinite(latencyMs) && latencyMs >= 0 ? latencyMs : 0;
  if (bounded < 250) return 'lt250';
  if (bounded < 1000) return 'lt1000';
  if (bounded < 3000) return 'lt3000';
  if (bounded < 8000) return 'lt8000';
  return 'gte8000';
}

function writeRedisMetric(key: string): void {
  try {
    if (!isRedisConfigured()) return;
    const redis = getRedis();
    if (!redis) return;
    void redis
      .incr(key)
      .then((value) =>
        value === 1 ? redis.expire(key, CONNECTOR_METRICS_TTL_SECONDS) : 0
      )
      .catch(() => 0);
  } catch {
    // Metrics are observability only and can never alter connector behavior.
  }
}

function recordConnectorObservation(
  service: ConnectorMetricService,
  outcome: 'success' | 'failure',
  failureSubtypes: readonly ConnectorFailureSubtype[],
  latencyMs?: number
): void {
  try {
    const day = connectorMetricsUtcDay();
    memoryCounts[service].outcomes[outcome] += 1;
    writeRedisMetric(connectorMetricKey(day, service, outcome));

    for (const subtype of new Set(failureSubtypes)) {
      memoryCounts[service].outcomes[subtype] += 1;
      writeRedisMetric(connectorMetricKey(day, service, subtype));
    }

    if (typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0) {
      const bucket = connectorLatencyBucket(latencyMs);
      memoryCounts[service].latency[bucket] += 1;
      writeRedisMetric(connectorMetricKey(day, service, `latency-${bucket}`));
    }
  } catch {
    // Closed dimensions are compile-time checked; still fail closed at runtime.
  }
}

/** Records one closed, content-free observation. Never throws. */
export function recordConnectorMetric(
  service: ConnectorMetricService,
  outcome: ConnectorMetricOutcome,
  latencyMs?: number
): void {
  // Keep runtime callers fail-closed too; TypeScript's union is not a network
  // boundary and a future cast must not create a user-controlled Redis key.
  if (!isAllowedService(service) || !CONNECTOR_OUTCOME_SET.has(outcome)) return;
  if (outcome === 'success' || outcome === 'failure') {
    recordConnectorObservation(service, outcome, [], latencyMs);
  } else {
    recordConnectorObservation(service, 'failure', [outcome], latencyMs);
  }
}

function safeErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 120).toLowerCase() : '';
}

function connectorFailureSubtypes(
  error: unknown,
  operation: ConnectorMetricOperation
): ConnectorFailureSubtype[] {
  const subtypes: ConnectorFailureSubtype[] = [];
  const name = error instanceof Error ? error.name.toLowerCase() : '';
  const message = safeErrorMessage(error);
  if (name === 'timeouterror' || name === 'aborterror' || message.includes('timeout')) {
    subtypes.push('timeout');
  }
  if (/(?:^|[-_\s])429(?:$|[-_\s])/.test(message) || message.includes('rate-limit')) {
    subtypes.push('rate-limited');
  }
  if (operation === 'refresh') subtypes.push('refresh-failed');
  return subtypes;
}

export function classifyConnectorFailure(
  error: unknown,
  operation: ConnectorMetricOperation
): ConnectorMetricOutcome {
  const subtypes = connectorFailureSubtypes(error, operation);
  // Refresh remains the primary label for compatibility; observation records
  // every applicable closed subtype (for example refresh + timeout).
  if (operation === 'refresh') return 'refresh-failed';
  return subtypes[0] || 'failure';
}

/**
 * Measures a connector operation without changing its behavior. The original
 * value/error is returned/rethrown; only a closed outcome and latency bucket
 * are recorded.
 */
export async function observeConnectorOperation<T>(
  service: ConnectorMetricService,
  operation: ConnectorMetricOperation,
  task: () => Promise<T>
): Promise<T> {
  const started = Date.now();
  const allowedService = isAllowedService(service);
  try {
    const value = await task();
    if (allowedService) recordConnectorMetric(service, 'success', Date.now() - started);
    return value;
  } catch (error) {
    if (allowedService) {
      recordConnectorObservation(
        service,
        'failure',
        connectorFailureSubtypes(error, operation),
        Date.now() - started
      );
    }
    throw error;
  }
}

/** Local application rate-limit observation; no latency sample is invented. */
export function recordConnectorRateLimit(service: ConnectorMetricService): void {
  recordConnectorMetric(service, 'rate-limited');
}

/** Test-only reset of process counters. */
export function resetConnectorMetrics(): void {
  for (const service of CONNECTOR_METRIC_SERVICES) {
    const empty = emptyServiceCounts();
    Object.assign(memoryCounts[service].outcomes, empty.outcomes);
    Object.assign(memoryCounts[service].latency, empty.latency);
  }
}

function stateFor(total: number, failures: number): ConnectorMetricsState {
  if (total === 0) return 'no-data';
  return total >= DEGRADED_MIN_SAMPLES && failures / total >= DEGRADED_FAILURE_RATE
    ? 'degraded'
    : 'active';
}

function buildReport(
  counts: Record<ConnectorMetricService, MutableServiceCounts>,
  source: 'redis' | 'memory',
  window: 'rolling-7d' | 'process'
): ConnectorMetricsReport {
  const services = Object.fromEntries(
    CONNECTOR_METRIC_SERVICES.map((service) => {
      const outcomes = { ...counts[service].outcomes };
      const latency = { ...counts[service].latency };
      const total = outcomes.success + outcomes.failure;
      const failures = outcomes.failure;
      const latencySamples = CONNECTOR_LATENCY_BUCKETS.reduce(
        (sum, key) => sum + latency[key],
        0
      );
      return [
        service,
        {
          total,
          failures,
          outcomes,
          latency,
          latencySamples,
          failureRate: total > 0 ? failures / total : null,
          state: stateFor(total, failures),
        },
      ];
    })
  ) as Record<ConnectorMetricService, ConnectorServiceStats>;
  const total = CONNECTOR_METRIC_SERVICES.reduce(
    (sum, service) => sum + services[service].total,
    0
  );
  const failures = CONNECTOR_METRIC_SERVICES.reduce(
    (sum, service) => sum + services[service].failures,
    0
  );
  return { source, window, state: stateFor(total, failures), total, failures, services };
}

function metricDimensions(): ConnectorMetricDimension[] {
  return [
    ...CONNECTOR_METRIC_OUTCOMES,
    ...CONNECTOR_LATENCY_BUCKETS.map(
      (bucket): ConnectorMetricDimension => `latency-${bucket}`
    ),
  ];
}

async function readRedisCounts(
  now: number
): Promise<Record<ConnectorMetricService, MutableServiceCounts> | null> {
  const redis = getRedis();
  if (!redis) return null;
  try {
    const descriptors: {
      service: ConnectorMetricService;
      dimension: ConnectorMetricDimension;
    }[] = [];
    const keys: string[] = [];
    for (let offset = 0; offset < CONNECTOR_METRICS_WINDOW_DAYS; offset += 1) {
      const day = connectorMetricsUtcDay(now - offset * DAY_MS);
      for (const service of CONNECTOR_METRIC_SERVICES) {
        for (const dimension of metricDimensions()) {
          descriptors.push({ service, dimension });
          keys.push(connectorMetricKey(day, service, dimension));
        }
      }
    }
    const values = await redis.mget<(number | string | null)[]>(...keys);
    if (!Array.isArray(values) || values.length !== keys.length) return null;

    const counts = emptyCounts();
    descriptors.forEach(({ service, dimension }, index) => {
      const value = Number(values[index]);
      if (!Number.isFinite(value) || value <= 0) return;
      if (dimension.startsWith('latency-')) {
        const bucket = dimension.slice('latency-'.length) as ConnectorLatencyBucket;
        counts[service].latency[bucket] += value;
      } else {
        counts[service].outcomes[dimension as ConnectorMetricOutcome] += value;
      }
    });
    return counts;
  } catch {
    return null;
  }
}

/** Shared seven-day report when possible; honest process-local fallback otherwise. */
export async function getConnectorMetrics(
  now: number = Date.now()
): Promise<ConnectorMetricsReport> {
  const redisCounts = await readRedisCounts(now);
  if (redisCounts) return buildReport(redisCounts, 'redis', 'rolling-7d');
  return buildReport(memoryCounts, 'memory', 'process');
}
