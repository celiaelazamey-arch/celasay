import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  evaluateSubsystems,
  evaluateSubsystemsFile,
} from '../tools/sentinelSubsystems.mjs';
import { buildAlertPayload, payloadLooksSecretFree } from '../tools/sentinelNotify.mjs';

/**
 * Sentinel يقرأ عقد `/api/health/subsystems` — هنا نتحقق من العقد نفسه:
 * تنبيه حاضر ⟵ فشل صريح، لقطة ناقصة ⟵ فشل صريح، ولا سر واحد في الحمولة.
 */

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function writeTemp(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'sentinel-subsystems-'));
  tempDirs.push(dir);
  const file = join(dir, 'report.json');
  writeFileSync(file, content, 'utf8');
  return file;
}

const healthyReport = {
  ok: true,
  scope: 'sentinel',
  timestamp: '2026-12-07T12:00:00.000Z',
  subsystems: {
    piiGuard: 'active',
    semanticMemory: 'active',
    offlineQueue: 'active',
    metrics: 'redis',
  },
  metrics: {
    cache: { source: 'redis', window: 'rolling-7d', lookups: 40, hits: 12, hitRate: 0.3 },
    queue: {
      state: 'active',
      measured: true,
      counts: { queued: 1, processing: 0, completed: 9, failed: 0 },
      resumeRate: 1,
    },
  },
  alerts: { level: 'ok', alerts: [] },
};

describe('evaluateSubsystems — عقد سليم', () => {
  it('يقبل لقطة سليمة ويسجّل الحالات كملاحظات لا كفشل', () => {
    const verdict = evaluateSubsystems(healthyReport);
    expect(verdict.ok).toBe(true);
    expect(verdict.failures).toEqual([]);
    expect(verdict.notes).toContain('metrics:redis');
    expect(verdict.notes).toContain('queue:failed=0,queued=1,completed=9');
    expect(verdict.notes).toContain('cache:hitRate=0.300,source=redis');
  });

  it('pending-migration ملاحظة معلنة وليست عطلاً', () => {
    const verdict = evaluateSubsystems({
      ...healthyReport,
      subsystems: { ...healthyReport.subsystems, semanticMemory: 'pending-migration' },
    });
    expect(verdict.ok).toBe(true);
    expect(verdict.notes).toContain('semanticMemory:pending-migration');
  });
});

describe('evaluateSubsystems — تنبيهات الخادم تصبح فشلاً', () => {
  it('تنبيه حرج يُترجم إلى critical:<code>', () => {
    const verdict = evaluateSubsystems({
      ...healthyReport,
      alerts: {
        level: 'critical',
        alerts: [{ code: 'queue-failed-accumulating', severity: 'critical', detail: 'failed=9' }],
      },
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.failures).toContain('critical:queue-failed-accumulating');
    expect(verdict.notes).toContain('alert-level:critical');
  });

  it('عدة تنبيهات تُدرج كلها بالترتيب', () => {
    const verdict = evaluateSubsystems({
      ...healthyReport,
      alerts: {
        level: 'critical',
        alerts: [
          { code: 'queue-stale-jobs', severity: 'critical', detail: 'stale=6' },
          { code: 'cache-ineffective', severity: 'warn', detail: 'hitRate=0.01' },
        ],
      },
    });
    expect(verdict.failures).toEqual(['critical:queue-stale-jobs', 'warn:cache-ineffective']);
  });
});

describe('evaluateSubsystems — عقد ناقص = فشل صريح', () => {
  it('ليست كائناً', () => {
    expect(evaluateSubsystems(null).failures).toEqual(['subsystems-report-invalid']);
    expect(evaluateSubsystems('text').failures).toEqual(['subsystems-report-invalid']);
  });

  it('ok غير صحيح وalerts غائبة', () => {
    const verdict = evaluateSubsystems({ ok: false, subsystems: healthyReport.subsystems });
    expect(verdict.failures).toContain('ok-not-true');
    expect(verdict.failures).toContain('alerts-missing');
  });

  it('مستوى أو رمز أو شدة غير صالحة', () => {
    const verdict = evaluateSubsystems({
      ...healthyReport,
      alerts: {
        level: 'meh',
        alerts: [
          { code: 'Bad Code!', severity: 'critical' },
          { code: 'ok-code', severity: 'urgent' },
        ],
      },
    });
    expect(verdict.failures).toContain('alert-level-invalid');
    expect(verdict.failures).toContain('alert-code-invalid');
    expect(verdict.failures).toContain('alert-severity-invalid');
  });

  it('حالة نظام فرعي مجهولة ومصدر مقاييس غير معروف', () => {
    const verdict = evaluateSubsystems({
      ...healthyReport,
      subsystems: { ...healthyReport.subsystems, offlineQueue: 'weird', metrics: 'sqlite' },
    });
    expect(verdict.failures).toContain('subsystem-state-invalid:offlineQueue');
    expect(verdict.failures).toContain('metrics-source-invalid');
  });

  it('subsystems غائبة بالكامل', () => {
    expect(evaluateSubsystems({ ok: true }).failures).toEqual([
      'alerts-missing',
      'subsystems-missing',
    ]);
  });
});

describe('evaluateSubsystemsFile — قراءة آمنة', () => {
  it('يقرأ ملفاً صالحاً', () => {
    const file = writeTemp(JSON.stringify(healthyReport));
    expect(evaluateSubsystemsFile(file).ok).toBe(true);
  });

  it('ملف مفقود أو JSON تالف ⟵ رمز صادق', () => {
    expect(evaluateSubsystemsFile('').failures).toEqual(['subsystems-report-missing']);
    expect(evaluateSubsystemsFile('/tmp/does-not-exist-sentinel.json').failures).toEqual([
      'subsystems-report-unparsable',
    ]);
    expect(evaluateSubsystemsFile(writeTemp('{not json')).failures).toEqual([
      'subsystems-report-unparsable',
    ]);
  });
});

describe('تكامل Sentinel: حمولة التنبيه خالية من الأسرار', () => {
  it('رموز الفشل من التقييم تصل إلى الويب هوك بلا سر', () => {
    const verdict = evaluateSubsystems({
      ...healthyReport,
      alerts: { level: 'warn', alerts: [{ code: 'queue-backlog', severity: 'warn', detail: 'queued=60' }] },
    });
    const payload = buildAlertPayload({
      status: 'fail',
      failures: verdict.failures,
      notes: verdict.notes,
      url: 'https://celasay.vercel.app/api/health/subsystems',
    });
    expect(payload.failures).toContain('warn:queue-backlog');
    expect(payloadLooksSecretFree(payload)).toBe(true);
    expect(payload.content).not.toMatch(/sb_secret|service_role|eyJhbGciOi|sk-[A-Za-z0-9]{16,}/);
  });
});
