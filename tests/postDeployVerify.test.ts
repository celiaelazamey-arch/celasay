import { describe, it, expect } from 'vitest';
import { evaluateHealth, REQUIRED_HEALTH_BITS } from '../tools/postDeployVerify.mjs';

function healthyBody(overrides: Record<string, unknown> = {}) {
  const defaultChecks = {
    authConfigured: true,
    supabaseSyncConfigured: true,
    distributedRateLimit: true,
    vercelApiConfigured: true,
    googleDriveConnectorConfigured: true,
    githubConnectorConfigured: false,
    notionConnectorConfigured: false,
    linearConnectorConfigured: false,
    dropboxConnectorConfigured: false,
    liveLlmProviders: ['openai', 'gemini', 'openrouter'],
  };
  return {
    ok: true,
    status: 'healthy',
    checks: overrides.checks !== undefined ? overrides.checks : defaultChecks,
    ...Object.fromEntries(Object.entries(overrides).filter(([k]) => k !== 'checks')),
  };
}

describe('postDeployVerify — evaluateHealth (pure)', () => {
  it('passes a healthy production body and records unconfigured bits as honest notes', () => {
    const result = evaluateHealth(healthyBody());
    expect(result.ok).toBe(true);
    expect(result.failures).toEqual([]);
    expect(result.notes).toContain('unconfigured-honest:githubConnectorConfigured');
    expect(result.notes).toContain('unconfigured-honest:notionConnectorConfigured');
    expect(result.notes).toContain('unconfigured-honest:linearConnectorConfigured');
  });

  it('fails when ok is not true or status drifts', () => {
    expect(evaluateHealth(healthyBody({ ok: false })).failures).toContain('ok-not-true');
    expect(evaluateHealth(healthyBody({ status: 'degraded' })).failures).toContain('status-not-healthy');
  });

  it('fails when a required presence bit is missing or not boolean (schema drift)', () => {
    const body = healthyBody();
    delete (body.checks as Record<string, unknown>).linearConnectorConfigured;
    expect(evaluateHealth(body).failures).toContain('bit-missing-or-not-boolean:linearConnectorConfigured');

    const wrongType = healthyBody({ checks: { githubConnectorConfigured: 'yes' } });
    expect(evaluateHealth(wrongType).failures).toContain('bit-missing-or-not-boolean:githubConnectorConfigured');
    // كل البتّات المطلوبة مفقودة في wrongType — يجب أن يفشل أيضاً على البقية.
    expect(evaluateHealth(wrongType).ok).toBe(false);
  });

  it('fails when liveLlmProviders is empty or malformed', () => {
    expect(evaluateHealth(healthyBody({ checks: { liveLlmProviders: [] } })).failures).toContain(
      'liveLlmProviders-empty-or-invalid'
    );
    expect(evaluateHealth(healthyBody({ checks: { liveLlmProviders: [1, 2] } })).failures).toContain(
      'liveLlmProviders-empty-or-invalid'
    );
    expect(evaluateHealth(healthyBody({ checks: {} })).failures).toContain('liveLlmProviders-empty-or-invalid');
  });

  it('rejects non-object responses and missing checks', () => {
    expect(evaluateHealth(null).failures).toEqual(['response-not-an-object']);
    expect(evaluateHealth('text').failures).toEqual(['response-not-an-object']);
    expect(evaluateHealth({ ok: true, status: 'healthy' }).failures).toContain('checks-missing');
  });

  it('covers the full required contract', () => {
    expect(REQUIRED_HEALTH_BITS).toContain('googleDriveConnectorConfigured');
    expect(REQUIRED_HEALTH_BITS).toContain('githubConnectorConfigured');
    expect(REQUIRED_HEALTH_BITS).toContain('notionConnectorConfigured');
    expect(REQUIRED_HEALTH_BITS).toContain('linearConnectorConfigured');
    expect(REQUIRED_HEALTH_BITS).toContain('dropboxConnectorConfigured');
  });
});
