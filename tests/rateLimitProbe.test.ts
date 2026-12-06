import { describe, expect, it } from 'vitest';

import { createServer, type Server } from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { evaluateBurst, fireBurst, parseArgs, validate } from '../tools/distributedRateLimitProbe.mjs';

/**
 * أداة إثبات الحدّ الموزّع: الطبقة النقية تُقاس هنا مباشرة، والـCLI يُقاس
 * بعمليّة حقيقية أمام خادم محلي يردّ 429 عند الحد المطلوب. لا شبكة خارجية،
 * ولا طلب واحد يصل إلى الإنتاج من هذه الاختبارات.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NODE = process.execPath;

describe('parseArgs + validate (pure, in-process)', () => {
  it('parses every flag and uppercases the method', () => {
    const args = parseArgs([
      '--url', 'https://celasay.vercel.app',
      '--path', '/api/auth/signin',
      '--method', 'post',
      '--body', '{"a":1}',
      '--requests', '12',
      '--concurrency', '3',
      '--expect-limit', '20',
      '--label', 'run-1',
      '--yes',
    ]);
    expect(args).toMatchObject({
      url: 'https://celasay.vercel.app',
      path: '/api/auth/signin',
      method: 'POST',
      body: '{"a":1}',
      requests: 12,
      concurrency: 3,
      expectLimit: 20,
      label: 'run-1',
      yes: true,
    });
    expect(validate(args)).toBeNull();
  });

  it('defaults to a POST burst of 30 with concurrency 5 and no remote consent', () => {
    const args = parseArgs(['--url', 'https://celasay.vercel.app']);
    expect(args).toMatchObject({ method: 'POST', body: '{}', requests: 30, concurrency: 5, expectLimit: undefined });
    expect(validate(args)).toBe('refused-non-local-without---yes');
  });

  it('reports usage errors instead of guessing', () => {
    expect(validate(parseArgs([]))).toBe('missing---url');
    expect(validate({ ...parseArgs([]), url: 'celasay.vercel.app', path: '/api/x' })).toBe('url-must-be-absolute');
    expect(validate(parseArgs(['--url', 'http://127.0.0.1:1', '--concurrency', '51']))).toBe('invalid---concurrency');
    expect(validate(parseArgs(['--url', 'http://127.0.0.1:1']))).toBeNull();
    expect(validate(parseArgs(['--url', 'http://127.0.0.1:1', '--requests', '501']))).toBe('invalid---requests');
  });

  it('fires exactly the requested burst, trims trailing slashes, and marks network failures as status 0', async () => {
    const calls: Array<{ url: string; method?: string; body?: unknown }> = [];
    const fakeFetch = async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method, body: init.body });
      if (calls.length === 2) throw new Error('network down');
      return new Response('', { status: 200, headers: { 'retry-after': '30' } });
    };
    const args = parseArgs(['--url', 'http://127.0.0.1:1/', '--requests', '3', '--concurrency', '2']);
    const { statuses, retryAfter } = await fireBurst(args, fakeFetch as unknown as typeof fetch);

    expect(statuses.sort()).toEqual([0, 200, 200]);
    expect(retryAfter).toContain('30');
    expect(calls).toHaveLength(3);
    expect(calls.every((call) => call.url === 'http://127.0.0.1:1/api/auth/signin')).toBe(true);
    expect(calls.every((call) => call.body === '{}')).toBe(true);
  });

  it('never sends a body on GET and clamps concurrency to the burst size', async () => {
    const bodies: unknown[] = [];
    const fakeFetch = async (_url: string, init: RequestInit) => {
      bodies.push(init.body);
      return new Response('', { status: 429, headers: { 'retry-after': '60' } });
    };
    const args = parseArgs(['--url', 'http://127.0.0.1:1', '--method', 'get', '--requests', '2', '--concurrency', '9']);
    const { statuses } = await fireBurst(args, fakeFetch as unknown as typeof fetch);
    expect(statuses).toEqual([429, 429]);
    expect(bodies).toEqual([undefined, undefined]);
  });
});

describe('evaluateBurst (pure verdict)', () => {
  it('passes when the limiter trips at the documented limit with Retry-After', () => {
    const verdict = evaluateBurst({
      statuses: [200, 200, 429, 429],
      retryAfter: [null, null, '60', '60'],
      expectedLimit: 2,
      concurrency: 1,
    });
    expect(verdict.ok).toBe(true);
    expect(verdict.notes).toContain('first-429-at:3/4');
    expect(verdict.notes).toContain('limited-total:2');
  });

  it('allows concurrency slack but not unbounded lateness', () => {
    const withinSlack = evaluateBurst({
      statuses: [200, 200, 200, 200, 429],
      retryAfter: [null, null, null, null, '30'],
      expectedLimit: 2,
      concurrency: 3,
    });
    expect(withinSlack.ok).toBe(true);

    const tooLate = evaluateBurst({
      statuses: [200, 200, 200, 200, 200, 200, 429],
      retryAfter: [null, null, null, null, null, null, '30'],
      expectedLimit: 2,
      concurrency: 1,
    });
    expect(tooLate.ok).toBe(false);
    expect(tooLate.failures).toContain('limit-too-late:7>3');
  });

  it('fails when no 429 ever appears — the limiter did not trip', () => {
    const verdict = evaluateBurst({ statuses: [200, 200, 200], retryAfter: [null, null, null] });
    expect(verdict.ok).toBe(false);
    expect(verdict.failures).toContain('no-429-observed');
  });

  it('treats 5xx as failure even if a 429 also appeared', () => {
    const verdict = evaluateBurst({
      statuses: [200, 503, 429],
      retryAfter: [null, null, '60'],
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.failures).toContain('server-errors:1');
  });

  it('flags 429 responses without Retry-After as a note, not a pass', () => {
    const verdict = evaluateBurst({ statuses: [200, 429], retryAfter: [null, null] });
    expect(verdict.ok).toBe(true);
    expect(verdict.notes).toContain('retry-after-missing-on:1');
  });

  it('treats network failures (status 0) as a server error, never as success', () => {
    const verdict = evaluateBurst({ statuses: [0, 0], retryAfter: [null, null] });
    expect(verdict.ok).toBe(false);
    expect(verdict.failures).toContain('no-429-observed');
  });

  it('rejects an empty burst', () => {
    expect(evaluateBurst({ statuses: [], retryAfter: [] }).failures).toEqual(['no-responses']);
  });
});

async function withLimiter(limit: number, afterThat: 'limit' | 'never' | 'error') {
  let hits = 0;
  const server: Server = createServer((_req, res) => {
    hits += 1;
    if (afterThat === 'error') {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end('{"ok":false}');
      return;
    }
    if (afterThat === 'limit' && hits > limit) {
      res.writeHead(429, { 'content-type': 'application/json', 'Retry-After': '60' });
      res.end('{"ok":false,"error":"rate-limited"}');
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true,"user":null}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    base: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function runProbe(args: string[]) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(NODE, [join(ROOT, 'tools/distributedRateLimitProbe.mjs'), ...args], { cwd: ROOT });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 20_000);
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

describe('distributedRateLimitProbe CLI', () => {
  it('exits 0 and reports the tally when the limiter trips locally', async () => {
    const srv = await withLimiter(3, 'limit');
    try {
      const run = await runProbe([
        '--url', srv.base,
        '--path', '/api/auth/signin',
        '--method', 'POST',
        '--body', '{}',
        '--requests', '6',
        '--concurrency', '1',
        '--expect-limit', '3',
      ]);
      expect(run.code).toBe(0);
      const out = JSON.parse(run.stdout);
      expect(out.ok).toBe(true);
      expect(out.statusTally['429']).toBe(3);
      expect(out.scope.doesNotProve.join(' ')).toContain('shared across serverless instances');
    } finally {
      await srv.close();
    }
  });

  it('exits 1 when the limiter never trips', async () => {
    const srv = await withLimiter(100, 'limit');
    try {
      const run = await runProbe([
        '--url', srv.base,
        '--path', '/api/auth/signin',
        '--requests', '4',
        '--concurrency', '2',
      ]);
      expect(run.code).toBe(1);
      expect(JSON.parse(run.stdout).failures).toContain('no-429-observed');
    } finally {
      await srv.close();
    }
  });

  it('exits 1 when the endpoint returns 5xx', async () => {
    const srv = await withLimiter(0, 'error');
    try {
      const run = await runProbe([
        '--url', srv.base,
        '--path', '/api/auth/signin',
        '--requests', '2',
        '--concurrency', '1',
      ]);
      expect(run.code).toBe(1);
      expect(JSON.parse(run.stdout).failures).toContain('server-errors:2');
    } finally {
      await srv.close();
    }
  });

  it('refuses to hit a remote host without --yes, and says why', async () => {
    const run = await runProbe(['--url', 'https://celasay.vercel.app', '--path', '/api/auth/signin']);
    expect(run.code).toBe(2);
    expect(run.stderr).toContain('refused-non-local-without---yes');
  });

  it('refuses plain http to a remote host even with --yes', async () => {
    const run = await runProbe([
      '--url', 'http://celasay.vercel.app',
      '--path', '/api/auth/signin',
      '--yes',
    ]);
    expect(run.code).toBe(2);
    expect(run.stderr).toContain('refused-plain-http-for-remote-host');
  });

  it('rejects a path outside /api/ and an invalid request count', async () => {
    const badPath = await runProbe(['--url', 'http://127.0.0.1:1', '--path', '/preview-tab']);
    expect(badPath.code).toBe(2);
    expect(badPath.stderr).toContain('path-must-start-with-/api/');

    const badCount = await runProbe(['--url', 'http://127.0.0.1:1', '--path', '/api/x', '--requests', '0']);
    expect(badCount.code).toBe(2);
    expect(badCount.stderr).toContain('invalid---requests');
  });
});
