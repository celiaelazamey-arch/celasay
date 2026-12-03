import { describe, it, expect } from 'vitest';
import { rateLimit, isPrivateOrLocalHost } from '@/lib/rateLimit';

describe('rateLimit', () => {
  it('allows up to the limit, then blocks with a retry hint', () => {
    const key = `test-allow-${Math.random().toString(36).slice(2)}`;
    for (let i = 0; i < 3; i += 1) {
      expect(rateLimit(key, 3, 60_000).ok).toBe(true);
    }
    const blocked = rateLimit(key, 3, 60_000);
    expect(blocked.ok).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
  });

  it('tracks different keys independently', () => {
    const a = `test-a-${Math.random().toString(36).slice(2)}`;
    const b = `test-b-${Math.random().toString(36).slice(2)}`;
    for (let i = 0; i < 2; i += 1) rateLimit(a, 1, 60_000);
    expect(rateLimit(a, 1, 60_000).ok).toBe(false);
    expect(rateLimit(b, 1, 60_000).ok).toBe(true);
  });

  it('resets after the window expires', async () => {
    const key = `test-window-${Math.random().toString(36).slice(2)}`;
    expect(rateLimit(key, 1, 30).ok).toBe(true);
    expect(rateLimit(key, 1, 30).ok).toBe(false);
    await new Promise((r) => setTimeout(r, 45));
    expect(rateLimit(key, 1, 30).ok).toBe(true);
  });
});

describe('isPrivateOrLocalHost (SSRF guard)', () => {
  it('blocks loopback, private ranges and cloud-metadata hosts', () => {
    expect(isPrivateOrLocalHost('localhost')).toBe(true);
    expect(isPrivateOrLocalHost('LOCALHOST')).toBe(true);
    expect(isPrivateOrLocalHost('127.0.0.1')).toBe(true);
    expect(isPrivateOrLocalHost('10.1.2.3')).toBe(true);
    expect(isPrivateOrLocalHost('192.168.0.10')).toBe(true);
    expect(isPrivateOrLocalHost('172.16.31.1')).toBe(true);
    expect(isPrivateOrLocalHost('169.254.169.254')).toBe(true);
    expect(isPrivateOrLocalHost('metadata.google.internal')).toBe(true);
    expect(isPrivateOrLocalHost('router.local')).toBe(true);
    expect(isPrivateOrLocalHost('::1')).toBe(true);
  });

  it('allows public hosts', () => {
    expect(isPrivateOrLocalHost('api.openai.com')).toBe(false);
    expect(isPrivateOrLocalHost('openrouter.ai')).toBe(false);
    expect(isPrivateOrLocalHost('8.8.8.8')).toBe(false);
    expect(isPrivateOrLocalHost('172.32.0.1')).toBe(false); // just outside RFC1918
  });
});