/**
 * Child-process network blocker for the SWE fixture runs (round 3).
 *
 * Loaded with `node --import` BEFORE any fixture code. Mirrors the stance of
 * `tools/benchmark.mjs`: provider keys are deleted, then every socket connect
 * throws. `SWE_BLOCK_ACTIVE=1` lets the isolation probe prove the blocker was
 * actually loaded instead of silently running unprotected.
 */
import net from 'node:net';

for (const key of [
  'OPENAI_API_KEY',
  'OPENROUTER_API_KEY',
  'GEMINI_API_KEY',
  'AI_GATEWAY_API_KEY',
]) {
  delete process.env[key];
}

net.Socket.prototype.connect = function blockedConnect() {
  throw new Error('Network access forbidden during the SWE fixture run');
};

process.env.SWE_BLOCK_ACTIVE = '1';
