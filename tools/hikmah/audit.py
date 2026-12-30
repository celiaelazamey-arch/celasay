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
import nation_builder as nb  # noqa: E402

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


# ---------------------------------------------------------------------------
# Wave 3 — structural graph analytics (shadow, read-only)
#
# Python stdlib mirror of the TS library (`src/lib/graphAnalytics.ts`,
# waves 0-1) restricted to what the Hikmah pipeline needs: articulation
# points (SPOF), sequential Louvain local-moving communities, the
# owner-approved majority-community-per-region rule (2026-12-30), and
# cross-region bridge files. Pure display: NOTHING here can fail, block,
# or alter an audit verdict — the snapshot simply publishes the numbers.
# Region assignment reuses `nation_builder.region_of`/`REGION_PATHS` as
# the single source of truth (no duplicated mapping to drift).
# ---------------------------------------------------------------------------

def _src_adjacency(graph):
    nodes = sorted(p for p in graph if p.startswith('src/'))
    node_set = set(nodes)
    adj = {n: set() for n in nodes}
    for n in nodes:
        for m in graph[n].get('imports', []):
            if m in node_set and m != n:
                adj[n].add(m)
                adj[m].add(n)
    return nodes, adj


def _component_count(nodes, adj, excluded=None):
    seen, count = set(), 0
    for start in nodes:
        if start == excluded or start in seen:
            continue
        count += 1
        stack = [start]
        seen.add(start)
        while stack:
            cur = stack.pop()
            for nxt in adj[cur]:
                if nxt != excluded and nxt not in seen:
                    seen.add(nxt)
                    stack.append(nxt)
    return count


def hikmah_articulation_points(graph):
    """SPOF mirror: removing the node raises the component count."""
    nodes, adj = _src_adjacency(graph)
    base = _component_count(nodes, adj)
    return [n for n in nodes if _component_count(nodes, adj, n) > base]


def hikmah_louvain_communities(graph):
    """Sequential Louvain local-moving (phase 1), unweighted, deterministic.

    Gain of inserting node i into community C after removal:
    k_i,in(C) - tot(C)*k_i/2m; ties keep the current community, then the
    smallest community id. No randomness anywhere (TS mirror semantics).
    """
    nodes, adj = _src_adjacency(graph)
    if not nodes:
        return []
    degree = {n: len(adj[n]) for n in nodes}
    two_m = sum(degree.values())
    if two_m == 0:
        return [[n] for n in nodes]
    comm = {n: n for n in nodes}
    tot = dict(degree)
    for _ in range(100):
        moved = False
        for n in nodes:
            current = comm[n]
            tot[current] -= degree[n]
            gains = {}
            for nxt in sorted(adj[n]):
                if nxt == n:
                    continue
                c = comm[nxt]
                gains[c] = gains.get(c, 0) + 1

            def gain(c, _gains=gains, _n=n):
                return _gains.get(c, 0) - tot[c] * degree[_n] / two_m

            best, best_gain = current, gain(current)
            for c in sorted(gains):
                if c != current and gain(c) > best_gain + 1e-12:
                    best, best_gain = c, gain(c)
            comm[n] = best
            tot[best] += degree[n]
            if best != current:
                moved = True
        if not moved:
            break
    groups = {}
    for n in nodes:
        groups.setdefault(comm[n], []).append(n)
    communities = [sorted(m) for m in groups.values()]
    communities.sort(key=lambda m: m[0])
    return communities


def hikmah_graph_analytics(graph):
    """Shadow snapshot section: SPOF + communities + majority rule + bridges."""
    nodes, adj = _src_adjacency(graph)
    arts = hikmah_articulation_points(graph)
    art_set = set(arts)
    communities = hikmah_louvain_communities(graph)
    comm_of = {}
    for idx, members in enumerate(communities):
        for n in members:
            comm_of[n] = idx
    paths_only = [path for path, _ in nb.REGION_PATHS]
    regions = []
    for path, label in nb.REGION_PATHS:
        nested = [q for q in paths_only if q != path and q.startswith(path + '/')]
        members = [
            n for n in nodes
            if nb.belongs(n, path) and not any(nb.belongs(n, q) for q in nested)
        ]
        if members:
            counts = Counter(comm_of[n] for n in members)
            maj_id, maj_count = min(counts.items(), key=lambda kv: (-kv[1], kv[0]))
            majority, share = f'C{maj_id}', round(maj_count / len(members), 4)
        else:
            majority, share = None, None
        regions.append({
            'path': path, 'region': label, 'members': len(members),
            'majorityCommunity': majority, 'share': share,
        })
    bridges = []
    for n in nodes:
        own = nb.region_of(n)
        other = sorted({nb.region_of(m) for m in adj[n]} - {own})
        if other:
            bridges.append({
                'file': n, 'region': own, 'importsRegions': other,
                'articulation': n in art_set,
            })
    return {
        'mode': 'shadow',
        'rule': 'majority-community-per-region v1 (owner-approved 2026-12-30)',
        'articulationPoints': arts,
        'communities': [
            {'id': f'C{idx}', 'size': len(m), 'members': m}
            for idx, m in enumerate(communities)
        ],
        'regions': regions,
        'crossRegionBridges': bridges,
    }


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
        'graphAnalytics': hikmah_graph_analytics(graph),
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
