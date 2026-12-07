import { describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { runVerification } from '../tools/postDeployVerify.mjs';
import { sendAlert } from '../tools/sentinelNotify.mjs';

/**
 * أدوات التشغيل (tools/*.mjs) تعمل داخل CI وتقرّر أحمر/أخضر، لكن مسارها
 * التنفيذي لم يكن يُقاس. هنا نغطّي الطبقتين:
 *   1. الحلقة نفسها عبر التصدير المباشر (حقن sleep/fetch ⇒ حتمية وبلا انتظار).
 *   2. العمليّة الفعلية عبر spawn لثلاث حالات فقط — لإثبات رمز الخروج الحقيقي.
 * كل الشبكة محلية: خادم على 127.0.0.1 بمنفذ عشوائي، ولا نطيل أي مهلة.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NODE = process.execPath;
const SHA_OLD = '8bf6c3ac445a5768f5d3082eabe8189e9e4ea5a9';
const SHA_NEW = '1dee4dc0000000000000000000000000000000ab';

const healthyBody = (commitSha: string | null) => ({
  ok: true,
  status: 'healthy',
  timestamp: '2026-12-06T00:00:00.000Z',
  commitSha,
  checks: {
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
  },
});

type Handler = (
  req: import('node:http').IncomingMessage,
  body: string
) => { status: number; body: unknown };

async function withServer(handler: Handler) {
  let hits = 0;
  const server: Server = createServer((req, res) => {
    hits += 1;
    let raw = '';
    req.on('data', (c) => {
      raw += c;
    });
    req.on('end', () => {
      const out = handler(req, raw);
      res.writeHead(out.status, { 'content-type': 'application/json' });
      res.end(typeof out.body === 'string' ? out.body : JSON.stringify(out.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    base: `http://127.0.0.1:${port}`,
    hits: () => hits,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

const verificationArgs = (url: string, attempts = 1) => ({
  url: `${url}/api/health`,
  attempts,
  delayMs: 1,
  expectedSha: SHA_NEW,
  requireSha: true,
});

/** لا انتظار حقيقي: العدّاد يحل فورًا، والدلالة تُقاس بعدد الاستدعاءات. */
const noSleep = () => {
  let sleeps = 0;
  const sleep = async () => {
    sleeps += 1;
  };
  return { sleep, sleeps: () => sleeps };
};

describe('postDeployVerify · runVerification (the loop CI depends on)', () => {
  it('passes on the first attempt when production already serves the expected SHA', async () => {
    const srv = await withServer(() => ({ status: 200, body: healthyBody(SHA_NEW) }));
    try {
      const lines: string[] = [];
      const { sleep, sleeps } = noSleep();
      const res = await runVerification(verificationArgs(srv.base), { sleep, log: (l) => lines.push(l) });
      expect(res.ok).toBe(true);
      expect(res.notes).toContain(`commit-sha-verified:${SHA_NEW.slice(0, 7)}`);
      expect(sleeps()).toBe(0);
      expect(JSON.parse(lines[0]).attempts).toBe(1);
    } finally {
      await srv.close();
    }
  });

  it('keeps polling through a stale deployment and succeeds when the alias switches', async () => {
    let call = 0;
    const srv = await withServer(() => {
      call += 1;
      return { status: 200, body: healthyBody(call < 3 ? SHA_OLD : SHA_NEW) };
    });
    try {
      const { sleep, sleeps } = noSleep();
      const res = await runVerification(verificationArgs(srv.base, 3), { sleep });
      expect(res.ok).toBe(true);
      expect(srv.hits()).toBe(3);
      expect(sleeps()).toBe(2);
    } finally {
      await srv.close();
    }
  });

  it('fails closed with both SHAs when production never catches up', async () => {
    const srv = await withServer(() => ({ status: 200, body: healthyBody(SHA_OLD) }));
    try {
      const { sleep } = noSleep();
      const res = await runVerification(verificationArgs(srv.base, 2), { sleep });
      expect(res.ok).toBe(false);
      expect(res.failures).toContain(
        `commit-sha-mismatch:${SHA_OLD.slice(0, 7)}!=${SHA_NEW.slice(0, 7)}`
      );
      expect(srv.hits()).toBe(2);
    } finally {
      await srv.close();
    }
  });

  it('retries HTTP errors and unparsable bodies instead of trusting them', async () => {
    let call = 0;
    const srv = await withServer(() => {
      call += 1;
      if (call === 1) return { status: 503, body: { ok: false } };
      if (call === 2) return { status: 200, body: 'not-json' };
      return { status: 200, body: healthyBody(SHA_NEW) };
    });
    try {
      const { sleep } = noSleep();
      const res = await runVerification(verificationArgs(srv.base, 3), { sleep });
      expect(res.ok).toBe(true);
      expect(srv.hits()).toBe(3);
    } finally {
      await srv.close();
    }
  });

  it('reports a missing SHA as a failure when --require-sha is set', async () => {
    const srv = await withServer(() => ({ status: 200, body: healthyBody(null) }));
    try {
      const { sleep } = noSleep();
      const res = await runVerification(verificationArgs(srv.base), { sleep });
      expect(res.ok).toBe(false);
      expect(res.failures).toContain('commit-sha-missing');
    } finally {
      await srv.close();
    }
  });
});

describe('sentinelNotify · sendAlert decisions', () => {
  const baseArgs = {
    status: 'fail',
    failures: 'http-503',
    notes: '',
    url: 'https://example.test/api/health',
    webhook: '',
  };

  it('is a truthful no-op when no webhook is configured', async () => {
    const lines: string[] = [];
    const res = await sendAlert(baseArgs, { log: (l) => lines.push(l) });
    expect(res).toEqual({ code: 0, action: 'skipped' });
    expect(lines.join('\n')).toContain('skipped: no webhook configured');
  });

  it('refuses any payload that matches a secret pattern', async () => {
    const errors: string[] = [];
    const res = await sendAlert(
      { ...baseArgs, failures: 'service_role', webhook: 'http://127.0.0.1:9/hook' },
      { error: (l) => errors.push(l) }
    );
    expect(res).toEqual({ code: 1, action: 'refused' });
    expect(errors.join('\n')).toContain('refusing to send');
  });

  it('posts the incident payload without secrets and reports the HTTP status', async () => {
    let received = '';
    const srv = await withServer((_req, body) => {
      received = body;
      return { status: 204, body: '' };
    });
    try {
      const lines: string[] = [];
      const res = await sendAlert(
        { ...baseArgs, webhook: `${srv.base}/hook` },
        { log: (l) => lines.push(l) }
      );
      expect(res).toEqual({ code: 0, action: 'sent', httpStatus: 204 });
      expect(lines.join('\n')).toContain('HTTP 204');
      const payload = JSON.parse(received);
      expect(payload.content).toContain('🔴');
      expect(payload.content).toContain('failures: http-503');
      expect(JSON.stringify(payload)).not.toMatch(/service_role|sb_secret_|sk-/);
    } finally {
      await srv.close();
    }
  });

  it('returns a failing code when the webhook answers non-2xx', async () => {
    const srv = await withServer(() => ({ status: 500, body: { ok: false } }));
    try {
      const res = await sendAlert({ ...baseArgs, webhook: `${srv.base}/hook` }, { log: () => {} });
      expect(res).toEqual({ code: 1, action: 'failed', httpStatus: 500 });
    } finally {
      await srv.close();
    }
  });

  it('returns a failing code when the webhook host is unreachable', async () => {
    const errors: string[] = [];
    const res = await sendAlert(
      { ...baseArgs, webhook: 'http://127.0.0.1:9/hook' },
      { error: (l) => errors.push(l) }
    );
    expect(res.action).toBe('failed');
    expect(res.code).toBe(1);
    expect(errors.join('\n')).toContain('webhook failed');
  });

  it('reports recovery with a green payload, not the failure icon', async () => {
    let received = '';
    const srv = await withServer((_req, body) => {
      received = body;
      return { status: 200, body: '' };
    });
    try {
      await sendAlert(
        { ...baseArgs, status: 'recovered', webhook: `${srv.base}/hook` },
        { log: () => {} }
      );
      expect(JSON.parse(received).content).toContain('🟢');
    } finally {
      await srv.close();
    }
  });
});

/** طبقة العمليّة: ثلاث حالات فقط لإثبات رمز الخروج الفعلي (لا تغطية، بل سلوك). */
function runCli(script: string, args: string[]) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(NODE, [join(ROOT, script), ...args], { cwd: ROOT });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 15_000);
    child.stdout.on('data', (d) => {
      stdout += String(d);
    });
    child.stderr.on('data', (d) => {
      stderr += String(d);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

describe('CLI exit codes (process level)', () => {
  it('sentinelNotify exits 0 on the honest no-op', async () => {
    const run = await runCli('tools/sentinelNotify.mjs', ['--status', 'fail', '--failures', 'http-503']);
    expect(run.code).toBe(0);
    expect(run.stdout).toContain('skipped: no webhook configured');
  });

  it('sentinelNotify exits 1 when it refuses a secret-shaped payload', async () => {
    const run = await runCli('tools/sentinelNotify.mjs', [
      '--webhook', 'http://127.0.0.1:9/hook',
      '--status', 'fail',
      '--failures', 'service_role',
    ]);
    expect(run.code).toBe(1);
    expect(run.stderr).toContain('refusing to send');
  });

  it('strict readiness CLI exits 1 for unconfigured connectors and preserves default behavior', async () => {
    const srv = await withServer(() => ({ status: 200, body: healthyBody(SHA_NEW) }));
    try {
      const args = ['--url', `${srv.base}/api/health`, '--attempts', '1'];
      const standard = await runCli('tools/postDeployVerify.mjs', args);
      expect(standard.code).toBe(0);
      const strict = await runCli('tools/postDeployVerify.mjs', [...args, '--require-configured']);
      expect(strict.code).toBe(1);
      expect(JSON.parse(strict.stdout).failures).toContain('required-unconfigured:githubConnectorConfigured');
    } finally {
      await srv.close();
    }
  });

  it('postDeployVerify exits 1 on an unreachable health endpoint', async () => {
    const run = await runCli('tools/postDeployVerify.mjs', [
      '--url', 'http://127.0.0.1:9/api/health',
      '--attempts', '1',
      '--delay-ms', '1',
    ]);
    expect(run.code).toBe(1);
    expect(JSON.parse(run.stdout).ok).toBe(false);
  });
});
