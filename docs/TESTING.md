# Test workflow notes

## Retrieval evaluation report

`npm test`, `npm run test:all`, and `npm run test:coverage` regenerate the deterministic local retrieval-evaluation artifact (`docs/evidence/retrieval-eval-2026-12-16.json`) before Vitest runs. This keeps its corpus fingerprint and ranked results in sync with tracked source changes.

Do not run retrieval report generation (`npm run eval:retrieval`) concurrently with the test suite, or run multiple writers of this artifact at once. The evaluator compares its live result to the frozen report; overlapping writers/readers can observe an intermediate report and produce a misleading failure. Let the preparation step finish before starting any separate test/evaluation command.

The report is tracked evidence, not disposable build output. Review every diff in `docs/evidence/retrieval-eval-*.json` as part of the change: confirm the corpus fingerprint, hit/miss summary, ranks, and decision are expected. Do not blindly accept or discard a report diff. Use `npm run eval:retrieval:check` to verify a prepared report without rewriting it.
