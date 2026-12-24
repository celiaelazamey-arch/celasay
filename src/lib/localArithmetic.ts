/**
 * G1 — المحلّل الحسابي الحتمي الآمن (Recursive-Descent — صفر eval).
 * مستخرجة حرفيًا من `localLearningLoop.ts`.
 */

import { extractArithmeticExpression } from '@/lib/localTaskClassification';

// ---------------------------------------------------------------------------
// ٣. المحلّل الحسابي الحتمي الآمن (Recursive-Descent — صفر eval)
// ---------------------------------------------------------------------------

interface CalcToken {
  kind: 'num' | 'op' | 'lparen' | 'rparen';
  value: string;
}

function tokenizeArithmetic(expr: string): CalcToken[] | null {
  const tokens: CalcToken[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      const start = i;
      let dotCount = 0;
      while (
        i < expr.length &&
        ((expr[i] >= '0' && expr[i] <= '9') || expr[i] === '.')
      ) {
        if (expr[i] === '.') dotCount += 1;
        if (dotCount > 1) return null;
        i += 1;
      }
      tokens.push({ kind: 'num', value: expr.slice(start, i) });
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '%') {
      tokens.push({ kind: 'op', value: ch });
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen', value: ch });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen', value: ch });
      i += 1;
      continue;
    }
    return null;
  }
  return tokens;
}

export function safeEvaluateArithmetic(rawPrompt: string): {
  ok: boolean;
  value: number | null;
  normalizedExpression: string | null;
  steps: number;
  error?: 'invalid-expression' | 'division-by-zero';
} {
  const expr = extractArithmeticExpression(rawPrompt);
  if (!expr) {
    return {
      ok: false,
      value: null,
      normalizedExpression: null,
      steps: 1,
      error: 'invalid-expression',
    };
  }
  const tokens = tokenizeArithmetic(expr);
  if (!tokens || tokens.length === 0) {
    return {
      ok: false,
      value: null,
      normalizedExpression: expr,
      steps: 1,
      error: 'invalid-expression',
    };
  }

  let cursor = 0;
  let steps = 0;
  let divByZero = false;
  let syntaxErr = false;

  const parseExpr = (): number => {
    let left = parseTerm();
    while (
      cursor < tokens.length &&
      tokens[cursor].kind === 'op' &&
      (tokens[cursor].value === '+' || tokens[cursor].value === '-')
    ) {
      const op = tokens[cursor].value;
      cursor += 1;
      const right = parseTerm();
      steps += 1;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parseFactor();
    while (
      cursor < tokens.length &&
      tokens[cursor].kind === 'op' &&
      (tokens[cursor].value === '*' ||
        tokens[cursor].value === '/' ||
        tokens[cursor].value === '%')
    ) {
      const op = tokens[cursor].value;
      cursor += 1;
      const right = parseFactor();
      steps += 1;
      if ((op === '/' || op === '%') && right === 0) {
        divByZero = true;
        return NaN;
      }
      if (op === '*') left *= right;
      else if (op === '/') left /= right;
      else left %= right;
    }
    return left;
  };

  const parseFactor = (): number => {
    if (cursor >= tokens.length) {
      syntaxErr = true;
      return NaN;
    }
    const tok = tokens[cursor];
    if (tok.kind === 'op' && (tok.value === '+' || tok.value === '-')) {
      cursor += 1;
      steps += 1;
      const inner = parseFactor();
      return tok.value === '-' ? -inner : inner;
    }
    if (tok.kind === 'lparen') {
      cursor += 1;
      const val = parseExpr();
      if (cursor >= tokens.length || tokens[cursor].kind !== 'rparen') {
        syntaxErr = true;
        return NaN;
      }
      cursor += 1;
      return val;
    }
    if (tok.kind === 'num') {
      cursor += 1;
      steps += 1;
      const parsed = Number(tok.value);
      if (!Number.isFinite(parsed)) syntaxErr = true;
      return parsed;
    }
    syntaxErr = true;
    return NaN;
  };

  const result = parseExpr();
  if (divByZero) {
    return {
      ok: false,
      value: null,
      normalizedExpression: expr,
      steps,
      error: 'division-by-zero',
    };
  }
  if (syntaxErr || cursor !== tokens.length || !Number.isFinite(result)) {
    return {
      ok: false,
      value: null,
      normalizedExpression: expr,
      steps,
      error: 'invalid-expression',
    };
  }

  const rounded = Number(result.toFixed(8));
  return {
    ok: true,
    value: rounded,
    normalizedExpression: expr,
    steps,
  };
}
