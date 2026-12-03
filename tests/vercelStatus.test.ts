import { describe, it, expect } from 'vitest';
import { resolveVercelStatus } from '../src/lib/vercelStatus';
import { INITIAL_CONNECTORS } from '../src/data/arenaData';

describe('resolveVercelStatus', () => {
  it('never shows Live when verification data is null or unconfigured', () => {
    const resNull = resolveVercelStatus(null, 'ar');
    expect(resNull.isLive).toBe(false);
    expect(resNull.label).toBe('تعذّر التحقق');
    expect(resNull.url).toBeNull();

    const resUnconfigured = resolveVercelStatus({ configured: false, error: 'missing-token' }, 'ar');
    expect(resUnconfigured.isLive).toBe(false);
    expect(resUnconfigured.label).toBe('تعذّر التحقق');
    expect(resUnconfigured.url).toBeNull();

    const resEn = resolveVercelStatus({ configured: false }, 'en');
    expect(resEn.isLive).toBe(false);
    expect(resEn.label).toBe('Unable to verify');
  });

  it('never shows Live when state is not READY or url is missing', () => {
    const resBuilding = resolveVercelStatus(
      { configured: true, state: 'BUILDING', url: 'https://celasay.vercel.app' },
      'ar'
    );
    expect(resBuilding.isLive).toBe(false);
    expect(resBuilding.label).toBe('تعذّر التحقق');

    const resNoUrl = resolveVercelStatus({ configured: true, state: 'READY' }, 'ar');
    expect(resNoUrl.isLive).toBe(false);
    expect(resNoUrl.label).toBe('تعذّر التحقق');
  });

  it('shows Live only when configured, READY, and https url is verified', () => {
    const res = resolveVercelStatus(
      { configured: true, state: 'READY', url: 'https://celasay.vercel.app' },
      'ar'
    );
    expect(res.isLive).toBe(true);
    expect(res.label).toContain('celasay.vercel.app');
    expect(res.url).toBe('https://celasay.vercel.app');
  });

  it('does not hardcode a Live badge for vercel in INITIAL_CONNECTORS', () => {
    const vercel = INITIAL_CONNECTORS.find((c) => c.slug === 'vercel');
    expect(vercel).toBeDefined();
    expect(vercel?.liveResourceLabel).toBeUndefined();
    expect(vercel?.liveResourceUrl).toBeUndefined();
  });
});
