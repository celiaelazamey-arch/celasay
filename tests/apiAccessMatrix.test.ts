import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { SYSTEM_API_ROUTES, type SystemApiAccess, type SystemHttpMethod } from '@/data/systemArchitecture';

const ROOT = process.cwd();
const API_ROOT = path.join(ROOT, 'src/app/api');
const HTTP_METHODS = new Set<SystemHttpMethod>(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const AUTH_GUARDS = new Set([
  'requireUser',
  'requireAuth',
  'verifyIdentity',
  'checkSupabaseAccessToken',
  'guardWriteRequest',
  // Pilot front guard (src/lib/apiGuard.ts): calls requireUser internally,
  // so a handler wrapped in withApiGuard carries the same guarantee.
  'withApiGuard',
]);
const ADMIN_GUARDS = new Set(['isAdminUser', 'requireAdmin', 'hasAdminRole', 'assertAdmin']);
const CRON_COMPARATORS = new Set(['safeEquals', 'timingSafeEqual']);

interface HandlerSource {
  filePath: string;
  method: SystemHttpMethod;
  body: ts.Block;
  sourceFile: ts.SourceFile;
  localFunctions: Map<string, ts.FunctionLikeDeclaration>;
}

function walkFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const child = path.join(directory, entry.name);
    return entry.isDirectory() ? walkFiles(child) : [child];
  });
}

function routePathForFile(filePath: string): string {
  const relativeDirectory = path.relative(API_ROOT, path.dirname(filePath)).split(path.sep).join('/');
  return `/api/${relativeDirectory === '.' ? '' : `${relativeDirectory}/`}`.replace(/\/$/, '');
}

function isHttpMethod(value: string): value is SystemHttpMethod {
  return HTTP_METHODS.has(value as SystemHttpMethod);
}

function declaredLocalFunctions(sourceFile: ts.SourceFile): Map<string, ts.FunctionLikeDeclaration> {
  const functions = new Map<string, ts.FunctionLikeDeclaration>();
  for (const statement of sourceFile.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name && statement.body) {
      functions.set(statement.name.text, statement);
      continue;
    }
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (
        ts.isIdentifier(declaration.name) &&
        declaration.initializer &&
        (ts.isArrowFunction(declaration.initializer) || ts.isFunctionExpression(declaration.initializer))
      ) {
        functions.set(declaration.name.text, declaration.initializer);
      }
    }
  }
  return functions;
}

function exportedHandlers(filePath: string): HandlerSource[] {
  const source = readFileSync(filePath, 'utf8');
  const sourceFile = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const localFunctions = declaredLocalFunctions(sourceFile);
  const handlers: HandlerSource[] = [];

  function visit(node: ts.Node): void {
    if (
      ts.isFunctionDeclaration(node) &&
      node.name &&
      node.body &&
      isHttpMethod(node.name.text) &&
      (node.modifiers ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
    ) {
      handlers.push({ filePath, method: node.name.text, body: node.body, sourceFile, localFunctions });
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return handlers;
}

function callName(expression: ts.Expression): string | null {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  if (ts.isElementAccessExpression(expression) && expression.argumentExpression && ts.isStringLiteral(expression.argumentExpression)) {
    return expression.argumentExpression.text;
  }
  return null;
}

function handlerSignals(handler: HandlerSource): { calls: Set<string>; tokens: Set<string> } {
  const calls = new Set<string>();
  const tokens = new Set<string>();
  const visitedHelpers = new Set<string>();

  function inspect(node: ts.Node): void {
    if (ts.isIdentifier(node)) tokens.add(node.text);
    if (ts.isStringLiteralLike(node)) tokens.add(node.text);
    if (ts.isCallExpression(node)) {
      const name = callName(node.expression);
      if (name) {
        calls.add(name);
        const helper = handler.localFunctions.get(name);
        if (helper && !visitedHelpers.has(name)) {
          visitedHelpers.add(name);
          if (helper.body) inspect(helper.body);
        }
      }
    }
    ts.forEachChild(node, inspect);
  }

  inspect(handler.body);
  return { calls, tokens };
}

function policyForMethod(route: (typeof SYSTEM_API_ROUTES)[number], method: SystemHttpMethod): SystemApiAccess {
  return route.accessByMethod?.[method] ?? route.access;
}

function assertPolicyMatchesHandler(
  policy: SystemApiAccess,
  handler: HandlerSource,
  routePath: string,
  method: SystemHttpMethod
): void {
  const { calls, tokens } = handlerSignals(handler);
  const hasAuth = [...AUTH_GUARDS].some((guard) => calls.has(guard));
  const hasAdmin = [...ADMIN_GUARDS].some((guard) => calls.has(guard));
  const hasCronSecret = [...tokens].some((token) => /^(?:cronSecret|CRON_SECRET|SENTINEL_SECRET)$/.test(token));
  const hasCronComparison = [...CRON_COMPARATORS].some((comparator) => calls.has(comparator));

  switch (policy) {
    case 'signed-in':
      expect(hasAuth, `${method} ${routePath} needs an identity guard in its handler or local guard helper`).toBe(true);
      return;
    case 'signed-in-admin-sensitive':
      expect(hasAuth, `${method} ${routePath} needs a verified user`).toBe(true);
      expect(hasAdmin, `${method} ${routePath} needs an admin/permission guard`).toBe(true);
      return;
    case 'cron-or-signed-in':
      expect(hasAuth, `${method} ${routePath} needs its signed-in fallback`).toBe(true);
      expect(hasCronSecret && hasCronComparison, `${method} ${routePath} needs a compared cron secret`).toBe(true);
      return;
    case 'cron-or-admin':
      expect(hasAuth, `${method} ${routePath} needs its signed-in fallback`).toBe(true);
      expect(hasAdmin, `${method} ${routePath} needs its admin check`).toBe(true);
      expect(hasCronSecret && hasCronComparison, `${method} ${routePath} needs a compared cron secret`).toBe(true);
      return;
    case 'public-health-admin-deep':
      expect(hasAuth && hasAdmin, `${method} ${routePath} must guard the deep health branch`).toBe(true);
      expect(tokens.has('deep'), `${method} ${routePath} must branch on the deep-health option`).toBe(true);
      return;
    case 'capability-link':
      // PCP agent entry: the revocable bearer link IS the credential (a web
      // agent holds no Supabase session). The handler must call the named
      // grant verifier directly — never an anonymous pass-through.
      expect(calls.has('verifyPcpGrant'), `${method} ${routePath} must verify the capability grant by name`).toBe(true);
      expect(hasAuth, `${method} ${routePath} must not silently reuse the session guard`).toBe(false);
      return;
    case 'public-status':
      expect(hasAuth, `${method} ${routePath} is declared public-status but has a signed-in guard`).toBe(false);
      return;
    case 'public-auth-flow': {
      expect(hasAuth, `${method} ${routePath} is an unauthenticated auth-entry flow, not a signed-in route`).toBe(false);
      const expectedCall: Record<string, string> = {
        '/api/auth/callback': 'exchangeCodeForSession',
        '/api/auth/oauth': 'signInWithOAuth',
        '/api/auth/session': 'getUser',
        '/api/auth/signin': 'signInWithPassword',
        '/api/auth/signout': 'signOut',
        '/api/auth/signup': 'signUp',
      };
      const expected = expectedCall[routePath];
      expect(expected, `missing explicit auth-flow policy for ${method} ${routePath}`).toBeTruthy();
      expect(calls.has(expected!), `${method} ${routePath} must invoke ${expected}`).toBe(true);
      return;
    }
  }
}

const actualHandlers = walkFiles(API_ROOT)
  .filter((filePath) => path.basename(filePath) === 'route.ts')
  .flatMap(exportedHandlers)
  .map((handler) => ({ ...handler, path: routePathForFile(handler.filePath) }));

describe('REST access matrix — catalog policy versus route implementation', () => {
  it('assigns exactly one policy to every exported HTTP method and checks its real guard', () => {
    const mappedMethods = new Set<string>();

    for (const route of SYSTEM_API_ROUTES) {
      for (const [method, policy] of Object.entries(route.accessByMethod ?? {})) {
        expect(route.methods, `${method} override on ${route.path} is not an exported method`).toContain(method);
        expect(policy, `${method} override on ${route.path} must name a policy`).toBeTruthy();
      }

      for (const method of route.methods) {
        const key = `${method} ${route.path}`;
        expect(mappedMethods.has(key), `${key} is catalogued more than once`).toBe(false);
        mappedMethods.add(key);
        const handler = actualHandlers.find((candidate) => candidate.path === route.path && candidate.method === method);
        expect(handler, `${key} has no exported route handler`).toBeTruthy();
        assertPolicyMatchesHandler(policyForMethod(route, method), handler!, route.path, method);
      }
    }

    const actualKeys = actualHandlers.map((handler) => `${handler.method} ${handler.path}`).sort();
    expect([...mappedMethods].sort()).toEqual(actualKeys);
  });
});

// ── withApiGuard wiring verdict (Week-3 batch 1) ───────────────────────────
// AUTH_GUARDS accepts `withApiGuard` as an identity guard for every route it
// wraps. That is sound only while src/lib/apiGuard.ts's default deps really
// delegate to the canonical guards — so this layer resolves each slot through
// import bindings to its ORIGIN module + exported name:
//   · local aliases and simple wrappers are unwrapped (rename-tolerant);
//   · `satisfies`/`as`/parens/`await`/`void` around expressions are unwrapped;
//   · namespace imports resolve to (module, property);
//   · barrel re-exports are followed to the origin module (depth ≤ 3,
//     fail-closed when the chain breaks or exceeds the depth);
//   · every call-bearing `return` must delegate canonically — a conditional
//     `return noop()` branch fails even if a later return is canonical,
//     while data returns (`return { ok: r.ok }` after an awaited canonical
//     call, the real rateLimit wrapper) are allowed.
// The substring scanners keep their cheaper four-marker tripwire; this AST
// verdict plus the real-route behavioural tests are the deciders.

type SlotName = 'verifyUser' | 'checkOrigin' | 'rateLimit';

const CANONICAL_SLOTS: Record<SlotName, { file: string; name: string }> = {
  verifyUser: { file: 'src/lib/requireAuth.ts', name: 'requireUser' },
  checkOrigin: { file: 'src/lib/csrfGuard.ts', name: 'checkCookieSameOrigin' },
  rateLimit: { file: 'src/lib/rateLimit.ts', name: 'enforceRateLimit' },
};
const SLOT_NAMES = Object.keys(CANONICAL_SLOTS) as SlotName[];

interface Binding {
  specifier: string;
  file: string | null;
  name: string;
}

type ModuleReader = (specifier: string) => string | undefined;

function canonicalFileOf(specifier: string): string | null {
  const clean = specifier.replace(/\.tsx?$|\/index$/, '');
  if (clean.startsWith('@/')) return `src/${clean.slice(2)}.ts`;
  if (clean.startsWith('src/')) return `${clean}.ts`;
  return null;
}

function fsModuleReader(specifier: string): string | undefined {
  const base = specifier.startsWith('@/')
    ? path.join(ROOT, 'src', specifier.slice(2))
    : path.join(ROOT, specifier);
  for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
    if (existsSync(candidate)) return readFileSync(candidate, 'utf8');
  }
  return undefined;
}

interface ParsedModule {
  namedImports: Map<string, { specifier: string; imported: string }>;
  namespaceImports: Map<string, string>;
  localFunctions: Map<string, ts.FunctionLikeDeclaration>;
  reexports: Map<string, { specifier: string; original: string }>;
}

function parseModule(text: string): ParsedModule {
  const sourceFile = ts.createSourceFile('module.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const parsed: ParsedModule = {
    namedImports: new Map(),
    namespaceImports: new Map(),
    localFunctions: declaredLocalFunctions(sourceFile),
    reexports: new Map(),
  };
  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const specifier = statement.moduleSpecifier.text;
      const clause = statement.importClause;
      if (!clause) continue;
      if (clause.name) parsed.namedImports.set(clause.name.text, { specifier, imported: 'default' });
      const bindings = clause.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) {
        parsed.namespaceImports.set(bindings.name.text, specifier);
      }
      if (bindings && ts.isNamedImports(bindings)) {
        for (const element of bindings.elements) {
          parsed.namedImports.set(element.name.text, {
            specifier,
            imported: (element.propertyName ?? element.name).text,
          });
        }
      }
      continue;
    }
    if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause)
    ) {
      for (const element of statement.exportClause.elements) {
        parsed.reexports.set(element.name.text, {
          specifier: statement.moduleSpecifier.text,
          original: (element.propertyName ?? element.name).text,
        });
      }
    }
  }
  return parsed;
}

function unwrapExpression(expr: ts.Expression): ts.Expression {
  let current = expr;
  for (;;) {
    if (
      ts.isAwaitExpression(current) ||
      ts.isParenthesizedExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isTypeAssertionExpression(current) ||
      ts.isNonNullExpression(current) ||
      ts.isVoidExpression(current)
    ) {
      current = current.expression;
      continue;
    }
    return current;
  }
}

function followToOrigin(binding: Binding, readModule: ModuleReader): Binding | null {
  let current = binding;
  for (let hops = 0; hops <= 3; hops += 1) {
    if (Object.values(CANONICAL_SLOTS).some((canonical) => canonical.file === current.file)) return current;
    if (hops === 3) return null;
    const text = readModule(current.specifier);
    if (!text) return null;
    const reexport = parseModule(text).reexports.get(current.name);
    if (!reexport) return null;
    current = {
      specifier: reexport.specifier,
      file: canonicalFileOf(reexport.specifier),
      name: reexport.original,
    };
  }
  return null;
}

function resolveDelegation(expr: ts.Expression, parsed: ParsedModule, depth: number): Binding | null {
  if (depth > 4) return null;
  const unwrapped = unwrapExpression(expr);
  if (ts.isCallExpression(unwrapped)) return resolveDelegation(unwrapped.expression, parsed, depth + 1);
  if (ts.isPropertyAccessExpression(unwrapped) && ts.isIdentifier(unwrapped.expression)) {
    const specifier = parsed.namespaceImports.get(unwrapped.expression.text);
    if (specifier) return { specifier, file: canonicalFileOf(specifier), name: unwrapped.name.text };
    return null;
  }
  if (ts.isIdentifier(unwrapped)) {
    const imported = parsed.namedImports.get(unwrapped.text);
    if (imported) {
      return { specifier: imported.specifier, file: canonicalFileOf(imported.specifier), name: imported.imported };
    }
    const local = parsed.localFunctions.get(unwrapped.text);
    if (local) return delegationOfFunction(local, parsed, depth + 1);
  }
  if (ts.isArrowFunction(unwrapped) || ts.isFunctionExpression(unwrapped)) {
    return delegationOfFunction(unwrapped, parsed, depth + 1);
  }
  return null;
}

function collectReturnsAndCalls(fn: ts.FunctionLikeDeclaration): { returns: ts.Expression[]; calls: ts.CallExpression[] } {
  const returns: ts.Expression[] = [];
  const calls: ts.CallExpression[] = [];
  if (!fn.body) return { returns, calls };
  const visit = (node: ts.Node): void => {
    if (node !== fn.body && (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node))) return;
    if (ts.isReturnStatement(node) && node.expression) returns.push(node.expression);
    if (ts.isCallExpression(node)) calls.push(node);
    ts.forEachChild(node, visit);
  };
  if (ts.isBlock(fn.body)) {
    visit(fn.body);
  } else {
    returns.push(fn.body);
    visit(fn.body);
  }
  return { returns, calls };
}

function delegationOfFunction(fn: ts.FunctionLikeDeclaration, parsed: ParsedModule, depth: number): Binding | null {
  if (depth > 4) return null;
  const { returns, calls } = collectReturnsAndCalls(fn);
  const bindings: Binding[] = [];
  for (const ret of returns) {
    const unwrapped = unwrapExpression(ret);
    const isCallReturn = ts.isCallExpression(unwrapped);
    const isFnRefReturn =
      ts.isIdentifier(unwrapped) && (parsed.localFunctions.has(unwrapped.text) || parsed.namedImports.has(unwrapped.text));
    if (isCallReturn || isFnRefReturn) {
      const binding = resolveDelegation(unwrapped, parsed, depth + 1);
      if (!binding) return null;
      bindings.push(binding);
    }
  }
  if (bindings.length > 0) {
    const first = JSON.stringify(bindings[0]);
    return bindings.every((b) => JSON.stringify(b) === first) ? bindings[0] : null;
  }
  for (const call of calls) {
    const binding = resolveDelegation(call, parsed, depth + 1);
    if (binding) return binding;
  }
  return null;
}

function isCanonical(binding: Binding | null, slot: SlotName, readModule: ModuleReader): boolean {
  if (!binding) return false;
  const origin = followToOrigin(binding, readModule);
  return origin !== null && origin.file === CANONICAL_SLOTS[slot].file && origin.name === CANONICAL_SLOTS[slot].name;
}

function slotDelegates(
  slotExpr: ts.Expression,
  parsed: ParsedModule,
  slot: SlotName,
  readModule: ModuleReader
): boolean {
  const unwrapped = unwrapExpression(slotExpr);
  if (ts.isIdentifier(unwrapped) || ts.isPropertyAccessExpression(unwrapped)) {
    return isCanonical(resolveDelegation(unwrapped, parsed, 0), slot, readModule);
  }
  if (!ts.isArrowFunction(unwrapped) && !ts.isFunctionExpression(unwrapped)) return false;
  const { returns, calls } = collectReturnsAndCalls(unwrapped);
  for (const ret of returns) {
    const inner = unwrapExpression(ret);
    const isCallReturn = ts.isCallExpression(inner);
    const isFnRefReturn =
      ts.isIdentifier(inner) && (parsed.localFunctions.has(inner.text) || parsed.namedImports.has(inner.text));
    if (isCallReturn || isFnRefReturn) {
      if (!isCanonical(resolveDelegation(inner, parsed, 0), slot, readModule)) return false;
    }
  }
  return calls.some((call) => isCanonical(resolveDelegation(call, parsed, 0), slot, readModule));
}

function findDepsSlots(sourceFile: ts.SourceFile): Map<SlotName, ts.Expression> | null {
  let found: Map<SlotName, ts.Expression> | null = null;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isObjectLiteralExpression(node)) {
      const slots = new Map<SlotName, ts.Expression>();
      for (const prop of node.properties) {
        const nameNode = prop.name;
        if (!nameNode || (!ts.isIdentifier(nameNode) && !ts.isStringLiteral(nameNode))) continue;
        if (!SLOT_NAMES.includes(nameNode.text as SlotName)) continue;
        if (ts.isPropertyAssignment(prop)) slots.set(nameNode.text as SlotName, prop.initializer);
        else if (ts.isShorthandPropertyAssignment(prop) && ts.isIdentifier(nameNode)) {
          slots.set(nameNode.text as SlotName, nameNode);
        }
      }
      if (SLOT_NAMES.every((name) => slots.has(name))) found = slots;
    }
    if (!found) ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

function apiGuardDepsVerdict(text: string, readModule: ModuleReader): Record<SlotName, boolean> {
  const verdict: Record<SlotName, boolean> = { verifyUser: false, checkOrigin: false, rateLimit: false };
  const sourceFile = ts.createSourceFile('apiGuard.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const slots = findDepsSlots(sourceFile);
  if (!slots) return verdict;
  const parsed = parseModule(text);
  for (const name of SLOT_NAMES) {
    verdict[name] = slotDelegates(slots.get(name)!, parsed, name, readModule);
  }
  return verdict;
}

describe('withApiGuard defaultDeps wiring — wrapper must delegate to canonical guards', () => {
  const ALL_TRUE = { verifyUser: true, checkOrigin: true, rateLimit: true };
  const noReader: ModuleReader = () => undefined;

  it('src/lib/apiGuard.ts wires all three slots to their canonical guards', () => {
    const text = readFileSync(path.join(ROOT, 'src/lib/apiGuard.ts'), 'utf8');
    expect(apiGuardDepsVerdict(text, fsModuleReader)).toEqual(ALL_TRUE);
  });

  const CANONICAL_SRC = `
    import { requireUser } from '@/lib/requireAuth';
    import { checkCookieSameOrigin } from '@/lib/csrfGuard';
    import { enforceRateLimit } from '@/lib/rateLimit';
    const defaultDeps = {
      verifyUser: (req) => requireUser(req),
      checkOrigin: (req) => checkCookieSameOrigin(req),
      rateLimit: async (key, limit, windowMs) => {
        const r = await enforceRateLimit(key, limit, windowMs);
        return { ok: r.ok, retryAfterSec: r.retryAfterSec };
      },
    };
  `;

  it('accepts canonical delegation (incl. the awaited-map rateLimit wrapper)', () => {
    expect(apiGuardDepsVerdict(CANONICAL_SRC, noReader)).toEqual(ALL_TRUE);
  });

  it('accepts renamed imports and parenthesized/void-wrapped calls', () => {
    const src = `
      import { requireUser as ru } from '@/lib/requireAuth';
      import { checkCookieSameOrigin as cco } from '@/lib/csrfGuard';
      import { enforceRateLimit as erl } from '@/lib/rateLimit';
      const defaultDeps = {
        verifyUser: (req) => (ru(req)),
        checkOrigin: (req) => { return void cco(req); },
        rateLimit: async (k, l, w) => { const r = await erl(k, l, w); return { ok: r.ok }; },
      };
    `;
    expect(apiGuardDepsVerdict(src, noReader)).toEqual(ALL_TRUE);
  });

  it('accepts namespace imports resolved to (module, property)', () => {
    const src = `
      import * as RA from '@/lib/requireAuth';
      import * as CG from '@/lib/csrfGuard';
      import * as RL from '@/lib/rateLimit';
      const defaultDeps = {
        verifyUser: (req) => RA.requireUser(req),
        checkOrigin: (req) => CG.checkCookieSameOrigin(req),
        rateLimit: async (k, l, w) => { const r = await RL.enforceRateLimit(k, l, w); return { ok: r.ok }; },
      };
    `;
    expect(apiGuardDepsVerdict(src, noReader)).toEqual(ALL_TRUE);
  });

  it('accepts a satisfies-wrapped deps object', () => {
    const src = CANONICAL_SRC.replace('};', '} satisfies Record<string, unknown>;');
    expect(apiGuardDepsVerdict(src, noReader)).toEqual(ALL_TRUE);
  });

  it('rejects a conditional noop return branch even with a canonical fallthrough', () => {
    const src = `
      import { requireUser } from '@/lib/requireAuth';
      import { checkCookieSameOrigin } from '@/lib/csrfGuard';
      import { enforceRateLimit } from '@/lib/rateLimit';
      function okStub() { return { ok: true }; }
      const defaultDeps = {
        verifyUser: (req) => requireUser(req),
        checkOrigin: (req) => checkCookieSameOrigin(req),
        rateLimit: async (key, limit, windowMs) => {
          if (limit > 1000) return okStub();
          const r = await enforceRateLimit(key, limit, windowMs);
          return { ok: r.ok };
        },
      };
    `;
    expect(apiGuardDepsVerdict(src, noReader)).toEqual({ verifyUser: true, checkOrigin: true, rateLimit: false });
  });

  it('rejects a direct wrong-origin import', () => {
    const src = CANONICAL_SRC.replace("from '@/lib/requireAuth'", "from '@/lib/notTheAuth'");
    const verdict = apiGuardDepsVerdict(src, noReader);
    expect(verdict.verifyUser).toBe(false);
    expect(verdict.checkOrigin).toBe(true);
    expect(verdict.rateLimit).toBe(true);
  });

  it('follows a barrel re-export to the canonical origin', () => {
    const src = `
      import { requireUser } from '@/lib/barrel';
      import { checkCookieSameOrigin } from '@/lib/csrfGuard';
      import { enforceRateLimit } from '@/lib/rateLimit';
      const defaultDeps = {
        verifyUser: (req) => requireUser(req),
        checkOrigin: (req) => checkCookieSameOrigin(req),
        rateLimit: async (k, l, w) => { const r = await enforceRateLimit(k, l, w); return { ok: r.ok }; },
      };
    `;
    const reader: ModuleReader = (spec) =>
      spec === '@/lib/barrel' ? `export { requireUser } from '@/lib/requireAuth';` : undefined;
    expect(apiGuardDepsVerdict(src, reader)).toEqual(ALL_TRUE);
  });

  it('rejects a barrel chain deeper than 3 hops (fail-closed)', () => {
    const src = `
      import { requireUser } from '@/lib/b1';
      import { checkCookieSameOrigin } from '@/lib/csrfGuard';
      import { enforceRateLimit } from '@/lib/rateLimit';
      const defaultDeps = {
        verifyUser: (req) => requireUser(req),
        checkOrigin: (req) => checkCookieSameOrigin(req),
        rateLimit: async (k, l, w) => { const r = await enforceRateLimit(k, l, w); return { ok: r.ok }; },
      };
    `;
    const modules: Record<string, string> = {
      '@/lib/b1': `export { requireUser } from '@/lib/b2';`,
      '@/lib/b2': `export { requireUser } from '@/lib/b3';`,
      '@/lib/b3': `export { requireUser } from '@/lib/b4';`,
      '@/lib/b4': `export { requireUser } from '@/lib/requireAuth';`,
    };
    const verdict = apiGuardDepsVerdict(src, (spec) => modules[spec]);
    expect(verdict.verifyUser).toBe(false);
    expect(verdict.checkOrigin).toBe(true);
  });

  it('rejects a barrel that re-exports a non-canonical origin under the same name', () => {
    const src = `
      import { requireUser } from '@/lib/barrel';
      import { checkCookieSameOrigin } from '@/lib/csrfGuard';
      import { enforceRateLimit } from '@/lib/rateLimit';
      const defaultDeps = {
        verifyUser: (req) => requireUser(req),
        checkOrigin: (req) => checkCookieSameOrigin(req),
        rateLimit: async (k, l, w) => { const r = await enforceRateLimit(k, l, w); return { ok: r.ok }; },
      };
    `;
    const reader: ModuleReader = (spec) =>
      spec === '@/lib/barrel' ? `export { requireUser } from '@/lib/somewhereElse';` : undefined;
    const verdict = apiGuardDepsVerdict(src, reader);
    expect(verdict.verifyUser).toBe(false);
    expect(verdict.rateLimit).toBe(true);
  });
});
