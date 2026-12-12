/**
 * A real HTTP stand-in for Upstash REST, for one purpose: to exercise the MFA
 * kill switch against a network store instead of a mock object.
 *
 * It implements the endpoints the flag uses, with real Redis TTL semantics
 * (that is the part worth testing — -1 for no expiry, -2 for absent,
 * decrementing TTL):
 *
 *   GET /get/<key>               -> {"result": "<value>" | null}
 *   GET /ttl/<key>               -> {"result": -2 | -1 | <seconds>}
 *   GET /set/<key>/<val>         -> {"result": "OK"}   (no expiry unless EX given)
 *   GET /set/<key>/<val>/EX/<n>  -> {"result": "OK"}
 *   GET /del/<key>               -> {"result": 0 | 1}
 *   POST /  body ["CMD", ...]    -> same commands as above
 *
 * Run standalone:  node tools/upstashStub.mjs 7391
 * Used by tests/realRedisFlag.test.ts through a child process.
 */
import { createServer } from 'node:http';

/** @type {Map<string, { value: string, expiresAt: number | null }>} */
const store = new Map();

function live(key) {
  const entry = store.get(key);
  if (!entry) return null;
  if (entry.expiresAt !== null && Date.now() >= entry.expiresAt) {
    store.delete(key);
    return null;
  }
  return entry;
}

export function start(port = 0) {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (process.env.STUB_DEBUG) console.error(`[stub] ${req.method} ${req.url}`);

    const send = (body, status = 200) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };

    if (req.method === 'POST') {
      let raw = '';
      req.setEncoding('utf8');
      req.on('data', (chunk) => {
        raw += chunk;
      });
      req.on('end', () => {
        try {
          const body = JSON.parse(raw || '[]');
          if (!Array.isArray(body) || body.length === 0) {
            return send({ error: 'empty command' }, 400);
          }
          // Pipeline / multi-exec: body is an array of commands, answer is an
          // array of {result,error} in the same order.
          const isPipeline = url.pathname === '/pipeline' || url.pathname === '/multi-exec';
          if (isPipeline || Array.isArray(body[0])) {
            const replies = body.map((cmd) => {
              if (!Array.isArray(cmd) || cmd.length === 0) {
                return { error: 'empty command' };
              }
              const [name, ...args] = cmd.map(String);
              return apply(name.toLowerCase(), args);
            });
            return send(replies);
          }
          const [name, ...args] = body.map(String);
          return send(apply(name.toLowerCase(), args));
        } catch (error) {
          return send({ error: String(error) }, 400);
        }
      });
      return;
    }

    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length === 0) return send({ error: 'empty command' }, 400);
    const [op, ...args] = parts.map(decodeURIComponent);
    return send(apply(op.toLowerCase(), args));
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

function apply(op, args) {
  const [key, value, ...rest] = args;

  if (op === 'get') {
    const entry = live(key);
    return { result: entry ? entry.value : null };
  }

  if (op === 'ttl') {
    const entry = live(key);
    if (!entry) return { result: -2 };
    if (entry.expiresAt === null) return { result: -1 };
    return { result: Math.max(0, Math.ceil((entry.expiresAt - Date.now()) / 1000)) };
  }

  if (op === 'set') {
    let expiresAt = null;
    if (rest.length >= 2 && String(rest[0]).toUpperCase() === 'EX') {
      const seconds = Number(rest[1]);
      if (!Number.isFinite(seconds) || seconds <= 0) {
        return { error: 'invalid expire time in set' };
      }
      expiresAt = Date.now() + seconds * 1000;
    }
    store.set(key, { value, expiresAt });
    return { result: 'OK' };
  }

  if (op === 'del') {
    const existed = key ? store.delete(key) : false;
    return { result: existed ? 1 : 0 };
  }

  return { error: `unsupported op: ${op}` };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.argv[2] ?? 7391);
  start(port).then(({ port: p }) => console.log(`upstash stub listening on ${p}`));
}
