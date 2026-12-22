"""Hikmah: reproducible structural estimate and scoped behavioral evidence."""
import argparse
from collections import Counter
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'tools'))
import agent_system_review as legacy  # noqa: E402

SNAPSHOT = ROOT / 'docs/evidence/hikmah.json'
LABELS = {legacy.OK: 'complete', legacy.PARTIAL: 'partial', legacy.MISSING: 'missing',
          legacy.NOT_REQUIRED: 'excluded'}
# Explicit deltas to the frozen historical assessment. Each needs an application
# edge, an AST call/handler and passing tests. No reward for documentation alone.
RULES = {
    'محرك سياسات يفصل القرار عن النموذج': (
        'complete', [('src/app/api/agent/route.ts', 'checkTurn'),
                     ('src/lib/offlineQueue.ts', 'checkTurn'),
                     ('src/lib/quranCharter.ts', 'commandCandidates')],
        ['quranCharter.test.ts', 'hikmahIntent.test.ts']),
    'محاكاة تنفيذ (dry-run) قبل الإجراء المدمّر': (
        'partial', [('src/app/api/supabase/purge/route.ts', 'loadPreview')],
        ['purgeRoute.test.ts', 'purgePreviewSql.test.ts']),
    'مراقب انحراف الهدف': (
        'partial', [('src/lib/agentEngine.ts', 'evaluateIntentPlanAlignment')],
        ['intentPlanAlignment.test.ts']),
    'واجهة صوتية ومتعددة الوسائط': (
        'partial', [('src/components/AgentChatPanel.tsx', 'startVoiceInput')],
        ['launcherUI.test.tsx']),
}


def is_source(name):
    return name.endswith(('.ts', '.tsx')) and not name.endswith('.d.ts')


def analyze_graph():
    # The shared walker skips tests/.probe-*: the semantic probe deletes it while CI runs this
    # audit in parallel, and graph.mjs exits 1 on a listed file that is gone.
    files = sorted(p.relative_to(ROOT).as_posix() for folder in ('src', 'tests')
                   for p in legacy._walk(folder, is_source))
    result = subprocess.run(['node', 'tools/hikmah/graph.mjs'], input=json.dumps(files),
                            cwd=ROOT, capture_output=True, text=True, check=True)
    data = json.loads(result.stdout)
    return data['graph'], data['unresolved']


def reachable(graph, roots):
    seen, stack = set(), list(roots)
    while stack:
        node = stack.pop()
        if node not in seen:
            seen.add(node)
            stack.extend(graph[node]['imports'])
    return seen


def app_roots(graph):
    names = {'page.tsx', 'layout.tsx', 'route.ts', 'error.tsx', 'not-found.tsx',
             'loading.tsx', 'robots.ts', 'sitemap.ts', 'global-error.tsx'}
    return [p for p in graph if p == 'src/proxy.ts' or
            (p.startswith('src/app/') and Path(p).name in names)]


# A green file containing only unrelated tests must not validate a capability.
REQUIRED_CASES = {
    'quranCharter.test.ts': 'blocks indirect fabrication before network or fallback',
    'hikmahIntent.test.ts': 'covers at least 500 distinct variants',
    'launcherUI.test.tsx': 'voice input reports an unsupported browser without submitting a prompt',
    'purgeRoute.test.ts': 'ينشئ preview قراءة فقط ويعيد الأعداد لا معرّفات الأهداف',
    'purgePreviewSql.test.ts': 'يعرض النطاق الاصطناعي دون أي كتابة أو حذف',
    'intentPlanAlignment.test.ts': 'يرصد خطوة خارج النطاق ومرجع نطاق مجهول',
}


def passing_suites(data):
    passed = {}
    for suite in data['testResults']:
        cases = suite['assertionResults']
        required = REQUIRED_CASES.get(Path(suite['name']).name)
        if required and not any(c.get('title') == required for c in cases):
            continue
        if suite['status'] == 'passed' and cases and all(c['status'] == 'passed' for c in cases):
            passed[Path(suite['name']).relative_to(ROOT).as_posix()] = len(cases)
    return passed


def run_tests(targets):
    with tempfile.TemporaryDirectory() as temp:
        output = Path(temp) / 'results.json'
        run = subprocess.run(['node', 'node_modules/vitest/vitest.mjs', 'run', *sorted(targets),
                              '--reporter=json', f'--outputFile={output}'], cwd=ROOT)
        if not output.exists():
            raise RuntimeError('Vitest produced no evidence')
        data = json.loads(output.read_text())
        return passing_suites(data), run.returncode == 0 and data['success']


def summary(rows):
    counts = Counter(r['status'] for r in rows)
    total = len(rows) - counts['excluded']
    points = counts['complete'] + counts['partial'] / 2
    return {**{k: counts[k] for k in LABELS.values()}, 'total': total, 'points': points,
            'percent': round(100 * points / total, 1) if total else None}


def assess(graph, passed):
    live = reachable(graph, app_roots(graph))
    rows, failures = [], []
    for section in legacy.SECTIONS:
        for item in section.items:
            status = LABELS[item.status]
            paths = {p.path for p in item.probes}
            missing = [msg for probe in item.probes if (msg := legacy.run_probe(probe))]
            tests = []
            if missing:
                status = 'missing'
                failures.extend(missing)
            elif item.name in RULES:
                target, signals, suites = RULES[item.name]
                tests = ['tests/' + name for name in suites]
                paths.update(path for path, _ in signals)
                connected = all(path in live and name in graph[path][
                    'handlers' if name == 'startVoiceInput' else 'calls'] for path, name in signals)
                if connected and all(passed.get(t, 0) > 0 for t in tests):
                    status = target
                else:
                    failures.append(f'{item.name}: missing wiring or passing suite')
            rows.append({'name': item.name, 'section': section.title, 'priority': item.priority,
                         'status': status, 'paths': sorted(paths), 'suites': tests})
    if len(rows) != 58 or set(RULES) - {r['name'] for r in rows}:
        raise ValueError('Reference checklist changed; review the audit rubric')
    return rows, failures


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--check', action='store_true', help='reject stale snapshot')
    mode.add_argument('--write', action='store_true', help='refresh snapshot after successful tests')
    args = parser.parse_args()
    graph, unresolved = analyze_graph()
    targets = {'tests/' + name for _, _, tests in RULES.values() for name in tests}
    passed, success = run_tests(targets)
    rows, failures = assess(graph, passed)
    live = reachable(graph, app_roots(graph))
    sources = {p for p in graph if p.startswith('src/')}
    orphans = sorted(sources - live)
    report = {'summary': summary(rows), 'sections': [
        {'title': section.title, **summary([r for r in rows if r['section'] == section.title])}
        for section in legacy.SECTIONS],
        'priorities': [{'title': key, **summary([r for r in rows if r['priority'] == key])}
                       for key in ('P1', 'P2', 'P3')],
        'modules': len(sources), 'reachable': len(live & sources), 'unlinked': orphans,
        'suites': dict(sorted(passed.items())), 'items': rows}
    out = ROOT / 'benchmark-results/hikmah.json'
    out.parent.mkdir(exist_ok=True)
    details = {**report, 'edges': {k: v['imports'] for k, v in graph.items()},
               'unresolved': unresolved, 'failures': failures, 'production': 'not-checked'}
    out.write_text(json.dumps(details, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print('تقدير هيكلي محلي:', report['summary'])
    print(f"اختبارات مركزة: {sum(passed.values())} · وحدات متصلة: {report['reachable']}/{len(sources)}")
    print('التفاصيل:', out.relative_to(ROOT))
    previous = json.loads(SNAPSHOT.read_text(encoding='utf-8')) if SNAPSHOT.exists() else None
    if previous:
        old = {r['name']: r['status'] for r in previous['items']}
        for row in rows:
            before = old.get(row['name'])
            if before != row['status']:
                print(row['name'], before, '→', row['status'])
    if failures or unresolved or not success or set(passed) != targets:
        print('Audit failed:', failures, unresolved, sorted(targets - passed.keys()), file=sys.stderr)
        return 1
    if args.check and previous != report:
        print('Stale snapshot. Review changes, then npm run hikmah:audit -- --write', file=sys.stderr)
        return 1
    if args.write:
        SNAPSHOT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return 0


if __name__ == '__main__':
    sys.exit(main())
