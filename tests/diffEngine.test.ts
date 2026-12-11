import { describe, expect, it } from 'vitest';
import { compactAtomicHunks, compareText } from '@/lib/diffEngine';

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

describe('compactAtomicHunks — Al-Muqabala minimal patch compaction', () => {
  it('returns an empty no-op summary for empty or identical files', () => {
    const empty = compactAtomicHunks(compareText('', ''));
    expect(empty.isNoOp).toBe(true);
    expect(empty.hunks).toHaveLength(0);
    expect(empty.totalLines).toBe(0);
    expect(empty.changeRatio).toBe(0);

    const same = compactAtomicHunks(compareText('a\nb\nc\nd', 'a\nb\nc\nd'));
    expect(same.isNoOp).toBe(true);
    expect(same.hunks).toHaveLength(0);
    expect(same.eliminatedLines).toBe(4);
    expect(same.touchedLines).toBe(0);
    expect(same.changeRatio).toBe(0);
  });

  it('compacts unchanged regions around isolated edits and computes exact changeRatio', () => {
    const original = Array.from({ length: 20 }, (_, i) => `line-${i + 1}`);
    const modified = [...original];
    modified[4] = 'line-5-edited';
    modified[15] = 'line-16-edited';

    const atomic = compactAtomicHunks(compareText(original.join('\n'), modified.join('\n')), 1);
    expect(atomic.isNoOp).toBe(false);
    expect(atomic.hunks).toHaveLength(2);
    expect(atomic.hunks[0].collapsedBefore).toBe(3);
    expect(atomic.hunks[0].rows).toHaveLength(3);
    expect(atomic.hunks[1].collapsedBefore).toBe(8);
    expect(atomic.collapsedAfter).toBe(3);
    expect(atomic.eliminatedLines).toBe(14);
    expect(atomic.touchedLines).toBe(2);
    expect(atomic.totalLines).toBe(20);
    expect(atomic.changeRatio).toBe(0.1);
  });

  it('merges overlapping context windows into a single atomic hunk', () => {
    const original = ['1', '2', '3', '4', '5'].join('\n');
    const modified = ['1', 'two', '3', 'four', '5'].join('\n');
    const atomic = compactAtomicHunks(compareText(original, modified), 1);
    expect(atomic.hunks).toHaveLength(1);
    expect(atomic.hunks[0].oldStart).toBe(1);
    expect(atomic.hunks[0].oldCount).toBe(5);
    expect(atomic.eliminatedLines).toBe(0);
    expect(atomic.touchedLines).toBe(2);
    expect(atomic.changeRatio).toBe(0.4);
  });
});

