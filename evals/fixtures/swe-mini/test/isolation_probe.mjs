/**
 * Isolation probe (swe-08). Runs inside the child process with the socket
 * blocker imported: it attempts one localhost connect (which the blocker must
 * throw synchronously) and verifies provider keys are absent, then prints one
 * machine-readable marker line.
 */
import net from 'node:net';

const active = process.env.SWE_BLOCK_ACTIVE === '1';
let blocked = false;
if (active) {
  try {
    new net.Socket().connect(80, '127.0.0.1');
  } catch {
    blocked = true;
  }
}

const keysAbsent = ['OPENAI_API_KEY', 'OPENROUTER_API_KEY', 'GEMINI_API_KEY', 'AI_GATEWAY_API_KEY'].every(
  (key) => !(key in process.env)
);

console.log(`SWE_PROBE ${JSON.stringify({ active, blocked, keysAbsent })}`);
