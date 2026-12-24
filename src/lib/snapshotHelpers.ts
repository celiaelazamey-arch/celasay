/**
 * SA-1/G1 — مساعدات حتمية نقيّة (خوارزميات cyrb53/stableJson معكوسة هنا
 * بموجب ملاحظة الأصل في الترويسة؛ انظر واجهة `systemSnapshot.ts`).
 */

import type { Provenance } from '@/lib/snapshotTypes';

// ---------------------------------------------------------------------------
// Deterministic helpers (mirrored algorithms — see header note)
// ---------------------------------------------------------------------------

export function stableJsonValue(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableJsonValue).join(',')}]`;
  const rec = value as Record<string, unknown>;
  return `{${Object.keys(rec)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableJsonValue(rec[k])}`)
    .join(',')}}`;
}

export function cyrb53(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** Deterministic comparison fingerprint (NOT a cryptographic proof). */
export function comparisonFingerprint(value: unknown): string {
  return cyrb53(stableJsonValue(value)).toString(16).padStart(14, '0');
}

export function parseMs(value: string | null | undefined): number | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

export function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function strOrNull(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}

export function nonEmpty(v: string | null): boolean {
  return typeof v === 'string' && v.trim() !== '';
}

export function derivedProvenance(sourceId: string, observedAt: string | null, commit: string | null): Provenance {
  return {
    kind: 'DERIVED_ASSESSMENT',
    sourceId,
    ref: 'systemSnapshot/aggregateSystemSnapshot',
    observedAt,
    sourceCommit: commit,
    sourceFingerprint: null,
  };
}
