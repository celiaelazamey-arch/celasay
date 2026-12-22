"""Exercise the audit's denominators, graph isolation and loss of evidence."""
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest import mock
from tools.hikmah import audit


class GraphInputTests(unittest.TestCase):
    """tools/semanticLayerProbe.mjs creates tests/.probe-*/measure.test.ts and deletes it seconds
    later. semanticGateExitCodes.test.ts runs it while gateCoverage.test.ts runs
    `precommit --check`, and graph.mjs exits 1 on a listed file that is gone: a red `verify` on
    code nobody touched (#269, #270, #275, #279, #280)."""

    def graph_input(self, probe_dir_is_gone=False):
        """The file list `analyze_graph` hands to graph.mjs for a small tree with a live probe."""
        real_scandir = os.scandir

        def scandir(path='.'):
            if probe_dir_is_gone and '.probe-' in str(path):
                raise FileNotFoundError(2, 'No such file or directory', str(path))
            return real_scandir(path)

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name in ('src/a.ts', 'src/types.d.ts', 'tests/b.test.tsx', 'tests/.probe-x/measure.test.ts'):
                (root / name).parent.mkdir(parents=True, exist_ok=True)
                (root / name).write_text('export {};\n', encoding='utf-8')
            graph = mock.Mock(stdout='{"graph": {}, "unresolved": []}')
            with mock.patch.object(audit, 'ROOT', root), mock.patch.object(audit.legacy, 'ROOT', root), \
                    mock.patch('os.scandir', scandir), \
                    mock.patch.object(audit.subprocess, 'run', return_value=graph) as run:
                audit.analyze_graph()
        return json.loads(run.call_args.kwargs['input'])

    def test_probe_scratch_files_are_not_graph_inputs(self):
        self.assertEqual(self.graph_input(), ['src/a.ts', 'tests/b.test.tsx'])

    def test_a_probe_directory_deleted_mid_walk_does_not_stop_the_listing(self):
        self.assertEqual(self.graph_input(probe_dir_is_gone=True), ['src/a.ts', 'tests/b.test.tsx'])


class HikmahTests(unittest.TestCase):
    def test_only_count_required_items(self):
        assert False  # temporary failing test to prove required-ci-no-bypass blocks merge
        rows = [{'status': s} for s in ('complete', 'excluded', 'partial', 'missing')]
        self.assertEqual(audit.summary(rows)['percent'], 50)
        self.assertIsNone(audit.summary([rows[1]])['percent'])

    def test_test_only_imports_and_cycles(self):
        graph = {'src/app/page.tsx': {'imports': ['a']}, 'a': {'imports': ['src/app/page.tsx']},
                 'tests/a.test.ts': {'imports': ['b']}, 'b': {'imports': []}}
        self.assertEqual(audit.reachable(graph, audit.app_roots(graph)), {'src/app/page.tsx', 'a'})

    def test_skips_and_empty_suites_are_not_proof(self):
        def suite(name, states):
            return {'name': str(audit.ROOT / name), 'status': 'passed',
                    'assertionResults': [{'status': s} for s in states]}
        data = {'testResults': [suite('miss', ['pending']), suite('none', []),
                                suite('pass', ['passed']), suite('quranCharter.test.ts', ['passed']), suite('mixed', ['passed', 'failed'])]}
        self.assertEqual(audit.passing_suites(data), {'pass': 1})

    def test_unwired_or_untested_policy_cannot_raise_score(self):
        name = 'محرك سياسات يفصل القرار عن النموذج'
        _, signals, suites = audit.RULES[name]
        graph = {path: {'calls': [call], 'imports': [], 'handlers': []} for path, call in signals}
        entry = graph['src/app/api/agent/route.ts']
        entry['imports'] = [path for path, _ in signals[1:]]
        passed = {'tests/' + suite: 1 for suite in suites}

        def status(results):
            rows, _ = audit.assess(graph, results)
            return next(r['status'] for r in rows if r['name'] == name)

        self.assertEqual(status(passed), 'complete')
        self.assertEqual(status({}), 'partial')
        entry['imports'] = []
        self.assertEqual(status(passed), 'partial')
