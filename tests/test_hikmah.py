"""Exercise the audit's denominators, graph isolation and loss of evidence."""
import unittest
from tools.hikmah import audit


class HikmahTests(unittest.TestCase):
    def test_only_count_required_items(self):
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
