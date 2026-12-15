#!/usr/bin/env node
/**
 * syncSecretsToVercel.mjs — compare what the workflows reference with what
 * the Vercel project actually carries, so the two cannot drift apart silently.
 *
 * The name says "sync"; the behaviour is deliberately a **comparison**: no
 * value ever travels. GitHub secret values are unreadable by design, and a
 * tool that copied them around would be a bigger risk than the drift it
 * prevents. Only names are compared — never values.
 *
 * Exit codes (a measurement must be distinguishable from a gap):
 *   0 — in sync: every required name exists on Vercel and every workflow
 *       reference is classified in the policy below
 *   1 — drift: a required name is missing on Vercel, OR a workflow reference
 *       has no policy entry (undeclared — classify it explicitly, citing
 *       docs/ENV-MATRIX.md, which is the source of truth for "which side")
 *   2 — untested-live: no VERCEL_TOKEN in this process, or the Vercel API
 *       could not be reached — no comparison happened, so nothing is claimed
 *
 * CI gate: deploy-production.yml runs this before every deploy (the job that
 * already holds secrets.VERCEL_TOKEN).
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Workflow refs that MUST also exist as Vercel envs (runtime side). */
export const REQUIRED_ON_VERCEL = new Map([
  ['vars.CELASAY_APPROVED_PROJECT_REF', 'ENV-MATRIX §2 — خادم: هوية المشروع المعتمَدة'],
  ['secrets.SENTINEL_SECRET', 'ENV-MATRIX — GitHub Actions secret + Vercel Production'],
  ['secrets.CRON_SECRET', 'ENV-MATRIX — Vercel Production (بديل SENTINEL)'],
]);

/** Workflow refs that live on the GitHub side only — never expected on Vercel. */
export const WORKFLOW_ONLY = new Map([
  ['vars.VERCEL_DEPLOY_HALTED', 'ENV-MATRIX — مفتاح إيقاف النشر من GitHub'],
  ['secrets.VERCEL_DEPLOY_HALTED', 'ENV-MATRIX — مفتاح إيقاف النشر من GitHub'],
  ['vars.GOOGLE_DRIVE_PINNED_FOLDER_DIGEST', 'بصمة يقارنها workflow ولا تُقرأ وقت التشغيل'],
  ['secrets.VERCEL_DEPLOY_HOOK_URL', 'ENV-MATRIX — GitHub Actions secret'],
  ['secrets.VERCEL_TOKEN', 'توكن API لا يُشحن إلى Vercel إطلاقاً'],
  ['secrets.GITHUB_TOKEN', 'مزوّد بالمنصّة'],
  ['secrets.SLACK_WEBHOOK_URL', 'إشعارات الـworkflow'],
  ['secrets.SENTINEL_WEBHOOK_URL', 'إشعارات الـworkflow'],
  ['secrets.TELEGRAM_BOT_TOKEN', 'إشعارات الـworkflow'],
  ['secrets.TELEGRAM_CHAT_ID', 'إشعارات الـworkflow'],
]);

/** Every `vars.*` / `secrets.*` reference across .github/workflows/*.yml. */
export function parseWorkflowRefs(dir = '.github/workflows') {
  const refs = new Set();
  for (const file of readdirSync(dir)) {
    if (!/\.ya?ml$/.test(file)) continue;
    const text = readFileSync(join(dir, file), 'utf8');
    for (const match of text.matchAll(/\b(?:vars|secrets)\.[A-Z0-9_]+/g)) {
      refs.add(match[0]);
    }
  }
  return [...refs].sort();
}

/**
 * @param {{ refs: string[], vercelEnvNames: string[] }} input
 * @returns {{ ok: boolean, missing: string[], undeclared: string[], classifiedWorkflowOnly: number, vercelOnly: string[] }}
 */
export function evaluateSync({ refs, vercelEnvNames }) {
  const vercel = new Set(vercelEnvNames);
  const undeclared = refs.filter(
    ref => !REQUIRED_ON_VERCEL.has(ref) && !WORKFLOW_ONLY.has(ref)
  );
  const missing = [...REQUIRED_ON_VERCEL.keys()].filter(ref => {
    if (!refs.includes(ref)) return false; // policy entry without a live reference: nothing to sync
    return !vercel.has(ref.replace(/^(?:vars|secrets)\./, ''));
  });
  const requiredBare = new Set(
    [...REQUIRED_ON_VERCEL.keys()].map(r => r.replace(/^(?:vars|secrets)\./, ''))
  );
  const vercelOnly = [...vercel].filter(name => !requiredBare.has(name)).sort();
  return {
    ok: missing.length === 0 && undeclared.length === 0,
    missing,
    undeclared,
    classifiedWorkflowOnly: refs.filter(r => WORKFLOW_ONLY.has(r)).length,
    vercelOnly,
  };
}

/** Live env names from the Vercel API — names only, values are never read back. */
export async function fetchVercelEnvNames({ token, projectId, teamId }) {
  const url = new URL(`https://api.vercel.com/v9/projects/${projectId}/env`);
  if (teamId) url.searchParams.set('teamId', teamId);
  const res = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Vercel API GET /projects/${projectId}/env → HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data?.envs)) throw new Error('Vercel API response has no envs[]');
  return data.envs.map(env => env.key).sort();
}

const DEFAULT_PROJECT_ID = 'prj_UDgGto9dV7Fmfv3qNt3V0sbTCwVR'; // as in deploy-production.yml
const DEFAULT_TEAM_ID = 'team_ubevSn7SuqnPhhBKARvtDqtQ';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const refs = parseWorkflowRefs();
  const token = (process.env.VERCEL_TOKEN || '').trim();
  if (!token) {
    console.error(
      '[syncSecretsToVercel] UNTESTED-LIVE — VERCEL_TOKEN is not set here; no comparison was made.'
    );
    process.exit(2);
  }
  let names;
  try {
    names = await fetchVercelEnvNames({
      token,
      projectId: (process.env.VERCEL_PROJECT_ID || '').trim() || DEFAULT_PROJECT_ID,
      teamId: (process.env.VERCEL_TEAM_ID || '').trim() || DEFAULT_TEAM_ID,
    });
  } catch (error) {
    console.error(`[syncSecretsToVercel] UNTESTED-LIVE — ${error.message}`);
    process.exit(2);
  }

  const result = evaluateSync({ refs, vercelEnvNames: names });
  console.log(`[syncSecretsToVercel] workflow refs: ${refs.length} · Vercel envs: ${names.length}`);
  console.log(`  classified workflow-only: ${result.classifiedWorkflowOnly}`);
  if (result.missing.length) {
    console.log('  ❌ required on Vercel but MISSING:');
    for (const ref of result.missing) {
      console.log(`     - ${ref} (${REQUIRED_ON_VERCEL.get(ref)})`);
    }
  }
  if (result.undeclared.length) {
    console.log('  ❌ referenced by a workflow but UNDECLARED in the policy:');
    for (const ref of result.undeclared) {
      console.log(`     - ${ref} → add to REQUIRED_ON_VERCEL or WORKFLOW_ONLY (cite ENV-MATRIX)`);
    }
  }
  if (result.ok) {
    console.log('  ✅ in sync — every required name exists on Vercel; every ref is classified.');
    process.exit(0);
  }
  process.exit(1);
}
