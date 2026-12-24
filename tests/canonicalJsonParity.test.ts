import { describe, it, expect } from 'vitest';
import { canonicalJson as engineCanonicalJson } from '../src/lib/agentEngine';
import { canonicalJson } from '../src/lib/canonicalJson';

/**
 * G7 — parity suite for the unified canonical JSON fingerprint.
 *
 * The legacy agentEngine algorithm is embedded below as an oracle. The shared
 * implementation (former evidenceProvenance semantics, preserved verbatim so
 * existing signatures/digests cannot change) must agree with it on every
 * JSON-safe value — the only domain either call site can receive (tool args
 * from `JSON.parse`; internally built attestation objects). Outside that
 * domain the two legacy implementations diverged; those edges are pinned to
 * the shared (evidence) semantics explicitly.
 */
function legacyAgentCanonicalJson(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value)) return `[${value.map(legacyAgentCanonicalJson).join(',')}]`;
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    return `{${Object.keys(rec)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${legacyAgentCanonicalJson(rec[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const JSON_SAFE_CORPUS: unknown[] = [
  null,
  true,
  false,
  0,
  -0,
  42,
  3.14,
  1e21,
  0.1 + 0.2,
  '',
  'plain',
  'héllo "quoted" \n newline \\ backslash',
  'emoji 🚀',
  [],
  [1, 'two', null, true, { b: 1, a: 2 }],
  [[[]]],
  {},
  { a: {} },
  { a: 1, b: 2 },
  { b: 2, a: 1 },
  { q: 'x', nest: { z: [1, 2], a: true } },
  { nest: { a: true, z: [1, 2] }, q: 'x' },
  [undefined, 1],
  { a: NaN },
  { a: Infinity },
  { d: '2026-01-01' },
  { deep: { deeper: [{ k2: 2, k1: 1 }, [3, [2, [1]]]] } },
];

describe('canonicalJson — توحيد G7', () => {
  it('هوية: إعادة تصدير المحرك هي عين دالة الوحدة المشتركة', () => {
    expect(engineCanonicalJson).toBe(canonicalJson);
  });

  it('تكافؤ مع الخوارزمية القديمة على كل مدونة JSON-safe', () => {
    for (const value of JSON_SAFE_CORPUS) {
      expect(canonicalJson(value), JSON.stringify(value)?.slice(0, 60)).toBe(
        legacyAgentCanonicalJson(value)
      );
    }
  });

  it('دلالة موحدة مثبتة: undefined والدوال تُسقَط (دلالة evidence المحفوظة)', () => {
    expect(canonicalJson({ a: undefined, b: 1 })).toBe('{"b":1}');
    expect(canonicalJson({ x: { y: undefined, z: 2 } })).toBe('{"x":{"z":2}}');
    expect(canonicalJson({ f: () => 1, a: 1 })).toBe('{"a":1}');
    expect(canonicalJson([undefined, 1])).toBe('[null,1]');
  });

  it('دلالة موحدة مثبتة: ترتيب مفاتيح مستقل وأرقام خاصة JSON', () => {
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
    expect(canonicalJson({ a: NaN })).toBe('{"a":null}');
    expect(canonicalJson({ a: Infinity })).toBe('{"a":null}');
    expect(canonicalJson(undefined)).toBeUndefined();
  });
});
