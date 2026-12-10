import { createHash } from 'node:crypto';

/**
 * Intent Contract v1 — a deterministic, non-executing boundary between user
 * intent and the existing planner.
 *
 * This module only normalizes, validates, and hashes data. It never calls a
 * model, a tool, the network, storage, or a command. Semantic claims remain
 * explicit: v1 can detect declared links, closed ambiguity markers, and direct
 * conflicts; it does not pretend that lexical matching proves human meaning.
 */

export const INTENT_CONTRACT_SCHEMA_VERSION = 1 as const;
export const GOAL_MIN_CHARS = 8;
export const CRITERION_MIN_CHARS = 8;
export const VERIFY_MIN_CHARS = 4;
export const ITEM_MIN_CHARS = 3;
export const MAX_ITEMS = 50;

const HASH_PATTERN = /^[a-f0-9]{64}$/;

const CHAIN_MARKERS = [
  'chain of thought',
  'let me think step by step',
  'التفكير خطوة خطوة',
  'بادِر بالتفكير المطوّل',
];

const AMBIGUOUS_GOAL_PATTERNS = [
  /\b(?:somehow|whatever|anything you think|as you see fit|make it better|improve it|fix it)\b/i,
  /\b(?:tbd|todo|unknown)\b/i,
  /\?{3,}/,
  /(?:بأي طريقة|كما تراه|كما تراه مناسباً|كما ترى|أي شيء|شيء ما|حسب الحاجة|حسّنه فقط|أصلحه فقط|غيّر الكود|عدّل أي شيء|أصلح أي شيء|أصلح المشروع|افعل ما يلزم|تصرّف كما تشاء)/,
];

export function detectGoalAmbiguity(goal: string): { isAmbiguous: boolean; reason?: string } {
  const p = goal.trim();
  if (AMBIGUOUS_GOAL_PATTERNS.some((pattern) => pattern.test(p))) {
    return {
      isAmbiguous: true,
      reason: 'The request is underspecified or delegates arbitrary decisions without acceptance criteria',
    };
  }
  return { isAmbiguous: false };
}

export const SECRET_PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{20,}\b/,
  /\bsb_secret_[A-Za-z0-9_-]{10,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/,
  /\b(password|passwd|secret|token)\s*[:=]\s*\S{6,}/i,
];

export interface ContractItem {
  /** Stable identifier used by planner links; never inferred by the evaluator. */
  id: string;
  statement: string;
}

export interface IntentScope {
  /** Work explicitly included by the owner/compiler. */
  inScope: ContractItem[];
  /** Work explicitly excluded; a planner link to one of these is a finding. */
  outOfScope: ContractItem[];
}

export interface AcceptanceCriterion extends ContractItem {
  /** Deterministic or human verification method attached to this criterion. */
  verify: string;
}

export type ExpectedOutput = ContractItem;

export interface IntentContractBody {
  schemaVersion: typeof INTENT_CONTRACT_SCHEMA_VERSION;
  goal: string;
  scope: IntentScope;
  acceptanceCriteria: AcceptanceCriterion[];
  constraints: string[];
  /** Explicit prohibitions (for example, “do not delete files”). */
  forbidden: string[];
  expectedOutputs: ExpectedOutput[];
  /** Audit origin only; it is not an authentication claim. */
  createdBy: string;
}

export interface IntentContract extends IntentContractBody {
  /** SHA-256 over the canonical normalized body, excluding this field. */
  contractHash: string;
}

export type IntentContractDraft = Omit<IntentContractBody, 'schemaVersion'> & {
  schemaVersion?: typeof INTENT_CONTRACT_SCHEMA_VERSION;
};

export interface IntentValidation {
  ok: boolean;
  issues: string[];
  normalized?: IntentContract;
}

interface NormalizationResult {
  body: IntentContractBody;
  issues: string[];
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
}

function hasSecret(text: string): boolean {
  return SECRET_PATTERNS.some((re) => re.test(text));
}

function hasChainMarker(text: string): boolean {
  const lowered = text.toLowerCase();
  return CHAIN_MARKERS.some((marker) => lowered.includes(marker));
}

function cleanStringArray(value: unknown, field: string, issues: string[]): string[] {
  if (!Array.isArray(value)) {
    issues.push(`${field}-malformed`);
    return [];
  }
  if (value.length > MAX_ITEMS) issues.push(`${field}-too-many`);
  const out: string[] = [];
  value.slice(0, MAX_ITEMS).forEach((item, index) => {
    const text = cleanText(item);
    if (!text) issues.push(`${field}-${index + 1}-empty`);
    else out.push(text);
  });
  return out;
}

function cleanContractItems(
  value: unknown,
  field: string,
  issues: string[],
  required: boolean
): ContractItem[] {
  if (!Array.isArray(value)) {
    issues.push(`${field}-malformed`);
    return [];
  }
  if (required && value.length === 0) issues.push(`${field}-required`);
  if (value.length > MAX_ITEMS) issues.push(`${field}-too-many`);
  const out: ContractItem[] = [];
  const seen = new Set<string>();
  value.slice(0, MAX_ITEMS).forEach((raw, index) => {
    const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const id = cleanText(obj.id) || `${field}-${index + 1}`;
    const statement = cleanText(obj.statement);
    if (seen.has(id)) issues.push(`${field}-${index + 1}-duplicate-id`);
    seen.add(id);
    if (statement.length < ITEM_MIN_CHARS) issues.push(`${field}-${index + 1}-statement-too-short`);
    out.push({ id, statement });
  });
  return out;
}

function normalizeBody(input: unknown): NormalizationResult {
  const issues: string[] = [];
  const source = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) issues.push('intent-not-an-object');

  const schemaVersion = source.schemaVersion;
  if (schemaVersion !== undefined && schemaVersion !== INTENT_CONTRACT_SCHEMA_VERSION) {
    issues.push('schema-version-unsupported');
  }

  const goal = cleanText(source.goal);
  if (goal.length < GOAL_MIN_CHARS) issues.push('goal-too-short');

  const scopeSource =
    source.scope && typeof source.scope === 'object' && !Array.isArray(source.scope)
      ? (source.scope as Record<string, unknown>)
      : null;
  if (!scopeSource) issues.push('scope-malformed');
  const inScope = cleanContractItems(scopeSource?.inScope, 'scope-in', issues, true);
  const outOfScope = cleanContractItems(scopeSource?.outOfScope, 'scope-out', issues, true);

  const acceptanceCriteria: AcceptanceCriterion[] = [];
  const rawCriteria = source.acceptanceCriteria;
  if (!Array.isArray(rawCriteria)) {
    issues.push('acceptance-criteria-malformed');
  } else if (rawCriteria.length === 0) {
    issues.push('acceptance-criteria-required');
  } else {
    if (rawCriteria.length > MAX_ITEMS) issues.push('acceptance-criteria-too-many');
    const seen = new Set<string>();
    rawCriteria.slice(0, MAX_ITEMS).forEach((raw, index) => {
      const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
      const id = cleanText(obj.id) || `criterion-${index + 1}`;
      const statement = cleanText(obj.statement);
      const verify = cleanText(obj.verify);
      if (seen.has(id)) issues.push(`criterion-${index + 1}-duplicate-id`);
      seen.add(id);
      if (statement.length < CRITERION_MIN_CHARS) {
        issues.push(`criterion-${index + 1}-statement-too-short`);
      }
      if (verify.length < VERIFY_MIN_CHARS) issues.push(`criterion-${index + 1}-verify-too-short`);
      acceptanceCriteria.push({ id, statement, verify });
    });
  }

  const constraints = cleanStringArray(source.constraints, 'constraints', issues);
  const forbidden = cleanStringArray(source.forbidden, 'forbidden', issues);
  const expectedOutputs = cleanContractItems(
    source.expectedOutputs,
    'expected-outputs',
    issues,
    true
  );
  const createdBy = cleanText(source.createdBy) || 'intent-compiler';

  return {
    issues,
    body: {
      schemaVersion: INTENT_CONTRACT_SCHEMA_VERSION,
      goal,
      scope: { inScope, outOfScope },
      acceptanceCriteria,
      constraints,
      forbidden,
      expectedOutputs,
      createdBy,
    },
  };
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, nested]) => [key, canonicalize(nested)])
    );
  }
  return value;
}

/** Stable SHA-256 for a normalized body. Object key order never changes it. */
export function computeIntentContractHash(input: IntentContractBody): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(input)), 'utf8')
    .digest('hex');
}

function scanStrings(body: IntentContractBody): string[] {
  const issues: string[] = [];
  const scan = (text: string, where: string) => {
    if (hasSecret(text)) issues.push(`${where}-contains-secret`);
    if (hasChainMarker(text)) issues.push(`${where}-contains-chain-of-thought`);
  };
  scan(body.goal, 'goal');
  body.scope.inScope.forEach((item, index) => scan(item.statement, `scope-in-${index + 1}`));
  body.scope.outOfScope.forEach((item, index) => scan(item.statement, `scope-out-${index + 1}`));
  body.acceptanceCriteria.forEach((criterion, index) => {
    scan(criterion.statement, `criterion-${index + 1}-statement`);
    scan(criterion.verify, `criterion-${index + 1}-verify`);
  });
  body.constraints.forEach((item, index) => scan(item, `constraint-${index + 1}`));
  body.forbidden.forEach((item, index) => scan(item, `forbidden-${index + 1}`));
  body.expectedOutputs.forEach((item, index) => scan(item.statement, `expected-output-${index + 1}`));
  return issues;
}

function isAmbiguousGoal(goal: string): boolean {
  return AMBIGUOUS_GOAL_PATTERNS.some((pattern) => pattern.test(goal));
}

function directivePolarity(text: string): 'positive' | 'negative' {
  return /\b(?:no|not|never|without|forbid(?:den)?)\b/i.test(text) ||
    /(?:^|\s)(?:لا|عدم|بدون|ممنوع|يُمنع|يحظر)(?:\s|$)/.test(text)
    ? 'negative'
    : 'positive';
}

function directiveKey(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\b(?:must|should|required|require|please|do|no|not|never|without|forbidden|forbid|the|a|an|to)\b/g, ' ')
    .replace(/(?:^|\s)(?:يجب|يلزم|ينبغي|رجاء|يرجى|لا|عدم|بدون|ممنوع|يمنع|يحظر|أن|ال)(?=\s|$)/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Closed deterministic conflict check; it reports, never resolves, conflicts. */
function hasConflictingRequirements(body: IntentContractBody): boolean {
  const directives: { key: string; polarity: 'positive' | 'negative' }[] = [];
  body.constraints.forEach((text) => {
    directives.push({ key: directiveKey(text), polarity: directivePolarity(text) });
  });
  // A forbidden entry is a prohibition even when written as a positive noun phrase.
  body.forbidden.forEach((text) => {
    directives.push({ key: directiveKey(text), polarity: 'negative' });
  });
  for (let i = 0; i < directives.length; i += 1) {
    for (let j = i + 1; j < directives.length; j += 1) {
      if (
        directives[i].key.length >= ITEM_MIN_CHARS &&
        directives[i].key === directives[j].key &&
        directives[i].polarity !== directives[j].polarity
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Creates a sealed contract from explicit fields. Invalid or ambiguous drafts
 * are returned as issues rather than silently “fixed”.
 */
export function createIntentContract(input: IntentContractDraft): IntentValidation {
  const { body, issues } = normalizeBody(input);
  const contract: IntentContract = {
    ...body,
    contractHash: computeIntentContractHash(body),
  };
  const validation = validateIntentContract(contract);
  const combined = [...new Set([...issues, ...validation.issues])];
  return combined.length === 0
    ? { ok: true, issues: [], normalized: contract }
    : { ok: false, issues: combined };
}

/** Validates structure, ambiguity/conflict findings, and hash integrity. */
export function validateIntentContract(input: unknown): IntentValidation {
  const { body, issues } = normalizeBody(input);
  const source = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const contractHash = cleanText(source.contractHash);
  if (!contractHash) issues.push('contract-hash-required');
  else if (!HASH_PATTERN.test(contractHash)) issues.push('contract-hash-malformed');

  issues.push(...scanStrings(body));
  if (isAmbiguousGoal(body.goal)) issues.push('goal-ambiguous');
  if (hasConflictingRequirements(body)) issues.push('requirements-conflict');

  if (HASH_PATTERN.test(contractHash)) {
    const expected = computeIntentContractHash(body);
    if (contractHash !== expected) issues.push('contract-hash-mismatch');
  }

  const unique = [...new Set(issues)];
  if (unique.length > 0) return { ok: false, issues: unique };
  return { ok: true, issues: [], normalized: { ...body, contractHash } };
}

/**
 * Conservative compiler used only by Shadow Mode. It preserves the exact user
 * goal and adds no guessed domain requirements. Generic scope/output records
 * make missing planner links visible without claiming semantic understanding.
 */
export function compileShadowIntentContract(userIntent: string): IntentContract {
  const goal = cleanText(userIntent);
  const body: IntentContractBody = {
    schemaVersion: INTENT_CONTRACT_SCHEMA_VERSION,
    goal,
    scope: {
      inScope: [{ id: 'scope-in-1', statement: 'Work required by the stated user goal' }],
      outOfScope: [{ id: 'scope-out-1', statement: 'Work not required by the stated user goal' }],
    },
    acceptanceCriteria: [
      {
        id: 'criterion-1',
        statement: 'The result addresses the stated user goal',
        verify: 'Review the result against the exact stated goal',
      },
    ],
    constraints: ['Use only the existing planner and its currently allowed capabilities'],
    forbidden: ['Expand permissions or add work outside the stated goal'],
    expectedOutputs: [
      { id: 'output-1', statement: 'A result that addresses the stated user goal' },
    ],
    createdBy: 'shadow-intent-compiler-v1',
  };
  return { ...body, contractHash: computeIntentContractHash(body) };
}

export type IntentReadiness = 'ready' | 'needs-clarification';

export interface IntentReadinessReport {
  readiness: IntentReadiness;
  blocking: string[];
}

export function summarizeIntentReadiness(input: unknown): IntentReadinessReport {
  const validation = validateIntentContract(input);
  return validation.ok
    ? { readiness: 'ready', blocking: [] }
    : { readiness: 'needs-clarification', blocking: validation.issues };
}
