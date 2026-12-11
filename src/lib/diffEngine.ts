export type DiffKind = 'equal' | 'added' | 'removed' | 'changed';
export type DiffMode = 'line' | 'word';

export interface DiffOptions {
  ignoreCase?: boolean;
  trimLineWhitespace?: boolean;
}

export interface TokenPart {
  text: string;
  changed: boolean;
}

export interface DiffRow {
  kind: DiffKind;
  oldLine: string | null;
  newLine: string | null;
  oldLineNumber: number | null;
  newLineNumber: number | null;
  oldParts?: TokenPart[];
  newParts?: TokenPart[];
}

export interface DiffResult {
  rows: DiffRow[];
  added: number;
  removed: number;
  unchanged: number;
  changed: number;
  truncated: boolean;
}

export interface AtomicDiffHunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  /** عدد الأسطر المتطابقة التي طوتها عملية «المقابلة» قبل هذه الرقعة. */
  collapsedBefore: number;
  rows: DiffRow[];
}

export interface AtomicPatchSummary {
  hunks: AtomicDiffHunk[];
  /** عدد الأسطر المتطابقة المطوية بعد آخر رقعة في الملف. */
  collapsedAfter: number;
  totalLines: number;
  touchedLines: number;
  eliminatedLines: number;
  /** نسبة السطور المتأثرة فعلياً من إجمالي سطور المقارنة (0..1). */
  changeRatio: number;
  isNoOp: boolean;
}

const MAX_MATRIX_CELLS = 4_000_000;
const MAX_LINES = 20_000;

function canonical(value: string, options: DiffOptions): string {
  let result = options.trimLineWhitespace ? value.trim() : value;
  if (options.ignoreCase) result = result.toLowerCase();
  return result;
}

/** LCS-backed sequence diff with a bounded-memory fallback for very large inputs. */
function sequenceOps<T>(
  left: T[],
  right: T[],
  equal: (a: T, b: T) => boolean
): Array<{ type: 'equal' | 'delete' | 'insert'; left?: T; right?: T }> {
  const n = left.length;
  const m = right.length;
  if (n * m > MAX_MATRIX_CELLS) {
    let prefix = 0;
    while (prefix < n && prefix < m && equal(left[prefix], right[prefix])) prefix += 1;
    let suffix = 0;
    while (
      suffix < n - prefix &&
      suffix < m - prefix &&
      equal(left[n - suffix - 1], right[m - suffix - 1])
    ) suffix += 1;
    const operations: Array<{ type: 'equal' | 'delete' | 'insert'; left?: T; right?: T }> = [];
    for (let i = 0; i < prefix; i += 1) operations.push({ type: 'equal', left: left[i], right: right[i] });
    for (let i = prefix; i < n - suffix; i += 1) operations.push({ type: 'delete', left: left[i] });
    for (let i = prefix; i < m - suffix; i += 1) operations.push({ type: 'insert', right: right[i] });
    for (let i = suffix; i > 0; i -= 1) {
      operations.push({ type: 'equal', left: left[n - i], right: right[m - i] });
    }
    return operations;
  }

  const width = m + 1;
  const table = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i * width + j] = equal(left[i], right[j])
        ? table[(i + 1) * width + j + 1] + 1
        : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }

  const operations: Array<{ type: 'equal' | 'delete' | 'insert'; left?: T; right?: T }> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (equal(left[i], right[j])) {
      operations.push({ type: 'equal', left: left[i++], right: right[j++] });
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
      operations.push({ type: 'delete', left: left[i++] });
    } else {
      operations.push({ type: 'insert', right: right[j++] });
    }
  }
  while (i < n) operations.push({ type: 'delete', left: left[i++] });
  while (j < m) operations.push({ type: 'insert', right: right[j++] });
  return operations;
}

function tokenize(line: string): string[] {
  return line.match(/[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu) ?? [];
}

function wordParts(oldLine: string, newLine: string, options: DiffOptions) {
  const left = tokenize(oldLine);
  const right = tokenize(newLine);
  const ops = sequenceOps(left, right, (a, b) => canonical(a, options) === canonical(b, options));
  const oldParts: TokenPart[] = [];
  const newParts: TokenPart[] = [];
  for (const op of ops) {
    if (op.type === 'equal') {
      oldParts.push({ text: op.left ?? '', changed: false });
      newParts.push({ text: op.right ?? '', changed: false });
    } else if (op.type === 'delete') {
      oldParts.push({ text: op.left ?? '', changed: true });
    } else {
      newParts.push({ text: op.right ?? '', changed: true });
    }
  }
  return { oldParts, newParts };
}

/** Compare two strings locally; no network, persistence, or server calls. */
export function compareText(original: string, modified: string, options: DiffOptions = {}): DiffResult {
  const allOld = original.replace(/\r\n?/g, '\n').split('\n');
  const allNew = modified.replace(/\r\n?/g, '\n').split('\n');
  const truncated = allOld.length > MAX_LINES || allNew.length > MAX_LINES;
  const oldLines = allOld.slice(0, MAX_LINES);
  const newLines = allNew.slice(0, MAX_LINES);
  const ops = sequenceOps(
    oldLines,
    newLines,
    (a, b) => canonical(a, options) === canonical(b, options)
  );
  const rows: DiffRow[] = [];
  let oldNumber = 1;
  let newNumber = 1;
  let added = 0;
  let removed = 0;
  let unchanged = 0;
  let changed = 0;
  let index = 0;

  while (index < ops.length) {
    const op = ops[index];
    if (op.type === 'equal') {
      rows.push({
        kind: 'equal', oldLine: op.left ?? '', newLine: op.right ?? '',
        oldLineNumber: oldNumber++, newLineNumber: newNumber++,
      });
      unchanged += 1;
      index += 1;
      continue;
    }

    const deleted: string[] = [];
    const inserted: string[] = [];
    while (index < ops.length && ops[index].type !== 'equal') {
      const current = ops[index++];
      if (current.type === 'delete') deleted.push(current.left ?? '');
      if (current.type === 'insert') inserted.push(current.right ?? '');
    }
    const paired = Math.min(deleted.length, inserted.length);
    for (let i = 0; i < paired; i += 1) {
      const oldLine = deleted[i];
      const newLine = inserted[i];
      const parts = wordParts(oldLine, newLine, options);
      rows.push({
        kind: 'changed', oldLine, newLine,
        oldLineNumber: oldNumber++, newLineNumber: newNumber++,
        oldParts: parts.oldParts, newParts: parts.newParts,
      });
      changed += 1;
      removed += 1;
      added += 1;
    }
    for (let i = paired; i < deleted.length; i += 1) {
      rows.push({ kind: 'removed', oldLine: deleted[i], newLine: null, oldLineNumber: oldNumber++, newLineNumber: null });
      removed += 1;
    }
    for (let i = paired; i < inserted.length; i += 1) {
      rows.push({ kind: 'added', oldLine: null, newLine: inserted[i], oldLineNumber: null, newLineNumber: newNumber++ });
      added += 1;
    }
  }
  if (truncated) {
    rows.push({ kind: 'added', oldLine: null, newLine: '… تم الاقتصار على أول 20,000 سطر لأمان الأداء …', oldLineNumber: null, newLineNumber: null });
  }
  return { rows, added, removed, unchanged, changed, truncated };
}

/**
 * «المقابلة» (Al-Muqabala): حذف الأسطر المتطابقة بين الأصل والتعديل المقترح
 * والاقتصار على أصغر رقع ذرية (Minimal Atomic Hunks) محاطة بسياق محدود.
 */
export function compactAtomicHunks(
  diff: DiffResult,
  contextLines = 2
): AtomicPatchSummary {
  const ctx = Math.max(0, Math.min(20, Math.floor(contextLines)));
  const rows = diff.rows;

  if (
    rows.length === 0 ||
    (rows.length === 1 &&
      rows[0].kind === 'equal' &&
      rows[0].oldLine === '' &&
      rows[0].newLine === '')
  ) {
    return {
      hunks: [],
      collapsedAfter: 0,
      totalLines: 0,
      touchedLines: 0,
      eliminatedLines: 0,
      changeRatio: 0,
      isNoOp: true,
    };
  }

  const changedIndices: number[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    if (rows[i].kind !== 'equal') changedIndices.push(i);
  }

  const totalLines = rows.length;
  const touchedLines = changedIndices.length;

  if (touchedLines === 0) {
    return {
      hunks: [],
      collapsedAfter: totalLines,
      totalLines,
      touchedLines: 0,
      eliminatedLines: totalLines,
      changeRatio: 0,
      isNoOp: true,
    };
  }

  const intervals: [number, number][] = [];
  for (const idx of changedIndices) {
    const start = Math.max(0, idx - ctx);
    const end = Math.min(rows.length - 1, idx + ctx);
    const prev = intervals.at(-1);
    if (prev && start <= prev[1] + 1) {
      prev[1] = Math.max(prev[1], end);
    } else {
      intervals.push([start, end]);
    }
  }

  const hunks: AtomicDiffHunk[] = [];
  let cursor = 0;
  for (const [start, end] of intervals) {
    const collapsedBefore = start - cursor;
    const slice = rows.slice(start, end + 1);
    const oldNums = slice
      .map((r) => r.oldLineNumber)
      .filter((n): n is number => n !== null);
    const newNums = slice
      .map((r) => r.newLineNumber)
      .filter((n): n is number => n !== null);

    hunks.push({
      oldStart: oldNums[0] ?? 1,
      oldCount: oldNums.length,
      newStart: newNums[0] ?? 1,
      newCount: newNums.length,
      collapsedBefore,
      rows: slice,
    });
    cursor = end + 1;
  }

  const collapsedAfter = rows.length - cursor;
  const eliminatedLines =
    collapsedAfter + hunks.reduce((sum, h) => sum + h.collapsedBefore, 0);
  const changeRatio = Number((touchedLines / Math.max(1, totalLines)).toFixed(4));

  return {
    hunks,
    collapsedAfter,
    totalLines,
    touchedLines,
    eliminatedLines,
    changeRatio,
    isNoOp: false,
  };
}

