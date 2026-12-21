# Test workflow notes

## Retrieval evaluation report

`npm test`, `npm run test:all`, and `npm run test:coverage` run the evaluator as a check against the committed retrieval-evaluation report; they do not rewrite that reference. The report is tracked evidence, not disposable build output.

When tracked retrieval/index inputs intentionally change, run `npm run eval:retrieval` manually and deliberately. Review the resulting diff in `docs/evidence/retrieval-eval-*.json`—including the corpus fingerprint, hit/miss summary, ranks, and decision—before accepting it. Do not blindly accept or discard a report diff. Use `npm run eval:retrieval:check` to verify the current report without writing.

Do not run retrieval report generation (`npm run eval:retrieval`) concurrently with the test suite, or run multiple writers of this artifact at once. The evaluator compares its live result to the frozen report; overlapping writers/readers can observe an intermediate report and produce a misleading failure. Let any deliberate generation finish before starting a separate test/evaluation command.
