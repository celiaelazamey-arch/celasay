import { describe, expect, it } from 'vitest';
import { compareText } from '@/lib/diffEngine';

describe('compareText — line and word diff', () => {
  it('aligns equal, added, removed, and paired changed lines', () => {
    const result = compareText('keep\nold\nremove', 'keep\nnew\ninsert');
    expect(result.rows.map((row) => row.kind)).toEqual(['equal', 'changed', 'changed']);
    expect(result.added).toBe(2);
    expect(result.removed).toBe(2);
    expect(result.unchanged).toBe(1);
    expect(result.changed).toBe(2);
  });

  it('marks changed word tokens, preserving punctuation and spaces', () => {
    const result = compareText('The user can login.', 'The user can log in.');
    const row = result.rows[0];
    expect(row.kind).toBe('changed');
    expect(row.oldParts?.filter((part) => part.changed).map((part) => part.text).join('')).toBe('login');
    expect(row.newParts?.filter((part) => part.changed).map((part) => part.text).join('')).toBe('log in');
  });

  it('ignores case when requested without treating the line as changed', () => {
    const result = compareText('Hello World', 'hello world', { ignoreCase: true });
    expect(result.rows[0].kind).toBe('equal');
    expect(result.unchanged).toBe(1);
    expect(result.changed).toBe(0);
  });

  it('trims only leading and trailing line whitespace when requested', () => {
    const result = compareText('  value = 1  ', 'value = 1', { trimLineWhitespace: true });
    expect(result.rows[0].kind).toBe('equal');
  });

  it('preserves indentation by default (important for Python/YAML)', () => {
    const result = compareText('  value', 'value');
    expect(result.rows[0].kind).toBe('changed');
    expect(result.removed).toBe(1);
    expect(result.added).toBe(1);
  });

  it('handles empty input, trailing newlines, and CRLF deterministically', () => {
    expect(compareText('', '').rows).toHaveLength(1);
    expect(compareText('a\n', 'a').rows.map((row) => row.kind)).toEqual(['equal', 'removed']);
    expect(compareText('a\r\nb', 'a\nb').rows.map((row) => row.kind)).toEqual(['equal', 'equal']);
  });

  it('shows all lines through a bounded fallback without building a giant matrix', () => {
    const lines = Array.from({ length: 2100 }, (_, index) => `old-${index}`).join('\n');
    const changed = Array.from({ length: 2100 }, (_, index) => `new-${index}`).join('\n');
    const result = compareText(lines, changed);
    expect(result.rows).toHaveLength(2100);
    expect(result.changed).toBe(2100);
    expect(result.truncated).toBe(false);
  });
});
