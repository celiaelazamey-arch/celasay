#!/usr/bin/env node
/**
 * `npm run preflight:ingest <url>` — هل يمكن تنفيذ P0 من هذه البيئة قبل أي تنزيل؟
 *
 * سبب الوجود: في محاولتين متتاليتين اكتُشف انعدام الوصول وانعدام
 * `ffmpeg`/`tesseract` **بعد** بدء المحاولة، فأُنتج سجل فشل ثم توقّف. الاكتشاف
 * المبكر يحوّل دقائق إلى ثانيتين، ويمنع الوعد بقدرة غير موجودة (transcript
 * فقط مقابل OCR للشاشة).
 *
 * ثلاثة أركان، كل منها له مصدر مستقل:
 *   1. الشبكة: مصافحة TLS خام إلى المضيف — لا نثق بـ`curl` وحده.
 *   2. الأدوات: وجود الملف التنفيذي فعلاً.
 *   3. المخرجات: أي خطوات P0 ممكنة، وأيّها مستحيل، مع السبب.
 *
 * عقد رمز الخروج (نفس عقد المستودع):
 *   0 = كل ما تحتاجه P0 متاح
 *   1 = فشل تحقّق (الرابط تالف، أو فحص يحتاج مدخلاً ولم يُعطَ)
 *   2 = لم يُقس (حجب شبكي أو أدوات ناقصة) — وليس نجاحاً
 */
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import tls from 'node:tls';

/** المضيف من رابط — `null` بدل تخمينه عند رابط تالف. */
export function parseHost(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.hostname || null;
  } catch {
    return null;
  }
}

/**
 * هل تُكتمل مصافحة TLS إلى المضيف على 443؟
 *
 * `connect` نقطة حقن: الافتراضي هو `tls.connect` الحقيقي، والاختبار يمرّر
 * بديلًا حتميًا. السبب مقيس: الاختبار كان يستدعي شبكة حقيقية، فسقط في أي
 * حاوية يعلّق فيها DNS بدل أن يرفض (timeout بدل dns-failure) — مصدر flake
 * وحيد في 2872 اختبارًا. الفحص نفسه لم يتغيّر؛ الذي تغيّر أن سلوكه صار
 * قابلًا للإثبات بلا شبكة.
 */
export function probeTls(host, timeoutMs = 8000, connect = tls.connect) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (reachable, reason) => {
      if (settled) return;
      settled = true;
      resolve({ reachable, reason });
    };
    const socket = connect({ host, port: 443, servername: host, timeout: timeoutMs }, () => {
      socket.destroy();
      done(true, 'tls-ok');
    });
    socket.on('timeout', () => {
      socket.destroy();
      done(false, 'timeout');
    });
    socket.on('error', (err) => {
      socket.destroy();
      // تمييز صريح: المصافحة مقطوعة (حجب مسار) لا اسم لم يُحلَّ (DNS).
      const code = err?.code ?? '';
      done(false, code === 'ENOTFOUND' ? 'dns-failure' : `tls-closed:${code || err?.name || 'error'}`);
    });
  });
}

/** وجود ملف تنفيذي في PATH — بلا تخمين. */
export function hasBinary(name) {
  try {
    execFileSync('sh', ['-c', `command -v ${JSON.stringify(name)}`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * القرار من القياس — دالة نقية قابلة للاختبار.
 *
 * `steps` ثلاثة أهداف مستقلة عمداً: قد يكون transcript ممكناً بينما OCR
 * مستحيل. توحيدهما في «P0 ممكن/غير ممكن» يخفي نصف الحقيقة ويسقط العمل الذي
 * كان قابلاً للتنفيذ.
 */
export function planIngest({ reachable, ytDlp, ffmpeg, whisper, ocr }) {
  const steps = [
    {
      id: 'download',
      label: 'fetch media / captions',
      possible: reachable && ytDlp,
      blockedBy: !reachable ? 'host unreachable from this environment' : !ytDlp ? 'yt-dlp not installed' : null,
    },
    {
      id: 'transcript',
      label: 'transcript.json',
      possible: reachable && ytDlp && whisper,
      blockedBy: !reachable
        ? 'host unreachable from this environment'
        : !ytDlp
          ? 'yt-dlp not installed'
          : !whisper
            ? 'faster-whisper not installed (usable only if captions exist)'
            : null,
    },
    {
      id: 'frames',
      label: 'frames/ at scene changes + ocr.json',
      possible: reachable && ytDlp && ffmpeg && ocr,
      blockedBy: !reachable
        ? 'host unreachable from this environment'
        : !ffmpeg
          ? 'ffmpeg absent (OS package, not installable from pypi)'
          : !ocr
            ? 'no OCR engine (tesseract is an OS package)'
            : null,
    },
  ];
  // Gate P0 لا يمرّ إلا إذا كان كل هدف ممكنًا؛ وإلا فالحالة «لم يُقس» لا «سليم».
  const allPossible = steps.every((s) => s.possible);
  const nonePossible = steps.every((s) => !s.possible);
  const code = allPossible ? 0 : nonePossible ? 2 : 2;
  return { steps, allPossible, code, partial: !allPossible && steps.some((s) => s.possible) };
}

export async function run(url, env = process.env) {
  const host = parseHost(url);
  if (!host) {
    return {
      ok: false,
      code: 1,
      host: null,
      reason: 'invalid-url: a full http(s) URL is required, not a bare id',
    };
  }
  const net = await probeTls(host);
  const tools = {
    ytDlp: hasBinary(env.YT_DLP_BIN || 'yt-dlp'),
    ffmpeg: hasBinary('ffmpeg'),
    // الوحدة قد تكون مثبّتة بلا ملف تنفيذي: يُقاس الاستيراد لا الاسم.
    whisper: hasBinary('whisper') || probePythonModule('faster_whisper'),
    ocr: hasBinary('tesseract'),
  };
  const plan = planIngest({ reachable: net.reachable, ...tools });
  return { ok: plan.allPossible, code: plan.code, host, network: net, tools, plan };
}

function probePythonModule(mod) {
  try {
    execFileSync('python3', ['-c', `import ${mod}`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function main(argv) {
  const url = argv[2];
  if (!url) {
    console.error('usage: node tools/ingestPreflight.mjs <video-url> [--json]');
    return 1;
  }
  return run(url).then((r) => {
    if (argv.includes('--json')) {
      console.log(JSON.stringify(r, null, 2));
    } else {
      console.log(`host: ${r.host ?? '(invalid url)'}`);
      if (r.network) console.log(`network: ${r.network.reachable ? 'reachable' : 'BLOCKED'} (${r.network.reason})`);
      if (r.tools) {
        console.log('tools: ' + Object.entries(r.tools).map(([k, v]) => `${k}=${v ? 'yes' : 'no'}`).join(' '));
        for (const s of r.plan.steps) {
          console.log(`  [${s.possible ? 'CAN ' : 'CANT'}] ${s.id.padEnd(10)} ${s.label}${s.blockedBy ? ` — ${s.blockedBy}` : ''}`);
        }
        if (r.plan.partial) console.log('note: P0 is PARTIAL - some steps cannot run here. Do not promise the blocked ones.');
      }
      if (r.reason) console.log(`reason: ${r.reason}`);
    }
    return r.code;
  });
}

// `policy` يمنع رمز 2 أن يُقرأ «صفر» من المشغّلات التي تعتبر كل ما ليس 1 نجاحاً.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  Promise.resolve(main(process.argv)).then(
    (code) => process.exit(code),
    (err) => {
      console.error(`preflight crashed: ${err?.message ?? err}`);
      process.exit(1);
    }
  );
}
