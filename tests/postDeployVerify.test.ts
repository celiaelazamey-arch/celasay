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

  it('strict readiness fails on each unconfigured required service, without claiming live connectivity', () => {
    const result = evaluateHealth(healthyBody(), { requireConfigured: true });
    expect(result.ok).toBe(false);
    expect(result.failures).toEqual([
      'required-unconfigured:githubConnectorConfigured',
      'required-unconfigured:notionConnectorConfigured',
      'required-unconfigured:linearConnectorConfigured',
      'required-unconfigured:dropboxConnectorConfigured',
    ]);
    const body = healthyBody();
    for (const bit of REQUIRED_HEALTH_BITS) (body.checks as Record<string, unknown>)[bit] = true;
    expect(evaluateHealth(body, { requireConfigured: true }).ok).toBe(true);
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

  it('verifies expectedSha when commitSha is exposed (exact and short-prefix)', () => {
    const full = '515969e4ae98dfe36acd13e8a3f585ff5a348768';
    const okExact = evaluateHealth(healthyBody({ commitSha: full }), { expectedSha: full });
    expect(okExact.ok).toBe(true);
    expect(okExact.notes).toContain('commit-sha-verified:515969e');

    const okPrefix = evaluateHealth(healthyBody({ commitSha: '515969e' }), { expectedSha: full });
    expect(okPrefix.ok).toBe(true);
    expect(okPrefix.notes).toContain('commit-sha-verified:515969e');
  });

  it('fails on commitSha mismatch to catch skipped or rate-limited deploys', () => {
    const res = evaluateHealth(healthyBody({ commitSha: 'eef6610f86335076157305d1ab1f7b24d4d8f78a' }), {
      expectedSha: '515969e4ae98dfe36acd13e8a3f585ff5a348768',
    });
    expect(res.ok).toBe(false);
    expect(res.failures).toContain('commit-sha-mismatch:eef6610!=515969e');
  });

  it('handles absent commitSha gracefully during rollout and fails when requireSha is true', () => {
    const full = '515969e4ae98dfe36acd13e8a3f585ff5a348768';
    const rollout = evaluateHealth(healthyBody({ commitSha: null }), { expectedSha: full });
    expect(rollout.ok).toBe(true);
    expect(rollout.notes).toContain('commit-sha-not-exposed');

    const strict = evaluateHealth(healthyBody({ commitSha: null }), {
      expectedSha: full,
      requireSha: true,
    });
    expect(strict.ok).toBe(false);
    expect(strict.failures).toContain('commit-sha-missing');
  });

  it('rejects malformed commitSha values', () => {
    const bad = evaluateHealth(healthyBody({ commitSha: 'not-a-git-sha!' }));
    expect(bad.ok).toBe(false);
    expect(bad.failures).toContain('commit-sha-invalid');
  });
});

/**
 * The pinned Drive folder is a capability, not a preference: a build pointed at
 * the wrong folder still answers `googleDrivePinnedFolder: true`, so checking
 * only the boolean passes while every backup lands somewhere the owner never
 * opens. Health publishes a digest, and the gate must compare it.
 */
describe('pinned Drive folder is verified by digest, not by presence', () => {
  const GOOD = '53c02e3ac03c';

  function withDigest(value: unknown) {
    return healthyBody({
      checks: {
        authConfigured: true,
        supabaseSyncConfigured: true,
        distributedRateLimit: true,
        vercelApiConfigured: true,
        googleDriveConnectorConfigured: true,
        googleDrivePinnedFolder: true,
        googleDrivePinnedFolderDigest: value,
        githubConnectorConfigured: true,
        notionConnectorConfigured: true,
        linearConnectorConfigured: true,
        dropboxConnectorConfigured: true,
        liveLlmProviders: ['openai'],
      },
    });
  }

  it('passes when production points at the chosen folder', () => {
    const res = evaluateHealth(withDigest(GOOD), { expectedPinnedDigest: GOOD });
    expect(res.ok).toBe(true);
    expect(res.notes).toContain('pinned-folder-verified:53c02e');
  });

  it('fails when production points at a different folder — presence alone would pass', () => {
    const body = withDigest('deadbeefdead');
    // The boolean a naive gate would check:
    expect((body.checks as Record<string, unknown>).googleDrivePinnedFolder).toBe(true);
    const res = evaluateHealth(body, { expectedPinnedDigest: GOOD });
    expect(res.ok).toBe(false);
    expect(res.failures.join()).toContain('pinned-folder-mismatch');
  });

  it('fails when the build carries no folder at all', () => {
    const res = evaluateHealth(withDigest(null), { expectedPinnedDigest: GOOD });
    expect(res.ok).toBe(false);
    expect(res.failures).toContain('pinned-folder-digest-missing');
  });

  it('does not require the digest when no expectation is supplied', () => {
    // Backward compatible: deployments without the variable keep verifying.
    const res = evaluateHealth(withDigest(null), {});
    expect(res.ok).toBe(true);
  });
});
