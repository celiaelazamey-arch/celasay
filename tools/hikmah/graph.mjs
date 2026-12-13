// Parse sources, never execute modules being inspected. Type-only edges do not
// connect a feature to a running Next.js entry point.
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';

const files = new Set(JSON.parse(readFileSync(0, 'utf8')));
const graph = {};
const unresolved = [];
for (const file of files) {
  const imports = new Set();
  const calls = new Set();
  const handlers = new Set();
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
  function link(specifier) {
    if (!specifier || !ts.isStringLiteralLike(specifier)) return;
    const spec = specifier.text;
    if (!spec.startsWith('.') && !spec.startsWith('@/')) return;
    if (/\.(?:css|json|svg|png|webp)$/.test(spec)) return;
    const path = spec.startsWith('@/') ? `src/${spec.slice(2)}` : posix.join(posix.dirname(file), spec);
    const base = path.replace(/\.js$/, '');
    const target = [path, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]
      .find(p => files.has(p));
    if (target) imports.add(target);
    else if (file.startsWith('src/')) unresolved.push([file, spec]);
  }
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const clause = ts.isImportDeclaration(node) ? node.importClause : node;
      const bindings = clause && ('namedBindings' in clause ? clause.namedBindings : clause.exportClause);
      const onlyTypes = !clause?.name && bindings?.elements?.length && bindings.elements.every(e => e.isTypeOnly);
      if (!clause?.isTypeOnly && !onlyTypes) link(node.moduleSpecifier);
    } else if (ts.isCallExpression(node)) {
      if (ts.isIdentifier(node.expression)) calls.add(node.expression.text);
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) link(node.arguments[0]);
    } else if (ts.isJsxAttribute(node) && node.name.getText(source) === 'onClick') {
      const expr = node.initializer?.expression;
      if (expr && ts.isIdentifier(expr)) handlers.add(expr.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  graph[file] = { imports: [...imports].sort(), calls: [...calls], handlers: [...handlers] };
}
process.stdout.write(JSON.stringify({ graph, unresolved }));
