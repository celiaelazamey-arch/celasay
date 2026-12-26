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
 * كلمة المرور **لا تُولَّد ولا تُخزَّن ولا تُجزَّأ ولا تُطبع**: تصل من البيئة
 * (`PROBE_PASSWORD`) وتبقى هناك. CodeQL رفض النسخة الأولى لأنها كانت تحفظ
 * كلمة المرور في ملف وتحسب بصمتها — والاعتراض صحيح، فحُذف المسار كله.
 *
 * الاستخدام:
 *   export PROBE_PASSWORD="$(openssl rand -base64 24)"
 *   PROBE_EMAIL='you+test@example.com' node tools/stage1Probe.mjs
 *   PROBE_EMAIL='…' PROBE_BASE_URL='https://celasay.vercel.app' node tools/stage1Probe.mjs --json /tmp/stage1.json
 *   PROBE_EMAIL='…' node tools/stage1Probe.mjs --dry-run
 *   PROBE_EMAIL='…' node tools/stage1Probe.mjs --skip-signup   # حساب منشأ من لوحة Supabase
 *
 * رموز الخروج: 0 نجاح · 1 فشل · 2 إعداد ناقص · 3 ينتظر تأكيد بريد · 4 يتطلب MFA
 */
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

export const PROVIDERS = ['openai', 'gemini', 'openrouter'];

/**
 * الوسم المتوقّع لكل مزوّد = `PROVIDER_ENDPOINTS[p].defaultModel` في
 * `src/lib/models.ts`، لأن `modelLabel` للنداء الحقيقي هو upstream id لا اسمًا
 * تجاريًا. واختبار `tests/stage1ProbeCsrf.test.ts` يفشل إن انحرف الجدول عن
 * المصدر — فالمطابقة الصارمة لا تصير كذبًا صامتًا بعد تغيير الموديل.
 */
export const EXPECTED_LABEL = {
  openai: 'gpt-6-luna',
  gemini: 'gemini-3.6-flash',
  openrouter: 'openai/gpt-6-luna',
};

const MAX_MESSAGES_PER_PROVIDER = 2;

/* ───────────────────────── دوال خالصة (قابلة للاختبار) ───────────────────────── */

/**
 * يصنّف ردًّا واحدًا من /api/agent. الترتيب مقصود: الكاش قبل «حقيقي»،
 * لأن ردّ الكاش يحمل `simulated: false` ويبدو ناجحًا.
 */
export function classifyReply(json, provider, expectedLabel = EXPECTED_LABEL[provider]) {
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
    return { provider, verdict: 'error', reason: String(json.error ?? 'ok:false').slice(0, 120), label };
  }
  if (!label.trim()) {
    return { provider, verdict: 'error', reason: 'لا وسم موديل — لا نسبة ممكنة', label };
  }
  // الصرامة المطلوبة: لا «حقيقي» بوسم لا ينطبق على المزوّد المطلوب.
  if (label !== expectedLabel) {
    return {
      provider,
      verdict: 'unattributed',
      reason: `الوسم «${label}» لا يطابق «${expectedLabel}» — لا إثبات للمزوّد`,
      label,
      expectedLabel,
    };
  }
  return { provider, verdict: 'real', reason: `نداء جديد بوسم مطابق (${expectedLabel})`, label, attribution: 'match' };
}

/**
 * عقد الحفظ/الاسترجاع — نسخة واحدة يبنيها main ويقرأها summarize.
 *
 * الخلل الذي أوجب هذا المصنع: كان `main` يمرّر { saveOk, restoreMatched }
 * و`summarize` يقرأ `save`/`restore`، فكان `syncOk` يساوي **false** في كل
 * تشغيل ناجح. مصنع واحد يجعل الانفصال مستحيلًا، والاختبار يمرّر نفس الكائن.
 */
export function buildSyncEvidence(input = {}) {
  return {
    saveOk: input.saveOk === true,
    restoreMatched: input.restoreMatched === true,
    filesRestored: Number.isFinite(input.filesRestored) ? Number(input.filesRestored) : 0,
    sessionId: typeof input.sessionId === 'string' ? input.sessionId : '',
  };
}

/** ملخّص الأداة: نجاح كلي فقط إذا كان كل مزوّد «real» ولم يفشل الحفظ/الاسترجاع. */
export function summarize(rows, syncResult) {
  const counts = { real: 0, simulated: 0, cached: 0, fallback: 0, unattributed: 0, error: 0 };
  for (const row of rows) counts[row.verdict] = (counts[row.verdict] ?? 0) + 1;
  const providersProven = [...new Set(rows.filter((r) => r.verdict === 'real').map((r) => r.provider))];
  const syncOk = Boolean(syncResult?.saveOk === true && syncResult?.restoreMatched === true);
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

export function buildHeaders(base, jar) {
  // `checkCookieSameOrigin` يرفض طلبًا بكوكي جلسة **بلا** Origin (403).
  // فإرسال أصل مطابق ليس تجميلًا: بدونه يسقط أول نداء إلى /api/agent.
  const headers = /** @type {Record<string, string>} */ ({
    'content-type': 'application/json',
    origin: base.replace(/\/+$/, ''),
  });
  if (jar && jar.size() > 0) headers.cookie = jar.header();
  return headers;
}

async function call(base, path, { method = 'POST', body, jar } = {}) {
  const headers = buildHeaders(base, jar);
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

function readPasswordFromEnv() {
  const raw = (process.env.PROBE_PASSWORD || '').trim();
  return raw.length >= 8 ? raw : null;
}

/**
 * هل نتجاوز خطوة التسجيل؟ نعم عندما يكون الحساب مُنشأً مسبقًا من لوحة
 * Supabase (المسار الوحيد الممكن عندما يكون التسجيل الذاتي معطّلًا في المشروع،
 * أو عندما يكون الحساب مؤكَّدًا يدويًا فلا حاجة لخطوة التسجيل أصلًا).
 */
export function shouldSkipSignup(argv = [], env = {}) {
  if (argv.includes('--skip-signup')) return true;
  const flag = String(env.PROBE_SKIP_SIGNUP ?? '').trim().toLowerCase();
  return flag === '1' || flag === 'true';
}

function parseArgs(argv) {
  const out = { json: null, dryRun: false, skipSignup: shouldSkipSignup(argv, process.env) };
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
  const password = args.dryRun ? '' : readPasswordFromEnv();
  if (!args.dryRun && password === null) {
    console.error('PROBE_PASSWORD مطلوب (٨ محارف فأكثر) من البيئة. توليده على جهازك:\n  export PROBE_PASSWORD="$(openssl rand -base64 24)"');
    process.exit(2);
  }

  const evidence = {
    generatedAt: new Date().toISOString(),
    base,
    email: email || '(dry-run)',
    passwordSupplied: Boolean(password),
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

  // 1) تسجيل — أو تجاوزه بحساب مُنشأ مسبقًا (لوحة Supabase)
  if (args.skipSignup) {
    record('signup', 'skipped', '--skip-signup: الحساب منشأ مسبقًا (تأكيد يدوي) — لا نداء تسجيل');
  } else {
    const signup = await call(base, '/api/auth/signup', { body: { email, password }, jar });
    if (signup.json?.confirmationRequired === true) {
      record('signup', 'blocked', 'confirmationRequired:true — يلزم تأكيد البريد قبل أي خطوة أخرى');
      evidence.verdict = 'awaiting-email-confirmation';
      console.log(
        `\nتوقّف مقصود. افتح بريد ${email} وانقر رابط التأكيد، ثم أعد التشغيل في نفس الصدفة (PROBE_PASSWORD لا يزال في البيئة).`
      );
      finish(evidence, args, 3);
      return;
    }
    if (signup.status >= 400 && signup.status !== 409) {
      record('signup', 'fail', `HTTP ${signup.status} · ${signup.text.slice(0, 160)}`);
    } else {
      record('signup', 'ok', `HTTP ${signup.status}${signup.json?.user?.id ? ' · user id مقروء' : ''}`);
    }
    if (signup.json?.user?.id) evidence.userId = signup.json.user.id;
  }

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

  evidence.sync = buildSyncEvidence({ saveOk, restoreMatched, filesRestored: files.length, sessionId });
  const summary = summarize(evidence.providerReplies, evidence.sync);
  evidence.summary = summary;
  evidence.verdict = summary.ok ? 'stage1-passed' : 'stage1-failed';

  console.log('\n── الحصيلة ──');
  console.log(`مزوّدون مُثبَتون: ${summary.providersProven.join(' · ') || 'لا أحد'}`);
  console.log(`الكاش/العرض/البديل: ${summary.counts.cached}/${summary.counts.simulated}/${summary.counts.fallback}`);
  console.log(`الحفظ والاسترجاع: ${summary.syncOk ? 'يعمل' : 'لم يثبت'}`);
  if (evidence.userId) console.log(`USER_ID للحذف من لوحة Supabase: ${evidence.userId}`);
  console.log('كلمة المرور لم تُطبع ولم تُجزَّأ ولم تُخزَّن.');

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
