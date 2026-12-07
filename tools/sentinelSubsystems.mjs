#!/usr/bin/env node
/**
 * sentinelSubsystems.mjs — تقييم لقطة «أنظمة الوكيل الفرعية» في Sentinel.
 *
 * العتبات نفسها **ليست هنا**: يفرضها الخادم في `src/lib/subsystemAlerts.ts`
 * ويُعيدها جاهزة في `alerts`. هذه الأداة تتحقق فقط من صحة العقد وتحوّل
 * التنبيهات إلى رموز فشل قصيرة، فلا تختلف «الحقيقة» بين الخادم والمراقب.
 *
 * الصدق: لقطة مفقودة أو عقد ناقص = فشل صريح (`subsystems-report-invalid`)، وليس
 * نجاحاً صامتاً. والحمولة المطبوعة لا تحمل أي سر.
 *
 * الاستخدام:
 *   node tools/sentinelSubsystems.mjs --file /tmp/subsystems.json
 * الخروج: 0 عند غياب التنبيهات، 1 عند وجود تنبيه أو عقد غير صالح.
 */

import { readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const ALERT_LEVELS = ['ok', 'warn', 'critical'];
export const ALERT_SEVERITIES = ['warn', 'critical'];
const ALERT_CODE_RE = /^[a-z0-9-]{3,64}$/;
const MAX_FAILURES = 20;

/** الحالات المقبولة لكل نظام فرعي ✓ غير المذكور يُسجَّل كملاحظة لا كفشل. */
export const SUBSYSTEM_STATES = ['active', 'pending-migration', 'unconfigured', 'error', 'unknown'];

/**
 * منطق نقي: تقييم لقطة `/api/health/subsystems`.
 * @param {unknown} json
 * @returns {{ ok: boolean, failures: string[], notes: string[] }}
 */
export function evaluateSubsystems(json) {
  const failures = [];
  const notes = [];

  if (!json || typeof json !== 'object') {
    return { ok: false, failures: ['subsystems-report-invalid'], notes };
  }
  const body = /** @type {Record<string, any>} */ (json);
  if (body.ok !== true) failures.push('ok-not-true');

  const alerts = body.alerts;
  if (!alerts || typeof alerts !== 'object' || !Array.isArray(alerts.alerts)) {
    failures.push('alerts-missing');
  } else {
    if (!ALERT_LEVELS.includes(alerts.level)) {
      failures.push('alert-level-invalid');
    } else if (alerts.level !== 'ok') {
      notes.push(`alert-level:${alerts.level}`);
    }
    for (const alert of alerts.alerts) {
      const severity = alert && typeof alert === 'object' ? alert.severity : '';
      const code = alert && typeof alert === 'object' ? alert.code : '';
      if (!ALERT_SEVERITIES.includes(severity)) {
        failures.push('alert-severity-invalid');
        continue;
      }
      if (typeof code !== 'string' || !ALERT_CODE_RE.test(code)) {
        failures.push('alert-code-invalid');
        continue;
      }
      failures.push(`${severity}:${code}`);
    }
  }

  const subsystems = body.subsystems;
  if (!subsystems || typeof subsystems !== 'object') {
    failures.push('subsystems-missing');
  } else {
    for (const key of ['semanticMemory', 'offlineQueue']) {
      const state = /** @type {Record<string, unknown>} */ (subsystems)[key];
      if (typeof state !== 'string' || !SUBSYSTEM_STATES.includes(state)) {
        failures.push(`subsystem-state-invalid:${key}`);
      } else if (state !== 'active') {
        // الترحيل غير المطبّق أو التهيئة الغائبة بندُ عمل معلن، لا عطل.
        notes.push(`${key}:${state}`);
      }
    }
    if (subsystems.metrics !== 'redis' && subsystems.metrics !== 'memory') {
      failures.push('metrics-source-invalid');
    } else {
      notes.push(`metrics:${subsystems.metrics}`);
    }
  }

  const queue = body.metrics && typeof body.metrics === 'object' ? body.metrics.queue : null;
  if (queue && typeof queue === 'object' && typeof queue.counts === 'object') {
    const counts = /** @type {Record<string, unknown>} */ (queue.counts);
    notes.push(
      `queue:failed=${Number(counts.failed) || 0},queued=${Number(counts.queued) || 0},completed=${
        Number(counts.completed) || 0
      }`
    );
  }
  const cache = body.metrics && typeof body.metrics === 'object' ? body.metrics.cache : null;
  if (cache && typeof cache === 'object') {
    const rate = typeof cache.hitRate === 'number' ? cache.hitRate.toFixed(3) : 'n/a';
    notes.push(`cache:hitRate=${rate},source=${String(cache.source || 'unknown')}`);
  }

  return {
    ok: failures.length === 0,
    failures: failures.slice(0, MAX_FAILURES),
    notes: notes.slice(0, MAX_FAILURES),
  };
}

/**
 * يقرأ الملف المطلوب (بناء مسار صريح فقط) ويقيّم. مسار الملف لا يُطبع.
 * @param {string} file
 * @returns {{ ok: boolean, failures: string[], notes: string[] }}
 */
export function evaluateSubsystemsFile(file) {
  if (!file) return { ok: false, failures: ['subsystems-report-missing'], notes: [] };
  try {
    return evaluateSubsystems(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    return { ok: false, failures: ['subsystems-report-unparsable'], notes: [] };
  }
}

function parseArgs(argv) {
  const args = { file: '' };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--file') {
      args.file = argv[i + 1] ?? '';
      i += 1;
    }
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const result = evaluateSubsystemsFile(args.file);
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.ok ? 0 : 1;
}

const invokedPath = process.argv[1] ? realpathSync(process.argv[1]) : '';
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
  main();
}
