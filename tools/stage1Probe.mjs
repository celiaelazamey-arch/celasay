#!/usr/bin/env node
/**
 * tools/stage1Probe.mjs — المرحلة 1: «شغال» بدليل، لا «موجود».
 *
 * يقيس على الإنتاج، بالترتيب:
 *   1. تسجيل حساب جديد (بريد اختبار يملكه المالك)
 *   2. دخول (مع رصد mfaRequired)
 *   3. رسالة قصيرة واحدة لكل مزوّد: openai · gemini · openrouter
 *   4. حفظ ملف في مساحة العمل (POST /api/supabase)
 *   5. خروج، ثم دخول ثانٍ، ثم استرجاع الملف (GET /api/supabase?sessionId=…)
 *
 * قواعد صارمة مبنية على طلب المالك:
 *   - `simulated: true`            ← فشل (محرك عرض)
 *   - `· semantic-cache` في الوسم  ← **فشل** (ردّ مخزَّن يبدو حقيقيًا)
 *   - `fallbackReason`             ← فشل (سقوط إلى بديل)
 *   - طلب تأكيد بريد                ← توقّف فوري (exit 3) ولا متابعة
 *   - سقف رسالتين لكل مزوّد         ← لا يتجاوزه البرنامج
 *   - لا يطبع كلمة المرور أبدًا، ولا يحذف حسابًا (المالك يحذف من لوحة Supabase)
 *
 * كلمة المرور تُولَّد محليًا وتُحفظ في ملف بصلاحية 600 خارج المستودع،
 * ليمكن استئناف التشغيل بعد تأكيد البريد دون أن تمرّ في الشات ولا في السجل.
 *
 * الاستخدام:
 *   PROBE_EMAIL='you+test@example.com' node tools/stage1Probe.mjs
 *   PROBE_EMAIL='…' PROBE_BASE_URL='https://celasay.vercel.app' node tools/stage1Probe.mjs --json /tmp/stage1.json
 *   PROBE_EMAIL='…' node tools/stage1Probe.mjs --dry-run
 *
 * رموز الخروج: 0 نجاح · 1 فشل · 2 إعداد ناقص · 3 ينتظر تأكيد بريد · 4 يتطلب MFA
 */
import { randomBytes, createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export const PROVIDERS = ['openai', 'gemini', 'openrouter'];

const CRED_PATH = '/tmp/celasay-stage1-cred.json';
const MAX_MESSAGES_PER_PROVIDER = 2;

/* ───────────────────────── دوال خالصة (قابلة للاختبار) ───────────────────────── */

/**
 * يصنّف ردًّا واحدًا من /api/agent. الترتيب مقصود: الكاش قبل «حقيقي»،
 * لأن ردّ الكاش يحمل `simulated: false` ويبدو ناجحًا.
 */
export function classifyReply(json, provider) {
  const label = typeof json?.modelLabel === 'string' ? json.modelLabel : '';
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    return { provider, verdict: 'error', reason: 'ردّ غير قابل للقراءة', label };
  }
  if (json.simulated === true) {
    return { provider, verdict: 'simulated', reason: 'simulated:true — محرك عرض لا مزوّد', label };
  }
  if (/semantic-cache/i.test(label)) {
    return { provider, verdict: 'cached', reason: 'ردّ مخزَّن (semantic-cache) — ليس نداءً جديدًا', label };
  }
  if (typeof json.fallbackReason === 'string' && json.fallbackReason.trim()) {
    return {
      provider,
      verdict: 'fallback',
      reason: `سقوط إلى بديل: ${json.fallbackReason.trim().slice(0, 120)}`,
      label,
    };
  }
  if (json.error || json.ok === false) {
    return {
      provider,
      verdict: 'error',
      reason: String(json.error ?? 'ok:false').slice(0, 120),
      label,
    };
  }
  if (!label.trim()) {
    return { provider, verdict: 'error', reason: 'لا وسم موديل — لا نسبة ممكنة', label };
  }
  return {
    provider,
    verdict: 'real',
    reason: 'نداء جديد بوسم موديل',
    label,
    attribution: describeAttribution(label, provider),
  };
}

/** انطباق الوسم على المزوّد — معلومة مساعدة، لا بوّابة (الوسم ليس عقدًا). */
export function describeAttribution(label, provider) {
  const l = String(label).toLowerCase();
  if (provider === 'gemini') return /gemini/.test(l) ? 'match' : 'unclear';
  if (provider === 'openai') return /\bgpt|\bo[1-4]\b/.test(l) ? 'match' : 'unclear';
  if (provider === 'openrouter') return l.includes('/') || l.includes('openrouter') ? 'match' : 'unclear';
  return 'unclear';
}

/** ملخّص الأداة: نجاح كلي فقط إذا كان كل مزوّد «real» ولم يفشل الحفظ/الاسترجاع. */
export function summarize(rows, syncResult) {
  const counts = { real: 0, simulated: 0, cached: 0, fallback: 0, error: 0 };
  for (const row of rows) counts[row.verdict] = (counts[row.verdict] ?? 0) + 1;
  const providersProven = [...new Set(rows.filter((r) => r.verdict === 'real').map((r) => r.provider))];
  const syncOk = Boolean(syncResult?.save && syncResult?.restore && syncResult.restoreMatched === true);
  return {
    counts,
    providersProven,
    syncOk,
    ok: providersProven.length === PROVIDERS.length && syncOk,
  };
}

/** سؤال قصير ببذرة عشوائية: البذرة تُبطل الكاش الدلالي وتجعل النداء جديدًا. */
export function buildPrompt(nonce) {
  return `اكتب جملة واحدة قصيرة تقول إن هذا اختبار (بذرة ${nonce}). لا شرح، لا نقاط.`;
}

export function buildAgentBody(nonce, provider) {
  return {
    prompt: buildPrompt(nonce),
    modelId: 'auto',
    mode: 'chat',
    apiSettings: { provider },
  };
}

export function buildSyncBody(sessionId, ownerToken, path, content) {
  return {
    action: 'sync',
    lang: 'ar',
    ownerToken,
    session: {
      id: sessionId,
      title: 'stage1 probe',
      mode: 'chat',
      files: [{ path, content }],
      messages: [],
    },
  };
}

/** يمنع ظهور أي مادة اعتماد في أي مخرج: نُبقي بصمة فقط. */
export function maskDigest(secret) {
  return createHash('sha256').update(String(secret)).digest('hex').slice(0, 10);
}

export function makePassword() {
  // 24 بايت عشوائية ⇒ 32 حرفًا base64url ⇒ يتجاوز أي حد أدنى معقول.
  return randomBytes(24).toString('base64url');
}

export function makeNonce() {
  return randomBytes(6).toString('hex');
}

/* ─────────────────────────     CLI (يلمس الشبكة)     ───────────────────────── */

function createJar() {
  const jar = new Map();
  return {
    store(res) {
      const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
      for (const raw of list) {
        const pair = String(raw).split(';')[0];
        const eq = pair.indexOf('=');
        if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1));
      }
    },
    header() {
      return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    },
    size() {
      return jar.size;
    },
  };
}

async function call(base, path, { method = 'POST', body, jar } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (jar && jar.size() > 0) headers.cookie = jar.header();
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  if (jar) jar.store(res);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json, text: text.slice(0, 400) };
}

function loadOrCreatePassword(envPassword) {
  if (envPassword) return { password: envPassword, source: 'env' };
  if (existsSync(CRED_PATH)) {
    try {
      const saved = JSON.parse(readFileSync(CRED_PATH, 'utf8'));
      if (typeof saved.password === 'string' && saved.password.length >= 8) {
        return { password: saved.password, source: 'reused' };
      }
    } catch {
      /* ملف تالف ⇒ نتجاهله ونولّد جديدًا */
    }
  }
  const password = makePassword();
  mkdirSync(dirname(CRED_PATH), { recursive: true });
  writeFileSync(CRED_PATH, JSON.stringify({ password }), { mode: 0o600 });
  try {
    chmodSync(CRED_PATH, 0o600);
  } catch {
    /* بعض الأنظمة لا تدعم chmod — لا نُفشل التشغيل */
  }
  return { password, source: 'generated' };
}

function parseArgs(argv) {
  const out = { json: null, dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--json' && argv[i + 1]) {
      out.json = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--dry-run') {
      out.dryRun = true;
    }
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const email = (process.env.PROBE_EMAIL || '').trim();
  const base = (process.env.PROBE_BASE_URL || 'https://celasay.vercel.app').replace(/\/+$/, '');

  if (!args.dryRun && (!email || !email.includes('@'))) {
    console.error('PROBE_EMAIL مطلوب (بريد اختبار يملكه المالك).');
    process.exit(2);
  }

  const nonce = makeNonce();
  const { password, source } = args.dryRun
    ? { password: '(لن تُولَّد في وضع المعاينة)', source: 'dry-run' }
    : loadOrCreatePassword(process.env.PROBE_PASSWORD);

  const evidence = {
    generatedAt: new Date().toISOString(),
    base,
    email: email || '(dry-run)',
    passwordDigest: args.dryRun ? null : maskDigest(password),
    passwordSource: source,
    nonce,
    steps: [],
    providerReplies: [],
    sync: null,
    userId: null,
    verdict: null,
  };
  const record = (step, status, detail) => {
    evidence.steps.push({ step, status, detail: detail ?? null });
    console.log(`[${status}] ${step}${detail ? ` — ${detail}` : ''}`);
  };

  if (args.dryRun) {
    record('plan', 'info', `${base} · ${PROVIDERS.length} مزوّدين · سقف ${MAX_MESSAGES_PER_PROVIDER} رسالة لكل مزوّد`);
    console.log(JSON.stringify({ dryRun: true, steps: evidence.steps, providers: PROVIDERS }, null, 2));
    process.exit(0);
  }

  const jar = createJar();

  // 1) تسجيل
  const signup = await call(base, '/api/auth/signup', { body: { email, password }, jar });
  if (signup.json?.confirmationRequired === true) {
    record('signup', 'blocked', 'confirmationRequired:true — يلزم تأكيد البريد قبل أي خطوة أخرى');
    evidence.verdict = 'awaiting-email-confirmation';
    console.log(`\nتوقّف مقصود. افتح بريد ${email} وانقر رابط التأكيد، ثم أعد التشغيل بنفس الأمر (كلمة المرور محفوظة في ${CRED_PATH}).`);
    finish(evidence, args, 3);
    return;
  }
  if (signup.status >= 400 && signup.status !== 409) {
    record('signup', 'fail', `HTTP ${signup.status} · ${signup.text.slice(0, 160)}`);
  } else {
    record('signup', 'ok', `HTTP ${signup.status}${signup.json?.user?.id ? ' · user id مقروء' : ''}`);
  }
  if (signup.json?.user?.id) evidence.userId = signup.json.user.id;

  // 2) دخول
  const signin = await call(base, '/api/auth/signin', { body: { email, password }, jar });
  if (signin.json?.mfaRequired === true) {
    record('signin', 'blocked', 'mfaRequired:true — الحساب يطلب TOTP');
    evidence.verdict = 'mfa-required';
    finish(evidence, args, 4);
    return;
  }
  if (signin.status !== 200 || signin.json?.ok === false) {
    record('signin', 'fail', `HTTP ${signin.status} · ${signin.text.slice(0, 200)}`);
    evidence.verdict = 'signin-failed';
    finish(evidence, args, 1);
    return;
  }
  record('signin', 'ok', `HTTP 200 · cookies: ${jar.size()}`);
  if (signin.json?.user?.id) evidence.userId = signin.json.user.id;

  const session = await call(base, '/api/auth/session', { method: 'GET', jar });
  if (session.json?.user?.id) evidence.userId = session.json.user.id;
  record('session', session.status === 200 ? 'ok' : 'warn', `HTTP ${session.status}`);

  // 3) مزوّد لكل مزوّد — رسالة واحدة، والثانية فقط عند خطأ عابر
  for (const provider of PROVIDERS) {
    let attempts = 0;
    let verdict = null;
    while (attempts < MAX_MESSAGES_PER_PROVIDER) {
      attempts += 1;
      const res = await call(base, '/api/agent', { body: buildAgentBody(`${nonce}-${attempts}`, provider), jar });
      verdict = { ...classifyReply(res.json, provider), httpStatus: res.status, attempts };
      if (res.status === 429 && attempts < MAX_MESSAGES_PER_PROVIDER) {
        await new Promise((r) => setTimeout(r, 2500));
        continue;
      }
      break;
    }
    evidence.providerReplies.push(verdict);
    record(
      `provider:${provider}`,
      verdict.verdict === 'real' ? 'ok' : 'fail',
      `${verdict.label || 'بلا وسم'} · ${verdict.reason}${verdict.attempts > 1 ? ` · محاولات:${verdict.attempts}` : ''}`
    );
  }

  // 4) حفظ
  const sessionId = `stage1-${nonce}`;
  const ownerToken = randomBytes(24).toString('base64url');
  const probePath = 'stage1/evidence.txt';
  const save = await call(base, '/api/supabase', {
    body: buildSyncBody(sessionId, ownerToken, probePath, `nonce=${nonce}`),
    jar,
  });
  const saveOk = save.status < 400 && save.json?.ok !== false;
  record('save', saveOk ? 'ok' : 'fail', `HTTP ${save.status}${saveOk ? '' : ` · ${save.text.slice(0, 160)}`}`);

  // 5) خروج ← دخول ← استرجاع
  const signout = await call(base, '/api/auth/signout', { jar });
  record('signout', signout.status < 400 ? 'ok' : 'warn', `HTTP ${signout.status}`);
  const signin2 = await call(base, '/api/auth/signin', { body: { email, password }, jar });
  record('signin-again', signin2.status === 200 ? 'ok' : 'fail', `HTTP ${signin2.status}`);

  const restore = await call(base, `/api/supabase?sessionId=${encodeURIComponent(sessionId)}`, {
    method: 'GET',
    jar,
  });
  const files = Array.isArray(restore.json?.files) ? restore.json.files : [];
  const restored = files.find((f) => f?.path === probePath);
  const restoreMatched = typeof restored?.content === 'string' && restored.content.includes(nonce);
  record(
    'restore',
    restoreMatched ? 'ok' : 'fail',
    `${files.length} ملف · ${restoreMatched ? 'المحتوى مطابق' : 'المحتوى غير مطابق أو مفقود'}`
  );

  evidence.sync = { saveOk, restoreMatched, filesRestored: files.length, sessionId };
  const summary = summarize(evidence.providerReplies, evidence.sync);
  evidence.summary = summary;
  evidence.verdict = summary.ok ? 'stage1-passed' : 'stage1-failed';

  console.log('\n── الحصيلة ──');
  console.log(`مزوّدون مُثبَتون: ${summary.providersProven.join(' · ') || 'لا أحد'}`);
  console.log(`الكاش/العرض/البديل: ${summary.counts.cached}/${summary.counts.simulated}/${summary.counts.fallback}`);
  console.log(`الحفظ والاسترجاع: ${summary.syncOk ? 'يعمل' : 'لم يثبت'}`);
  if (evidence.userId) console.log(`USER_ID للحذف من لوحة Supabase: ${evidence.userId}`);
  console.log(`كلمة المرور لم تُطبع. بصمتها: ${evidence.passwordDigest} (ملف ${CRED_PATH})`);

  finish(evidence, args, summary.ok ? 0 : 1);
}

function finish(evidence, args, code) {
  if (args.json) {
    try {
      writeFileSync(args.json, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
      console.log(`\nالأدلة كُتبت في ${args.json}`);
    } catch (err) {
      console.error(`تعذّرت كتابة الأدلة: ${err.message}`);
    }
  }
  process.exit(code);
}

const invokedDirectly = process.argv[1] && process.argv[1].endsWith('stage1Probe.mjs');
if (invokedDirectly) {
  main().catch((err) => {
    console.error(`فشل غير متوقع: ${err?.message || err}`);
    process.exit(1);
  });
}
