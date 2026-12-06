#!/usr/bin/env node
/**
 * sentinelNotify.mjs — بناء وإرسال تنبيه «الوكيل المراقب» (Sentinel).
 *
 * مبدأ الصدق والأسرار: الحمولة **لا تحمل أي سر** ولا أي قيمة بيئة — فقط
 * نتيجة الفحص (failures/notes) والرابط العام ووقت UTC.
 *
 * الاستخدام:
 *   node tools/sentinelNotify.mjs --webhook "$SENTINEL_WEBHOOK_URL" --status fail \
 *     --failures "http-503,bit-missing-or-not-boolean:authConfigured"
 *
 * بلا webhook → لا إرسال، ويطبع «skipped: no webhook configured» بصدق.
 * الخروج 0 دائمًا ما لم يفشل الإرسال نفسه (حينها 1 ليظهر في الـ workflow).
 */

import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const ALERT_MAX_FAILURES = 20;

/**
 * منطق نقي: يبني الحمولة فقط. لا يقرأ بيئة ولا أسرار.
 * @param {{ status: 'fail'|'recovered', failures?: string[], notes?: string[], url?: string, at?: string }} input
 * @returns {{ content: string, status: string, url: string, failures: string[], notes: string[], at: string }}
 */
export function buildAlertPayload(input) {
  const status = input.status === 'recovered' ? 'recovered' : 'fail';
  const failures = (input.failures ?? []).slice(0, ALERT_MAX_FAILURES).map((f) => String(f).slice(0, 200));
  const notes = (input.notes ?? []).slice(0, ALERT_MAX_FAILURES).map((n) => String(n).slice(0, 200));
  const url = String(input.url ?? '').slice(0, 500);
  const at = input.at ?? new Date().toISOString();

  const icon = status === 'fail' ? '🔴' : '🟢';
  const title = status === 'fail' ? 'Celasay sentinel: production health FAILED' : 'Celasay sentinel: production recovered';

  const lines = [`${icon} ${title}`, `url: ${url}`, `at: ${at}`];
  if (failures.length) lines.push(`failures: ${failures.join(', ')}`);
  if (notes.length) lines.push(`notes: ${notes.join(', ')}`);

  return { content: lines.join('\n'), status, url, failures, notes, at };
}

/** هل الحمولة خالية من أي شكل معروف للأسرار (حارس قبل الإرسال)؟ */
export function payloadLooksSecretFree(payload) {
  const raw = JSON.stringify(payload);
  return !/(sb_secret_|service_role|eyJhbGciOi|sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{16,}|\bv1:[A-Za-z0-9+/=]{2,}:)/.test(raw);
}

function parseArgs(argv) {
  const args = { webhook: '', status: 'fail', failures: '', notes: '', url: 'https://celasay.vercel.app/api/health' };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    const val = argv[i + 1];
    if (key === '--webhook') { args.webhook = val; i += 1; }
    else if (key === '--status') { args.status = val; i += 1; }
    else if (key === '--failures') { args.failures = val; i += 1; }
    else if (key === '--notes') { args.notes = val; i += 1; }
    else if (key === '--url') { args.url = val; i += 1; }
  }
  return args;
}

const splitCsv = (raw) => String(raw || '').split(',').map((s) => s.trim()).filter(Boolean);

/**
 * كل قرار في الأداة يُعاد كنتيجة صريحة (لا `process.exitCode` من الداخل)،
 * حتى يُقاس مباشرة في الاختبارات ويبقى الـCLI قشرة رقيقة.
 * @param {{ webhook: string, status: string, failures: string, notes: string, url: string }} args
 * @param {{ fetchImpl?: typeof fetch, log?: (line: string) => void, error?: (line: string) => void }} [deps]
 * @returns {Promise<{ code: number, action: 'refused'|'skipped'|'sent'|'failed', httpStatus?: number }>}
 */
export async function sendAlert(args, deps = {}) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const log = deps.log ?? ((line) => console.log(line));
  const error = deps.error ?? ((line) => console.error(line));

  const payload = buildAlertPayload({
    status: args.status,
    failures: splitCsv(args.failures),
    notes: splitCsv(args.notes),
    url: args.url,
  });

  if (!payloadLooksSecretFree(payload)) {
    error('refusing to send: payload matched a secret pattern');
    return { code: 1, action: 'refused' };
  }
  if (!args.webhook) {
    log('skipped: no webhook configured (honest no-op)');
    return { code: 0, action: 'skipped' };
  }

  try {
    const res = await fetchImpl(args.webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    });
    log(`webhook: HTTP ${res.status}`);
    if (!res.ok) return { code: 1, action: 'failed', httpStatus: res.status };
    return { code: 0, action: 'sent', httpStatus: res.status };
  } catch (err) {
    error(`webhook failed: ${err?.name || 'error'}`);
    return { code: 1, action: 'failed' };
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const result = await sendAlert(args);
  process.exitCode = result.code;
}

const invokedPath = process.argv[1] ? realpathSync(process.argv[1]) : '';
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
  main();
}
