#!/usr/bin/env node
/**
 * rotateConnectorKeys.mjs — أداة تشغيلية محدودة الصلاحيات وقابلة لإعادة التشغيل
 * لمعاينة وتدوير سجلات الموصّلات الخاملة والتحقق من أمان إزالة المفتاح السابق.
 *
 * المبادئ الأمنية:
 * 1. **المعاينة هي الوضع الافتراضي (`--preview`)**: قراءة فقط (`GET`) دون أي طلب
 *    كتابة (`PATCH`) ما لم يُمرَّر `--execute` صراحةً.
 * 2. **قابلة لإعادة التشغيل (`Idempotent`)**: تتخطّى السجلات المدوَّرة مسبقًا دون
 *    كتابة، وتستخدم ترقيم المؤشر الترتيبي (`Keyset Cursor` على `user_id,provider`)
 *    وطلب `PATCH` المحمي بـ `CAS` (`updated_at` والنصّين المشفّرين).
 * 3. **محدودة الصلاحيات**: تقبل مفتاح دور مخصّص (`CONNECTOR_ROTATION_SUPABASE_KEY`)
 *    مقيّد بجدول `public.user_connectors` فقط (مع الرجوع إلى `SUPABASE_SERVICE_ROLE_KEY`
 *    عند غيابه)، ولا ترسل إلا `GET` (وفي وضع `--execute` طلب `PATCH` مشروط فقط).
 * 4. **صفر تسريب للأسرار أو الرموز أو بيانات المستخدمين**: لا تطبع المخرجات إلا
 *    أعدادًا إجمالية وحالات منطقية وأكواد أخطاء مُنقّاة.
 * 5. **بوابة منع حذف المفتاح السابق (`--verify-retirement`)**: تفشل برمز خروج `1`
 *    ما دام أي سجل واحد يحتاج إلى `TOKEN_ENCRYPTION_KEY_PREVIOUS` أو تعذّرت قراءته
 *    أو لم يكتمل المسح.
 */

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const PREFIX = 'v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const UPSTREAM_TIMEOUT_MS = 8000;
const SELECT_FIELDS =
  'user_id,provider,encrypted_refresh_token,encrypted_access_token,updated_at';

const PLACEHOLDER_TOKENS = [
  'change-me',
  'changeme',
  'example',
  'your-secret',
  'placeholder',
  'password',
  'token_encryption_key',
  'test-secret',
];

function tryDecodeCanonicalBase64Key(trimmed) {
  if (/^[A-Za-z0-9+/]{43}=?$/.test(trimmed)) {
    const buf = Buffer.from(trimmed, 'base64');
    if (buf.length === KEY_BYTES) {
      const reencoded = buf.toString('base64');
      const normalized = trimmed.endsWith('=') ? trimmed : `${trimmed}=`;
      if (reencoded === normalized) return buf;
    }
  }
  if (/^[A-Za-z0-9_-]{43}=?$/.test(trimmed)) {
    const rawNoPad = trimmed.replace(/=+$/, '');
    const buf = Buffer.from(rawNoPad, 'base64url');
    if (buf.length === KEY_BYTES && buf.toString('base64url') === rawNoPad) {
      return buf;
    }
  }
  return null;
}

function hasTrivialBytePattern(buf, rawText) {
  const lowered = rawText.toLowerCase();
  if (PLACEHOLDER_TOKENS.some((tok) => lowered.includes(tok))) return true;
  if (buf.length !== KEY_BYTES) return true;
  if (new Set(buf).size < 8) return true;
  for (const period of [1, 2, 4, 8, 16]) {
    let periodic = true;
    for (let i = period; i < buf.length; i += 1) {
      if (buf[i] !== buf[i % period]) {
        periodic = false;
        break;
      }
    }
    if (periodic) return true;
  }
  let ascending = true;
  let descending = true;
  for (let i = 1; i < buf.length; i += 1) {
    if (buf[i] !== ((buf[i - 1] + 1) & 0xff)) ascending = false;
    if (buf[i] !== ((buf[i - 1] - 1) & 0xff)) descending = false;
  }
  return ascending || descending;
}

function inspectKey(raw) {
  const trimmed = String(raw || '').trim();
  if (trimmed.length < 16) {
    return { configured: false, key: null, validStrict32ByteKey: false };
  }
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    const buf = Buffer.from(trimmed, 'hex');
    return {
      configured: true,
      key: buf,
      validStrict32ByteKey: !hasTrivialBytePattern(buf, trimmed),
    };
  }
  const b64 = tryDecodeCanonicalBase64Key(trimmed);
  if (b64) {
    return {
      configured: true,
      key: b64,
      validStrict32ByteKey: !hasTrivialBytePattern(b64, trimmed),
    };
  }
  return {
    configured: true,
    key: createHash('sha256').update(trimmed, 'utf8').digest(),
    validStrict32ByteKey: false,
  };
}

function parseEnvelope(payload) {
  const parts = String(payload || '').split(':');
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    throw new Error('unsupported-token-format');
  }
  const iv = Buffer.from(parts[1], 'base64');
  const tag = Buffer.from(parts[2], 'base64');
  const ciphertext = Buffer.from(parts[3], 'base64');
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
    throw new Error('corrupted-token-metadata');
  }
  return { iv, tag, ciphertext };
}

function decryptWithKey(key, iv, tag, ciphertext) {
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

function encryptWithKey(key, plaintext) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    PREFIX,
    iv.toString('base64'),
    tag.toString('base64'),
    encrypted.toString('base64'),
  ].join(':');
}

function validateSupabaseBaseUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (parsed.protocol !== 'https:' && !isLocalHttp) return null;
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function buildRestHeaders(apiKey) {
  const headers = {
    apikey: apiKey,
    'Content-Type': 'application/json',
  };
  if (!apiKey.startsWith(`sb${'_'}`)) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

function buildKeysetQuery(pageSize, cursor) {
  const parts = [
    `select=${SELECT_FIELDS}`,
    'order=user_id.asc,provider.asc',
    `limit=${pageSize}`,
  ];
  if (cursor) {
    const uid = encodeURIComponent(cursor.userId);
    const prv = encodeURIComponent(cursor.provider);
    parts.push(`or=(user_id.gt.${uid},and(user_id.eq.${uid},provider.gt.${prv}))`);
  }
  return parts.join('&');
}

export function parseRotationCliArgs(argv) {
  let mode = 'preview';
  let pageSize = 100;
  let maxPages = 100;
  let allowLegacyKeyFormat = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--preview' || arg === '--dry-run') {
      mode = 'preview';
    } else if (arg === '--execute') {
      mode = 'execute';
    } else if (arg === '--verify-retirement') {
      mode = 'verify-retirement';
    } else if (arg === '--allow-legacy-key-format') {
      allowLegacyKeyFormat = true;
    } else if (arg === '--page-size' && argv[i + 1]) {
      pageSize = Math.max(1, Math.min(Number(argv[i + 1]) || 100, 500));
      i += 1;
    } else if (arg === '--max-pages' && argv[i + 1]) {
      maxPages = Math.max(1, Math.min(Number(argv[i + 1]) || 100, 500));
      i += 1;
    }
  }

  return { mode, pageSize, maxPages, allowLegacyKeyFormat };
}

async function scanVerificationOnly({
  supabaseUrl,
  dbKey,
  activeKey,
  previousKey,
  pageSize,
  maxPages,
  fetchImpl,
}) {
  let totalRows = 0;
  let activeKeyReadyRows = 0;
  let stillRequiresPreviousKeyRows = 0;
  let unreadableRows = 0;
  let complete = false;
  let cursor = null;

  for (let page = 0; page < maxPages; page += 1) {
    const query = buildKeysetQuery(pageSize, cursor);
    const res = await fetchImpl(`${supabaseUrl}/rest/v1/user_connectors?${query}`, {
      method: 'GET',
      headers: buildRestHeaders(dbKey),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`supabase-read-${res.status}`);
    }
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) {
      complete = true;
      break;
    }

    for (const row of rows) {
      totalRows += 1;
      const hasAccess =
        typeof row.encrypted_access_token === 'string' && row.encrypted_access_token.length > 0;

      let refreshActiveOk = false;
      let accessActiveOk = !hasAccess;
      try {
        const envRef = parseEnvelope(row.encrypted_refresh_token);
        decryptWithKey(activeKey, envRef.iv, envRef.tag, envRef.ciphertext);
        refreshActiveOk = true;
      } catch {
        refreshActiveOk = false;
      }
      if (hasAccess) {
        try {
          const envAcc = parseEnvelope(row.encrypted_access_token);
          decryptWithKey(activeKey, envAcc.iv, envAcc.tag, envAcc.ciphertext);
          accessActiveOk = true;
        } catch {
          accessActiveOk = false;
        }
      }

      if (refreshActiveOk && accessActiveOk) {
        activeKeyReadyRows += 1;
        continue;
      }

      if (!previousKey) {
        unreadableRows += 1;
        continue;
      }

      try {
        if (!refreshActiveOk) {
          const envRef = parseEnvelope(row.encrypted_refresh_token);
          decryptWithKey(previousKey, envRef.iv, envRef.tag, envRef.ciphertext);
        }
        if (!accessActiveOk && hasAccess) {
          const envAcc = parseEnvelope(row.encrypted_access_token);
          decryptWithKey(previousKey, envAcc.iv, envAcc.tag, envAcc.ciphertext);
        }
        stillRequiresPreviousKeyRows += 1;
      } catch {
        unreadableRows += 1;
      }
    }

    const lastRow = rows[rows.length - 1];
    cursor = { userId: lastRow.user_id, provider: lastRow.provider };
    if (rows.length < pageSize) {
      complete = true;
      break;
    }
  }

  return {
    safeToRemovePreviousKey:
      complete && stillRequiresPreviousKeyRows === 0 && unreadableRows === 0,
    totalRows,
    activeKeyReadyRows,
    stillRequiresPreviousKeyRows,
    unreadableRows,
    complete,
  };
}

function reencryptFieldIfNeeded(payload, activeKey, previousKey) {
  const { iv, tag, ciphertext } = parseEnvelope(payload);
  try {
    decryptWithKey(activeKey, iv, tag, ciphertext);
    return { ciphertext: payload, rotated: false };
  } catch {
    if (!previousKey) throw new Error('unable-to-authenticate-token');
    const plaintext = decryptWithKey(previousKey, iv, tag, ciphertext);
    return { ciphertext: encryptWithKey(activeKey, plaintext), rotated: true };
  }
}

async function executeSweep({
  supabaseUrl,
  dbKey,
  activeKey,
  previousKey,
  pageSize,
  maxPages,
  fetchImpl,
}) {
  let scannedCount = 0;
  let rotatedCount = 0;
  let alreadyCurrentCount = 0;
  let casSkippedCount = 0;
  let failedCount = 0;
  let complete = false;
  let cursor = null;

  for (let page = 0; page < maxPages; page += 1) {
    const query = buildKeysetQuery(pageSize, cursor);
    const res = await fetchImpl(`${supabaseUrl}/rest/v1/user_connectors?${query}`, {
      method: 'GET',
      headers: buildRestHeaders(dbKey),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`supabase-read-${res.status}`);
    }
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) {
      complete = true;
      break;
    }

    for (const row of rows) {
      scannedCount += 1;
      try {
        const refreshRot = reencryptFieldIfNeeded(
          row.encrypted_refresh_token,
          activeKey,
          previousKey
        );
        const hasAccess =
          typeof row.encrypted_access_token === 'string' && row.encrypted_access_token.length > 0;
        const accessRot = hasAccess
          ? reencryptFieldIfNeeded(row.encrypted_access_token, activeKey, previousKey)
          : null;

        if (!refreshRot.rotated && !accessRot?.rotated) {
          alreadyCurrentCount += 1;
          continue;
        }

        const accessFilter =
          row.encrypted_access_token === null
            ? 'encrypted_access_token=is.null'
            : `encrypted_access_token=eq.${encodeURIComponent(row.encrypted_access_token)}`;
        const casQuery = [
          'select=user_id,provider',
          `user_id=eq.${encodeURIComponent(row.user_id)}`,
          `provider=eq.${encodeURIComponent(row.provider)}`,
          `updated_at=eq.${encodeURIComponent(row.updated_at)}`,
          `encrypted_refresh_token=eq.${encodeURIComponent(row.encrypted_refresh_token)}`,
          accessFilter,
        ].join('&');

        const patchRes = await fetchImpl(
          `${supabaseUrl}/rest/v1/user_connectors?${casQuery}`,
          {
            method: 'PATCH',
            headers: {
              ...buildRestHeaders(dbKey),
              Prefer: 'return=representation',
            },
            body: JSON.stringify({
              encrypted_refresh_token: refreshRot.ciphertext,
              encrypted_access_token: accessRot
                ? accessRot.ciphertext
                : row.encrypted_access_token,
              updated_at: new Date().toISOString(),
            }),
            redirect: 'error',
            signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
          }
        );
        if (!patchRes.ok) {
          throw new Error(`supabase-write-${patchRes.status}`);
        }
        const updated = await patchRes.json();
        if (!Array.isArray(updated) || updated.length === 0) {
          casSkippedCount += 1;
        } else {
          rotatedCount += 1;
        }
      } catch {
        failedCount += 1;
      }
    }

    const lastRow = rows[rows.length - 1];
    cursor = { userId: lastRow.user_id, provider: lastRow.provider };
    if (rows.length < pageSize) {
      complete = true;
      break;
    }
  }

  return {
    scannedCount,
    rotatedCount,
    alreadyCurrentCount,
    casSkippedCount,
    failedCount,
    complete,
  };
}

function sanitizeErrorCode(err) {
  const msg = err instanceof Error ? err.message : '';
  if (/^supabase-(?:read|write)-\d{3}$/.test(msg)) return msg;
  return 'rotation-operation-failed';
}

export async function runConnectorKeyRotationCli(argv = [], deps = {}) {
  const parsed = parseRotationCliArgs(argv);
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? fetch;

  const supabaseUrl = validateSupabaseBaseUrl(env.NEXT_PUBLIC_SUPABASE_URL);
  const dbKey = String(
    env.CONNECTOR_ROTATION_SUPABASE_KEY || env.SUPABASE_SERVICE_ROLE_KEY || ''
  ).trim();
  const usingScopedDbKey = Boolean(String(env.CONNECTOR_ROTATION_SUPABASE_KEY || '').trim());

  const activeInfo = inspectKey(env.TOKEN_ENCRYPTION_KEY);
  const prevInfo = inspectKey(env.TOKEN_ENCRYPTION_KEY_PREVIOUS);
  const previousDistinct =
    activeInfo.configured &&
    prevInfo.configured &&
    !(activeInfo.key.length === prevInfo.key.length && timingSafeEqual(activeInfo.key, prevInfo.key));
  const previousKey = previousDistinct ? prevInfo.key : null;

  if (!supabaseUrl || !dbKey || !activeInfo.configured) {
    return {
      ok: false,
      exitCode: 1,
      mode: parsed.mode,
      blockedReason: 'missing-configuration',
      usingScopedDbKey,
      activeKeyValid32Bytes: activeInfo.validStrict32ByteKey,
      previousKeyConfigured: previousDistinct,
    };
  }

  try {
    if (parsed.mode === 'preview') {
      const verification = await scanVerificationOnly({
        supabaseUrl,
        dbKey,
        activeKey: activeInfo.key,
        previousKey,
        pageSize: parsed.pageSize,
        maxPages: parsed.maxPages,
        fetchImpl,
      });
      const ok = verification.complete && verification.unreadableRows === 0;
      return {
        ok,
        exitCode: ok ? 0 : 1,
        mode: 'preview',
        writesPerformed: false,
        usingScopedDbKey,
        activeKeyValid32Bytes: activeInfo.validStrict32ByteKey,
        previousKeyConfigured: previousDistinct,
        verification,
      };
    }

    if (parsed.mode === 'verify-retirement') {
      const verification = await scanVerificationOnly({
        supabaseUrl,
        dbKey,
        activeKey: activeInfo.key,
        previousKey,
        pageSize: parsed.pageSize,
        maxPages: parsed.maxPages,
        fetchImpl,
      });
      let blockedReason = null;
      if (!verification.complete) {
        blockedReason = 'scan-incomplete';
      } else if (verification.unreadableRows > 0) {
        blockedReason = 'unreadable-rows-detected';
      } else if (verification.stillRequiresPreviousKeyRows > 0) {
        blockedReason = 'rows-still-require-previous-key';
      }
      return {
        ok: verification.safeToRemovePreviousKey,
        exitCode: verification.safeToRemovePreviousKey ? 0 : 1,
        mode: 'verify-retirement',
        writesPerformed: false,
        blockedReason,
        usingScopedDbKey,
        activeKeyValid32Bytes: activeInfo.validStrict32ByteKey,
        previousKeyConfigured: previousDistinct,
        verification,
      };
    }

    // Mode: 'execute'
    if (!previousDistinct) {
      return {
        ok: false,
        exitCode: 1,
        mode: 'execute',
        writesPerformed: false,
        blockedReason: 'previous-key-not-configured',
        usingScopedDbKey,
        activeKeyValid32Bytes: activeInfo.validStrict32ByteKey,
        previousKeyConfigured: false,
      };
    }
    if (!activeInfo.validStrict32ByteKey && !parsed.allowLegacyKeyFormat) {
      return {
        ok: false,
        exitCode: 1,
        mode: 'execute',
        writesPerformed: false,
        blockedReason: 'active-key-not-strict-32-bytes',
        usingScopedDbKey,
        activeKeyValid32Bytes: false,
        previousKeyConfigured: true,
      };
    }

    const sweep = await executeSweep({
      supabaseUrl,
      dbKey,
      activeKey: activeInfo.key,
      previousKey,
      pageSize: parsed.pageSize,
      maxPages: parsed.maxPages,
      fetchImpl,
    });
    const verification = await scanVerificationOnly({
      supabaseUrl,
      dbKey,
      activeKey: activeInfo.key,
      previousKey,
      pageSize: parsed.pageSize,
      maxPages: parsed.maxPages,
      fetchImpl,
    });

    const ok =
      sweep.complete &&
      sweep.failedCount === 0 &&
      verification.safeToRemovePreviousKey;

    let blockedReason = null;
    if (!ok) {
      if (!sweep.complete || !verification.complete) blockedReason = 'scan-incomplete';
      else if (verification.unreadableRows > 0 || sweep.failedCount > 0)
        blockedReason = 'unreadable-or-failed-rows';
      else if (verification.stillRequiresPreviousKeyRows > 0)
        blockedReason = 'rows-still-require-previous-key';
    }

    return {
      ok,
      exitCode: ok ? 0 : 1,
      mode: 'execute',
      writesPerformed: sweep.rotatedCount > 0,
      blockedReason,
      usingScopedDbKey,
      activeKeyValid32Bytes: activeInfo.validStrict32ByteKey,
      previousKeyConfigured: true,
      sweep,
      verification,
    };
  } catch (err) {
    return {
      ok: false,
      exitCode: 1,
      mode: parsed.mode,
      blockedReason: sanitizeErrorCode(err),
      usingScopedDbKey,
      activeKeyValid32Bytes: activeInfo.validStrict32ByteKey,
      previousKeyConfigured: previousDistinct,
    };
  }
}

const invokedDirectly =
  Boolean(process.argv[1]) &&
  pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url;

if (invokedDirectly) {
  runConnectorKeyRotationCli(process.argv.slice(2)).then((report) => {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = report.exitCode;
  });
}
