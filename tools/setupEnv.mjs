#!/usr/bin/env node
/**
 * [14] `npm run setup` — مُتحقّق البيئة المحلية.
 *
 * يقرأ `.env.local` (أو `.env`، أو `--file <path>`) ويحكم على صفوف **إلزامي**
 * في `docs/ENV-MATRIX.md` بالحرف: اسم ناقص = فشل معلن، وقيمة ركيكة = فشل،
 * والقيم نفسها **لا تُطبع أبداً** (الأسماء والأطوال فقط). صفوف «موصى به»
 * تحذّر لا تسقط.
 *
 * الانحراف عن المحاذاة يمنعه `tests/setupEnv.test.ts`: قائمة الإلزامي هنا
 * وصفوف `**إلزامي**` في المصفوفة يجب أن تكونا نفس المجموعة بالضبط.
 *
 * الأكواد: 0 = كل الإلزامي حاضر وسليم · 1 = ناقص أو ركيك · 2 = سوء استخدام.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** صفوف `**إلزامي**` في ENV-MATRIX — المجموعة المعتمدة (لا تُضاف ولا تُحذف بلا المصفوفة). */
export const REQUIRED = [
  {
    name: 'NEXT_PUBLIC_SUPABASE_URL',
    why: 'بلا قيمة: supabaseUrlConfigured=false ومسارات Supabase ترد 503 supabase-url-not-configured',
    valid: v => /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(v),
    hint: 'شكله: https://<ref>.supabase.co',
  },
  {
    name: 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
    why: 'كل مسارات المصادقة ترد 503 auth-not-configured — لا تسجيل دخول',
    valid: v => v.length >= 20,
    hint: 'مفتاح النشر من Supabase API Keys',
  },
  {
    name: 'TOKEN_ENCRYPTION_KEY',
    why: 'تشفير رموز الموصّلات AES-256-GCM يُرفض (≥16 حرفًا؛ يُوصى بـ openssl rand -hex 32)',
    valid: v => v.length >= 16 && !isPlaceholder(v),
    hint: 'openssl rand -hex 32',
  },
];

/** تحذيرات فقط — وجودها يُذكر وغيابها لا يُسقط. */
export const RECOMMENDED = [
  { name: 'SUPABASE_SERVICE_ROLE_KEY', why: 'ميزات الخدمة (كاش الاستجابات/الطابور) تعود null' },
  { name: 'PURGE_TOKEN_SECRET', why: 'مسار الحذف يبقى 503 purge-not-configured' },
  { name: 'CRON_SECRET', why: 'تصريف الطابور المجدول يبقى مغلقاً' },
];

function isPlaceholder(v) {
  return /^(your|xxx|change|placeholder|<|\.\.\.)/i.test(v) || v.includes('<');
}

function parseEnvFile(path) {
  const out = new Map();
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out.set(m[1], value);
  }
  return out;
}

function findEnvFile(argv) {
  const fileIdx = argv.indexOf('--file');
  if (fileIdx !== -1) {
    const p = argv[fileIdx + 1];
    if (!p) return { error: '--file يحتاج مساراً' };
    return { path: resolve(p), explicit: true };
  }
  for (const candidate of ['.env.local', '.env']) {
    if (existsSync(candidate)) return { path: resolve(candidate), explicit: false };
  }
  return { path: null, explicit: false };
}

function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('Usage: npm run setup [-- --file <path>]  (exit 0=ok · 1=missing/invalid · 2=usage)');
    return 0;
  }
  const found = findEnvFile(argv);
  if (found.error) {
    console.error(`[setup] ${found.error}`);
    return 2;
  }

  if (!found.path) {
    console.log('[setup] لا يوجد ملف بيئي محلي.');
    console.log('[setup] ابدأ بـ: cp .env.example .env.local  ثم عدّ القيم الحقيقية.');
    console.log('[setup] المطلوب إلزامياً (الأسماء فقط):');
    for (const r of REQUIRED) console.log(`   ✗ ${r.name} — ${r.hint}`);
    console.log('[setup] FAIL: 0/3 إلزامي حاضر (لا تُطبع أي قيمة)');
    return 1;
  }

  const env = parseEnvFile(found.path);
  console.log(`[setup] ملف البيئة: ${found.path.replace(process.cwd() + '/', '')}`);

  let failed = 0;
  console.log('[setup] إلزامي:');
  for (const r of REQUIRED) {
    const raw = (env.get(r.name) ?? '').trim();
    if (!raw) {
      failed += 1;
      console.log(`   ✗ ${r.name} — ناقص — ${r.why}`);
    } else if (!r.valid(raw)) {
      failed += 1;
      console.log(`   ✗ ${r.name} — قيمة غير صالحة (${raw.length} حرفًا) — ${r.why} · ${r.hint}`);
    } else {
      console.log(`   ✓ ${r.name} (${raw.length} حرفًا)`);
    }
  }

  console.log('[setup] موصى به (تحذير فقط):');
  for (const r of RECOMMENDED) {
    const raw = (env.get(r.name) ?? '').trim();
    if (!raw || isPlaceholder(raw)) console.log(`   ! ${r.name} — غائب — ${r.why}`);
    else console.log(`   ✓ ${r.name} (${raw.length} حرفًا)`);
  }

  if (failed > 0) {
    console.log(`[setup] FAIL: ${failed}/${REQUIRED.length} إلزامي ناقص أو ركيك (الأسماء فقط، لا قيم)`);
    return 1;
  }
  console.log(`[setup] OK: ${REQUIRED.length}/${REQUIRED.length} إلزامي حاضر وسليم`);
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(main(process.argv.slice(2)));
}
